import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signInAnonymously } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  isNativeScreenCaptureAvailable,
  queueExternalCapture,
  startNativeScreenCapture,
  watchExternalScreenCapture,
  type NativeScreenSession,
} from '../services/nativeScreenCapture';
import {
  JAAS_APP_ID,
  JAAS_TOKEN_URL,
  toJitsiNativeRoomName,
  toLiveKitRoomName,
} from '../services/jitsi/config';
import {
  JitsiNativeSession,
  type JitsiConnectionState,
  type JitsiLocalStreams,
  type JitsiRemoteParticipant,
} from '../services/jitsi/jitsiNative';
import type {
  ChatMessage,
  JitsiParticipant,
  LanguageCode,
  MeetingIdentity,
} from '../services/jitsi/types';
import type { MeetingStatus } from './useJitsiMeeting';
import type { MediaEffectSettings } from '../services/meetingPreferences';
import { applyNoiseCancel, processVideoTrack } from '../services/mediaEffects';
import { isAppAway } from '../services/meetingPresence';
import {
  acquireScreenWakeLock,
  installMediaSession,
  refreshScreenWakeLock,
  releaseScreenWakeLock,
  resumeMediaElements,
  watchMediaResume,
} from '../services/mediaResilience';

/**
 * Sabeel-controlled media on top of native lib-jitsi-meet.
 *
 * Firestore keeps only presence, chat, moderation, admissions and board data.
 * The hook keeps the exact `useP2PMeeting` return surface so MeetPage, the mini
 * window, the speaker meter and board gating do not need to know which WebRTC
 * backend is carrying audio and video.
 */

interface UseJitsiNativeMeetingArgs {
  enabled: boolean;
  roomSlug: string;
  identity: MeetingIdentity;
  language: LanguageCode;
  onLeaveRequest: () => void;
  onKicked?: () => void;
  retryToken?: number;
  /** Verified auth UID from the access gate. */
  userId?: string;
  /** Only the link owner / main account gets staff controls in a room. */
  canModerate?: boolean;
  /** Main admin or an explicitly approved recorder; checked again server-side. */
  recordingAllowed?: boolean;
  startMuted?: boolean;
  startCameraOff?: boolean;
  /** Optional camera/microphone effects from the in-meeting AV sheet. */
  effects?: MediaEffectSettings;
}

type Role = 'teacher' | 'student';

interface RoomParticipant {
  uid: string;
  name: string;
  role: Role;
  moderator: boolean;
  presenter: boolean;
  raisedHand: boolean;
  micOn: boolean;
  cameraOn: boolean;
  screenSharing: boolean | 'camera';
  appHidden?: boolean;
  joinedAt: number;
  lastSeen?: number;
}

interface RoomCommand {
  from: string;
  to: string;
  type: 'kick' | 'mute-all' | 'unmute-all' | 'camera-on-all' | 'end-meeting';
  target?: string;
  createdAt: number;
}

const COMMAND_TTL_MS = 15_000;
const HEARTBEAT_MS = 10_000;
const PRESENCE_TTL_MS = 45_000;
// Only a moderator may evict an absent peer, and only after a long grace:
// mobile browsers throttle timers hard in the background, so a 45s heartbeat
// gap is normal and must not delete a student who is still in class.
const PRESENCE_EVICT_MS = 5 * 60_000;
const MISSING_PRESENCE_GRACE_MS = 8000;
// meet.jit.si caps a room at 90 minutes. The owner rotates the internal room
// name at minute 80 while the public /meet/:slug link stays identical.
const JITSI_EPOCH_MS = 80 * 60 * 1000;

const livePresence = (participant: RoomParticipant) =>
  Date.now() - Number(participant.lastSeen || participant.joinedAt || 0) <= PRESENCE_TTL_MS;

export function useJitsiNativeMeeting({
  enabled,
  roomSlug,
  identity,
  language,
  onLeaveRequest,
  onKicked,
  retryToken = 0,
  userId,
  canModerate = false,
  recordingAllowed = false,
  startMuted = false,
  startCameraOff = false,
  effects,
}: UseJitsiNativeMeetingArgs) {
  const roomName = useMemo(() => toLiveKitRoomName(roomSlug), [roomSlug]);
  const [epoch, setEpoch] = useState(0);
  const paths = useMemo(
    () => ({
      participants: collection(db, 'meetRooms', roomName, 'participants'),
      attendance: collection(db, 'meetRooms', roomName, 'attendance'),
      messages: collection(db, 'meetRooms', roomName, 'messages'),
      commands: collection(db, 'meetRooms', roomName, 'commands'),
      waiting: collection(db, 'meetRooms', roomName, 'waiting'),
      room: doc(db, 'rooms', roomName),
      spotlight: doc(db, 'meetRooms', roomName, 'boardMeta', 'spotlight'),
    }),
    [roomName]
  );

  const [status, setStatus] = useState<MeetingStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [presentationSource, setPresentationSource] = useState<'screen' | 'camera' | null>(null);
  const [presentationNotice, setPresentationNotice] = useState<string | null>(null);
  const [handRaised, setHandRaised] = useState(false);
  const [presenter, setPresenter] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [micBusy, setMicBusy] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [mutedByTeacher, setMutedByTeacher] = useState(false);
  const [peerConnected, setPeerConnected] = useState(false);
  const [connectionState, setConnectionState] = useState<JitsiConnectionState | 'idle'>('idle');
  const [spotlightUid, setSpotlightUid] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [participants, setParticipants] = useState<JitsiParticipant[]>([]);
  const [effectiveRole, setEffectiveRole] = useState<Role>('student');
  const [recording, setRecording] = useState(false);

  const uidRef = useRef('');
  const micBusyRef = useRef(false);
  const recordingRef = useRef(false);
  const recordingBusyRef = useRef(false);
  const recordingAllowedRef = useRef(recordingAllowed);
  recordingAllowedRef.current = recordingAllowed;
  const roleRef = useRef<Role>('student');
  const displayNameRef = useRef(identity.displayName);
  displayNameRef.current = identity.displayName;
  const languageRef = useRef(language);
  languageRef.current = language;
  const presenceRef = useRef<Map<string, RoomParticipant>>(new Map());
  const jitsiRemoteRef = useRef<JitsiRemoteParticipant[]>([]);
  const namesRef = useRef<Map<string, string>>(new Map());
  const leavingRef = useRef(false);
  const onLeaveRef = useRef(onLeaveRequest);
  onLeaveRef.current = onLeaveRequest;
  const onKickedRef = useRef(onKicked);
  onKickedRef.current = onKicked;
  const suppressLeaveRef = useRef(false);
  const missingPresenceSinceRef = useRef<number | null>(null);
  const lastPresenceRecreateRef = useRef(0);
  const sessionGenerationRef = useRef(0);
  const flagsRef = useRef({
    micOn: false,
    cameraOn: false,
    handRaised: false,
    screenSharing: false,
    presenter: false,
  });
  const audioRef = useRef<MediaStreamTrack | null>(null);
  const videoRef = useRef<MediaStreamTrack | null>(null);
  const screenRef = useRef<MediaStreamTrack | null>(null);
  const sessionRef = useRef<JitsiNativeSession | null>(null);
  const nativeScreenSessionRef = useRef<NativeScreenSession | null>(null);
  const presentationSourceRef = useRef<'screen' | 'camera' | null>(null);
  const presentationNoticeTimerRef = useRef<number | null>(null);
  const unsubsRef = useRef<Array<() => void>>([]);
  const requestingMediaRef = useRef(false);
  const effectsRef = useRef<MediaEffectSettings | undefined>(effects);
  const processedVideoRef = useRef<{ stop: () => void } | null>(null);
  const epochRef = useRef(0);
  const epochReadyRef = useRef(false);
  const commandCleanupRef = useRef<number[]>([]);
  const processedRef = useRef<Set<string>>(new Set());
  const touchPresenceRef = useRef<() => void>(() => undefined);
  const stoppingPresentationRef = useRef(false);
  const joinedOnceRef = useRef(false);
  const awayRef = useRef(isAppAway());
  // Once a UID has actually shared, an explicit `screenSharing: false` in its
  // presence doc is the stop signal. LJM's source-remove event can be dropped,
  // so a stale desktop track must never keep a presentation tile alive.
  const sharingSeenRef = useRef<Set<string>>(new Set());
  const sharingPresenterRef = useRef<string | null>(null);
  // Immutable attendance facts for the admin CSV report. Unlike presence,
  // these records survive hangup and tab close so a lesson can be audited.
  const joinedAtRef = useRef(0);
  const awayPeriodsRef = useRef(0);
  const awayMsRef = useRef(0);
  const awaySinceRef = useRef<number | null>(null);
  // Re-creating a MediaStream on every Firestore heartbeat detaches and
  // reattaches <video srcObject>, which shows up as a short black flicker and
  // an audio gap every few seconds. Keep one stream per immutable track set.
  const streamCacheRef = useRef<Map<string, { stream: MediaStream; tracks: MediaStreamTrack[] }>>(
    new Map()
  );

  const streamFor = useCallback((tracks: MediaStreamTrack[]) => {
    const key = tracks.map((track) => track.id).join('|') || 'empty';
    const cached = streamCacheRef.current.get(key);
    if (
      cached &&
      cached.tracks.length === tracks.length &&
      cached.tracks.every((track, index) => track === tracks[index])
    ) {
      return cached.stream;
    }
    // Drop streams whose tracks have ended and cap the cache so rapid joins,
    // device swaps and epoch rotations cannot pile up detached MediaStreams.
    streamCacheRef.current.forEach((entry, entryKey) => {
      if (entryKey !== key && entry.tracks.some((track) => track.readyState === 'ended')) {
        streamCacheRef.current.delete(entryKey);
      }
    });
    if (streamCacheRef.current.size >= 12) {
      const oldest = streamCacheRef.current.keys().next().value;
      if (oldest !== undefined) streamCacheRef.current.delete(oldest);
    }
    const stream = new MediaStream(tracks);
    streamCacheRef.current.set(key, { stream, tracks });
    return stream;
  }, []);

  const syncParticipants = useCallback(() => {
    const self: JitsiParticipant = {
      id: 'local',
      displayName: displayNameRef.current,
      role: 'student',
      isLocal: true,
      isModerator: roleRef.current === 'teacher',
      presenter: flagsRef.current.presenter,
      raisedHand: flagsRef.current.handRaised,
      micOn: flagsRef.current.micOn,
      cameraOn: flagsRef.current.cameraOn,
      screenSharing: flagsRef.current.screenSharing,
      presentationSource: presentationSourceRef.current ?? undefined,
      appHidden: awayRef.current,
      mediaStream: streamFor(
        [audioRef.current, videoRef.current].filter(Boolean) as MediaStreamTrack[]
      ),
    };
    if (flagsRef.current.screenSharing && screenRef.current) {
      self.screenStream = streamFor([screenRef.current]);
    }

    // Jitsi endpoint ids are not Firebase UIDs. Every client publishes its UID
    // as a Jitsi presence property so the authoritative Firestore roster can
    // still drive names, badges and moderation.
    const remotesByKey = new Map<string, JitsiRemoteParticipant[]>();
    jitsiRemoteRef.current.forEach((remote) => {
      const key = remote.uid && presenceRef.current.has(remote.uid) ? remote.uid : remote.id;
      const list = remotesByKey.get(key) || [];
      list.push(remote);
      remotesByKey.set(key, list);
    });

    const others: JitsiParticipant[] = [];
    presenceRef.current.forEach((presence, id) => {
      // `self` is appended separately. Firestore also stores our own presence
      // doc, so skipping it here prevents two tiles with the same name.
      if (id === uidRef.current) return;
      const sources = remotesByKey.get(id) || [];
      const audioTracks = sources
        .map((item) => item.audio)
        .filter((item): item is MediaStreamTrack => Boolean(item && item.readyState === 'live'));
      const videoTracks = sources
        .map((item) => item.video)
        .filter((item): item is MediaStreamTrack => Boolean(item && item.readyState === 'live'));
      const screenTracks = sources
        .map((item) => item.screen)
        .filter((item): item is MediaStreamTrack => Boolean(item && item.readyState === 'live'));
      // The Jitsi track mute flag is the ground truth for video: Firestore
      // presence can lag behind a camera toggle and keep a dead tile lit.
      const videoSource = sources.find((item) => item.video);
      // Once this UID has shared, its explicit `false` beats a lingering Jitsi
      // track: source-remove is not guaranteed to reach every endpoint.
      const stopped = sharingSeenRef.current.has(id) && presence.screenSharing === false;
      const screenStream = stopped ? undefined : screenTracks.length ? streamFor(screenTracks) : undefined;
      others.push({
        id,
        displayName: String(presence.name || namesRef.current.get(id) || id).slice(0, 100),
        role: presence.role === 'teacher' ? 'teacher' : 'student',
        isLocal: false,
        isModerator: Boolean(presence.moderator),
        presenter: Boolean(presence.presenter),
        raisedHand: Boolean(presence.raisedHand),
        micOn: sources.find((item) => item.audio)?.micOn ?? presence.micOn,
        cameraOn: videoSource ? videoSource.cameraOn : presence.cameraOn,
        screenSharing: stopped ? false : Boolean(presence.screenSharing) || screenTracks.length > 0,
        presentationSource: presence.screenSharing === 'camera' ? 'camera' : 'screen',
        appHidden: Boolean(presence.appHidden),
        mediaStream: streamFor([...audioTracks, ...videoTracks]),
        screenStream,
      });
    });

    // A tiny window can exist before the Jitsi presence property arrives. Keep
    // the stream visible under its endpoint id until the UID is known.
    const ownEndpointId = sessionRef.current?.getLocalEndpointId?.();
    jitsiRemoteRef.current.forEach((remote) => {
      const key = remote.uid && presenceRef.current.has(remote.uid) ? remote.uid : remote.id;
      if (
        key === uidRef.current ||
        remote.uid === uidRef.current ||
        remote.id === ownEndpointId ||
        presenceRef.current.has(key)
      ) {
        return;
      }
      const stream = streamFor(
        [remote.audio, remote.video].filter((item): item is MediaStreamTrack => Boolean(item))
      );
      others.push({
        id: key,
        displayName: remote.displayName.slice(0, 100),
        role: 'student',
        isLocal: false,
        isModerator: false,
        presenter: false,
        raisedHand: false,
        micOn: remote.micOn,
        cameraOn: remote.cameraOn,
        screenSharing: Boolean(remote.screen),
        mediaStream: stream,
        screenStream: remote.screen ? streamFor([remote.screen]) : undefined,
      });
    });

    // Final safety net: a stale Jitsi endpoint and its Firestore UID must
    // never produce two rows for the same person.
    const roster = new Map<string, JitsiParticipant>();
    [self, ...others].forEach((person) => {
      if (!roster.has(person.id)) roster.set(person.id, person);
    });
    setParticipants([...roster.values()]);
  }, [streamFor]);

  const applyLocalStreams = useCallback(
    (streams: JitsiLocalStreams) => {
      audioRef.current = streams.audio || null;
      videoRef.current = streams.video || null;
      screenRef.current = streams.screen || null;
      flagsRef.current.micOn = streams.micOn;
      flagsRef.current.cameraOn = streams.cameraOn;
      flagsRef.current.screenSharing = streams.screenSharing;
      setMicOn(streams.micOn);
      setCameraOn(streams.cameraOn);
      setScreenSharing(streams.screenSharing);
      if (!streams.screen) {
        presentationSourceRef.current = null;
        setPresentationSource(null);
      }
      syncParticipants();
    },
    [syncParticipants]
  );

  const applyMediaEffects = useCallback(
    async (session: JitsiNativeSession, streams: JitsiLocalStreams) => {
      const settings = effectsRef.current;
      // Echo cancellation is a safety default, not an opt-in effect. It must
      // also be re-applied after the browser re-opens a device on return.
      const noiseCancel = settings?.noiseCancel !== false;
      session.setNoiseCancel(noiseCancel);
      applyNoiseCancel(streams.audio ?? null, noiseCancel);
      if (!settings) return;
      const needsVideo = settings.blurBackground || settings.brightness > 1;
      const source = session.getEffectSourceVideo();
      if (!needsVideo || !source) {
        processedVideoRef.current?.stop();
        processedVideoRef.current = null;
        await session.restoreSourceVideo();
        return;
      }
      processedVideoRef.current?.stop();
      processedVideoRef.current = null;
      const processed = await processVideoTrack(source, settings);
      if (sessionRef.current !== session) {
        processed.stop();
        return;
      }
      processedVideoRef.current = processed;
      await session.publishProcessedVideo(processed.track);
      // The published track is the canvas copy; keep the hook's refs in sync.
      audioRef.current = streams.audio ?? null;
      videoRef.current = processed.track;
      syncParticipants();
    },
    [syncParticipants]
  );

  // Re-apply immediately when the student changes an effect in the AV sheet.
  useEffect(() => {
    effectsRef.current = effects;
    const session = sessionRef.current;
    if (!session) return;
    void applyMediaEffects(session, session.getLocalStreams());
  }, [effects, applyMediaEffects]);

  const updateMyDoc = useCallback(
    async (patch: Partial<RoomParticipant>) => {
      if (!uidRef.current) return;
      // Presence is best-effort signalling: a failed heartbeat must never
      // become an unhandled promise rejection on every toggle.
      await setDoc(doc(paths.participants, uidRef.current), patch, { merge: true }).catch(
        () => undefined
      );
    },
    [paths.participants]
  );

  /** Recreate the presence doc when a transient snapshot makes it disappear. */
  const recreatePresence = useCallback(async () => {
    const uid = uidRef.current;
    if (!uid) return;
    const role = roleRef.current;
    await setDoc(
      doc(paths.participants, uid),
      {
        uid,
        name: displayNameRef.current || 'Sabeel Student',
        role,
        moderator: role === 'teacher',
        presenter: role === 'teacher',
        raisedHand: false,
        micOn: flagsRef.current.micOn,
        cameraOn: flagsRef.current.cameraOn,
        screenSharing: false,
        appHidden: isAppAway(),
        joinedAt: Date.now(),
        lastSeen: Date.now(),
      } satisfies RoomParticipant,
      { merge: true }
    ).catch(() => undefined);
  }, [paths.participants]);

  /** Moderation needs a Firebase UID, never a short-lived Jitsi endpoint id. */
  const moderationUid = useCallback((id: string) => {
    if (presenceRef.current.has(id)) return id;
    return jitsiRemoteRef.current.find((remote) => remote.id === id)?.uid ?? null;
  }, []);

  /** One durable attendance row per participant per lesson session. */
  const writeAttendance = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!uidRef.current) return;
      await setDoc(
        doc(paths.attendance, uidRef.current),
        {
          uid: uidRef.current,
          name: displayNameRef.current || 'Sabeel Student',
          role: roleRef.current,
          roomSlug,
          joinedAt: joinedAtRef.current || Date.now(),
          awayPeriods: awayPeriodsRef.current,
          awayMs: awayMsRef.current,
          ...patch,
        },
        { merge: true }
      ).catch(() => undefined);
    },
    [paths.attendance, roomSlug]
  );

  // Tell the moderator when a student leaves the app screen but keeps the room
  // alive in the background. Visibility is a local signal only: Firestore still
  // carries just signalling state, never media.
  useEffect(() => {
    if (!enabled) return;
    const updateAway = () => {
      const hidden = isAppAway();
      if (awayRef.current === hidden) return;
      if (hidden) {
        awayPeriodsRef.current += 1;
        awaySinceRef.current = Date.now();
      } else if (awaySinceRef.current !== null) {
        awayMsRef.current += Date.now() - awaySinceRef.current;
        awaySinceRef.current = null;
      }
      awayRef.current = hidden;
      void updateMyDoc({ appHidden: hidden });
      void writeAttendance({ lastSeen: Date.now() });
      syncParticipants();
    };
    document.addEventListener('visibilitychange', updateAway);
    window.addEventListener('pagehide', updateAway);
    window.addEventListener('pageshow', updateAway);
    window.addEventListener('blur', updateAway);
    window.addEventListener('focus', updateAway);
    return () => {
      document.removeEventListener('visibilitychange', updateAway);
      window.removeEventListener('pagehide', updateAway);
      window.removeEventListener('pageshow', updateAway);
      window.removeEventListener('blur', updateAway);
      window.removeEventListener('focus', updateAway);
    };
  }, [enabled, syncParticipants, updateMyDoc, writeAttendance]);

  const requestMedia = useCallback(async (target?: JitsiNativeSession) => {
    const session = target || sessionRef.current;
    if (!session || requestingMediaRef.current) return;
    requestingMediaRef.current = true;
    try {
      // A denied permission is cached by the session. On any retry with a
      // missing track, clear that cache so getUserMedia is asked again.
      const before = session.getLocalStreams();
      if (!before.audio || !before.video) session.resetMedia();
      await session.ensureMedia();
      // A retry/epoch rotation may have replaced the session while permission
      // prompts were open. Never apply an old session's tracks to the new one.
      if (sessionRef.current !== session) return;
      const streams = session.getLocalStreams();
      applyLocalStreams(streams);
      let effectsError: string | null = null;
      try {
        await applyMediaEffects(session, streams);
      } catch {
        // Keep the unprocessed tracks rather than losing the whole retry.
        effectsError = 'تعذّر تطبيق تأثيرات الكاميرا — المكالمة تعمل بالصورة الأساسية.';
      }
      const haveAudio = Boolean(streams.audio);
      const haveVideo = Boolean(streams.video);
      const trackError = !haveAudio && !haveVideo
        ? 'تعذّر الوصول للميكروفون والكاميرا. اسمح بالصلاحيات ثم أعد المحاولة.'
        : !haveVideo
          ? 'الكاميرا غير متاحة — الميكروفون يعمل فقط.'
          : !haveAudio
            ? 'الميكروفون غير متاح — الكاميرا تعمل فقط.'
            : null;
      setMediaError(trackError ?? effectsError);
      void updateMyDoc({ micOn: streams.micOn, cameraOn: streams.cameraOn });
    } finally {
      requestingMediaRef.current = false;
    }
  }, [applyLocalStreams, applyMediaEffects, updateMyDoc]);

  // A backgrounded phone releases devices and suspends audio. On return, replay
  // the media elements and re-open any track that ended. The APK's foreground
  // service stays the reliable path for continuing the call off-screen.
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const stopWatching = watchMediaResume(() => {
      if (disposed || !uidRef.current || leavingRef.current) return;
      void refreshScreenWakeLock();
      const session = sessionRef.current;
      if (!session) return;
      const local = session.getLocalStreams();
      const ended = [local.audio, local.video, local.screen].some(
        (track) => track && track.readyState !== 'live'
      );
      if (ended) {
        session.resetMedia();
        void requestMedia(session);
      }
    });
    void acquireScreenWakeLock();
    const stopSession = installMediaSession('سبيل ميتينج', () => {
      void resumeMediaElements();
    });
    return () => {
      disposed = true;
      stopWatching();
      stopSession();
      releaseScreenWakeLock();
    };
  }, [enabled, requestMedia]);

  const resolveEpoch = useCallback(
    async (isModerator: boolean): Promise<number> => {
      const snapshot = await getDoc(paths.room).catch(() => null);
      const data = snapshot?.data();
      let next = Number(data?.jitsiEpoch ?? 0);
      let startedAt = Number(data?.jitsiEpochStartedAt ?? 0);
      if (!Number.isFinite(next) || next < 0) next = 0;
      if (!Number.isFinite(startedAt)) startedAt = 0;
      // A failed/unknown read must NEVER create a new room name locally — that
      // would split one class into two unrelated meetings.
      if (isModerator && snapshot?.exists()) {
        if (!startedAt) {
          startedAt = Date.now();
          await setDoc(paths.room, { jitsiEpochStartedAt: startedAt }, { merge: true }).catch(
            () => undefined
          );
        } else if (Date.now() - startedAt >= JITSI_EPOCH_MS) {
          const proposed = next + 1;
          startedAt = Date.now();
          await setDoc(
            paths.room,
            { jitsiEpoch: proposed, jitsiEpochStartedAt: startedAt },
            { merge: true }
          ).catch(() => undefined);
          // Never join a locally invented room: if the write failed, students
          // still read the old epoch and the class would split in two.
          const confirmed = await getDoc(paths.room).catch(() => null);
          const confirmedEpoch = Number(confirmed?.data()?.jitsiEpoch ?? next);
          next = Number.isFinite(confirmedEpoch) && confirmedEpoch >= proposed ? proposed : next;
        }
      }
      epochReadyRef.current = true;
      return next;
    },
    [paths.room]
  );

  // Native bubble ticks keep media and presence alive while the app is in the
  // background, where browser timers are throttled.
  useEffect(() => {
    const touch = () => touchPresenceRef.current();
    const onVisible = () => {
      if (document.visibilityState === 'visible') touch();
    };
    window.addEventListener('sabeel:keep-alive', touch);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', touch);
    return () => {
      window.removeEventListener('sabeel:keep-alive', touch);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', touch);
      touchPresenceRef.current = () => undefined;
    };
  }, []);

  /** Idempotent, non-toggle mic control used by PTT and admin commands. */
  const setMicEnabledDirect = useCallback(
    async (enabled: boolean) => {
      if (micBusyRef.current) return;
      const session = sessionRef.current;
      if (!session || flagsRef.current.micOn === enabled) return;
      micBusyRef.current = true;
      setMicBusy(true);
      setMicError(null);
      // An unanswered permission prompt must not disable the mic button forever.
      const busyTimer = window.setTimeout(() => {
        micBusyRef.current = false;
        setMicBusy(false);
      }, 15000);
      try {
        await session.ensureMedia();
        if (sessionRef.current !== session) return;
        await session.setMicEnabled(enabled);
        if (sessionRef.current !== session) return;
        const streams = session.getLocalStreams();
        if (enabled && (!streams.audio || !streams.micOn)) throw new Error('microphone unavailable');
        applyLocalStreams(streams);
        setMicOn(streams.micOn);
        if (enabled && streams.micOn) setMutedByTeacher(false);
        void updateMyDoc({ micOn: streams.micOn });
      } catch {
        const streams = sessionRef.current === session ? session.getLocalStreams() : null;
        if (streams) {
          applyLocalStreams(streams);
          setMicOn(streams.micOn);
        }
        setMicError(
          languageRef.current === 'ar'
            ? enabled
              ? 'تعذّر فتح الميكروفون. اسمح بالإذن ثم اضغط إعادة المحاولة.'
              : 'تعذّر كتم الميكروفون. حاول مرة أخرى.'
            : enabled
              ? 'Could not unmute. Allow microphone access, then retry.'
              : 'Could not mute the microphone. Try again.'
        );
      } finally {
        window.clearTimeout(busyTimer);
        micBusyRef.current = false;
        setMicBusy(false);
      }
    },
    [applyLocalStreams, updateMyDoc]
  );

  /** Idempotent camera control used by the admin "camera on for all" command. */
  const setCameraEnabledDirect = useCallback(
    async (enabled: boolean) => {
      const session = sessionRef.current;
      if (!session || flagsRef.current.cameraOn === enabled) return;
      await session.ensureMedia();
      if (sessionRef.current !== session) return;
      await session.setCameraEnabled(enabled);
      if (sessionRef.current !== session) return;
      const streams = session.getLocalStreams();
      applyLocalStreams(streams);
      setCameraOn(streams.cameraOn);
      void updateMyDoc({ cameraOn: streams.cameraOn });
    },
    [applyLocalStreams, updateMyDoc]
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let joined = false;
    const generation = ++sessionGenerationRef.current;
    missingPresenceSinceRef.current = null;
    lastPresenceRecreateRef.current = 0;
    micBusyRef.current = false;
    setMicBusy(false);
    const sessionStartedAt = Date.now();
    const unsubs = unsubsRef.current;
    epochReadyRef.current = false;
    const joinTimer = window.setTimeout(() => {
      if (!cancelled && !joined) {
        setError('تعذّر الاتصال بـ Firebase أو خادم المكالمة. تحقق من الإنترنت ثم أعد المحاولة.');
        setStatus('error');
      }
    // LJM can spend 20s connecting and another 25s joining the conference.
    // A shorter outer deadline produced a false "retry" screen on slow networks.
    }, 60000);
    let heartbeat = 0;

    const start = async () => {
      try {
        // A silent epoch rotation joins a new Jitsi room behind the scenes;
        // keep the stage mounted so video, mini window and bubble do not flap.
        setStatus(joinedOnceRef.current ? 'joined' : 'connecting');
        setError(null);
        setMicError(null);
        setMutedByTeacher(false);
        setConnectionState('connecting');
        setRecording(false);
        recordingRef.current = false;
        suppressLeaveRef.current = false;
        const user = auth.currentUser || (await signInAnonymously(auth).then((result) => result.user));
        if (cancelled) return;
        if (!user) throw new Error('تعذّر إنشاء هوية المستخدم');
        if (userId && user.uid !== userId) {
          setError('تغيّرت هوية الدخول. أعد فتح رابط الفصل.');
          setStatus('error');
          return;
        }

        uidRef.current = user.uid;
        const role: Role = canModerate ? 'teacher' : 'student';
        roleRef.current = role;
        setEffectiveRole(role);

        // Only the room owner/admin may evict a stale peer. A plain student
        // deleting another participant's doc caused backgrounded students to
        // vanish from the roster and get bounced out by their own listener.
        const oldPresence = canModerate
          ? await getDocs(paths.participants).catch(() => null)
          : null;
        oldPresence?.docs.forEach((item) => {
          const data = item.data() as RoomParticipant;
          if (item.id === user.uid || !data || typeof data.uid !== 'string') return;
          if (jitsiRemoteRef.current.some((remote) => remote.uid === data.uid)) return;
          if (Date.now() - Number(data.lastSeen || data.joinedAt || 0) > PRESENCE_EVICT_MS) {
            void deleteDoc(item.ref).catch(() => undefined);
          }
        });
        const selfDoc = oldPresence?.docs.find((item) => item.id === user.uid);
        const selfData = selfDoc?.data() as RoomParticipant | undefined;
        const selfLive = Boolean(selfDoc && selfData && livePresence(selfData));

        if (!selfLive) {
          await deleteDoc(doc(paths.participants, user.uid)).catch(() => undefined);
          await setDoc(doc(paths.participants, user.uid), {
            uid: user.uid,
            name: displayNameRef.current || 'Sabeel Student',
            role,
            moderator: role === 'teacher',
            presenter: role === 'teacher',
            raisedHand: false,
            micOn: flagsRef.current.micOn,
            cameraOn: flagsRef.current.cameraOn,
            screenSharing: false,
            appHidden: isAppAway(),
            joinedAt: Date.now(),
            lastSeen: Date.now(),
          } satisfies RoomParticipant);
        } else if (canModerate) {
          await setDoc(doc(paths.participants, user.uid), {
            uid: user.uid,
            name: displayNameRef.current || 'Sabeel Student',
            role,
            moderator: role === 'teacher',
            presenter: role === 'teacher',
            raisedHand: flagsRef.current.handRaised,
            micOn: flagsRef.current.micOn,
            cameraOn: flagsRef.current.cameraOn,
            screenSharing: flagsRef.current.screenSharing,
            appHidden: isAppAway(),
            joinedAt: Number(selfData?.joinedAt || Date.now()),
            lastSeen: Date.now(),
          } satisfies RoomParticipant);
        } else {
          await updateMyDoc({ lastSeen: Date.now() }).catch(() => undefined);
        }
        // A fresh lesson starts a new attendance row. A silent epoch rotation
        // reuses the open row so one class stays one record in the CSV report.
        if (selfLive) {
          joinedAtRef.current = Number(selfData?.joinedAt || Date.now());
        } else {
          joinedAtRef.current = Date.now();
          awayPeriodsRef.current = 0;
          awayMsRef.current = 0;
          awaySinceRef.current = null;
        }
        void writeAttendance({ joinedAt: joinedAtRef.current, leftAt: null, lastSeen: Date.now() });
        if (cancelled) return;
        const livePresenter = selfLive && !canModerate ? Boolean(selfData?.presenter) : role === 'teacher';
        setPresenter(livePresenter);
        flagsRef.current.presenter = livePresenter;

        const currentEpoch = await resolveEpoch(canModerate);
        if (cancelled) return;
        epochRef.current = currentEpoch;
        const jitsiRoom = toJitsiNativeRoomName(roomSlug, currentEpoch);

        // JaaS needs a signed JWT for every participant. The private key lives
        // only in our Worker; the browser sends its Firebase ID token so the
        // moderator flag is decided server-side from the verified UID.
        let jwt: string | undefined;
        if (JAAS_APP_ID) {
          const idToken = await user.getIdToken();
          if (cancelled) return;
          const response = await fetch(JAAS_TOKEN_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              room: jitsiRoom,
              name: displayNameRef.current || 'Sabeel Student',
              uid: user.uid,
            }),
          });
          if (!response.ok) {
            const detail = (await response.text()).slice(0, 160);
            throw new Error(detail || 'تعذّر الحصول على تصريح المكالمة. أعد المحاولة.');
          }
          jwt = (await response.text()).trim();
          if (!jwt) throw new Error('تصريح المكالمة فارغ. أعد المحاولة.');
        }
        if (cancelled) return;

        const session = new JitsiNativeSession({
          roomName: jitsiRoom,
          displayName: displayNameRef.current,
          uid: user.uid,
          startMuted,
          startCameraOff,
          appId: JAAS_APP_ID || undefined,
          jwt,
          callbacks: {
            onJoined: () => {
              if (cancelled) return;
              joined = true;
              joinedOnceRef.current = true;
              window.clearTimeout(joinTimer);
              setStatus('joined');
              setError(null);
            },
            onRemoteParticipants: (remotes) => {
              if (cancelled) return;
              jitsiRemoteRef.current = remotes;
              syncParticipants();
            },
            onLocalStreams: (streams) => {
              if (!cancelled) applyLocalStreams(streams);
            },
            onConnectionState: (state) => {
              if (cancelled) return;
              setPeerConnected(state === 'connected');
              setConnectionState(state);
              // A recovered connection must lift a transient error screen.
              if (state === 'connected' && joinedOnceRef.current) {
                setError(null);
                setStatus('joined');
              }
            },
            onRecordingChange: (active) => {
              if (cancelled) return;
              recordingRef.current = active;
              setRecording(active);
            },
            onError: (failure) => {
              if (cancelled) return;
              setError(failure.message);
              setStatus('error');
            },
          },
        });
        sessionRef.current = session;
        await session.connect();
        if (cancelled) return;
        void requestMedia(session);

        const touchPresence = () => {
          if (uidRef.current && !leavingRef.current) {
            void updateMyDoc({ lastSeen: Date.now() }).catch(() => undefined);
            void writeAttendance({ lastSeen: Date.now() });
          }
        };
        touchPresenceRef.current = touchPresence;
        heartbeat = window.setInterval(touchPresence, HEARTBEAT_MS);

        unsubs.push(
          onSnapshot(paths.room, (snapshot) => {
            if (!epochReadyRef.current) return;
            const next = Number(snapshot.data()?.jitsiEpoch ?? 0);
            // Only forward moves are real rotations. A cached offline snapshot
            // can replay an older epoch and must never send class back to an
            // empty room.
            if (Number.isFinite(next) && next > epochRef.current) {
              epochRef.current = next;
              setEpoch(next);
            }
          })
        );

        unsubs.push(
          onSnapshot(paths.spotlight, (snapshot) => {
            const uid = snapshot.data()?.uid;
            setSpotlightUid(typeof uid === 'string' && uid ? uid : null);
          })
        );

        unsubs.push(
          onSnapshot(query(paths.participants), (snapshot) => {
            const docs = snapshot.docs
              .map((item) => item.data() as RoomParticipant)
              .filter(
                (item) =>
                  item && typeof item.uid === 'string' && item.uid && item.uid !== uidRef.current
              )
              .filter(livePresence);
            presenceRef.current = new Map(docs.map((item) => [item.uid, item]));
            docs.forEach((item) => {
              namesRef.current.set(item.uid, item.name);
              if (item.screenSharing) sharingSeenRef.current.add(item.uid);
            });
            syncParticipants();

            const mine = snapshot.docs.find((item) => item.id === uidRef.current);
            if (!mine && !leavingRef.current && !suppressLeaveRef.current) {
              // Two tabs share one Firebase identity. If the other tab still
              // has a live Jitsi endpoint, its heartbeat owns the same doc —
              // do not kick this tab out because the document blinked.
              const otherTab = jitsiRemoteRef.current.some(
                (remote) => remote.uid === uidRef.current
              );
              if (otherTab) {
                missingPresenceSinceRef.current = null;
                void updateMyDoc({ lastSeen: Date.now() });
                return;
              }
              // A missing presence doc is not proof of a kick: a rejected
              // heartbeat or a moderator's stale eviction can remove it. Recreate
              // it and allow a grace period before leaving the room.
              const now = Date.now();
              if (!missingPresenceSinceRef.current) missingPresenceSinceRef.current = now;
              if (now - lastPresenceRecreateRef.current > 1200) {
                lastPresenceRecreateRef.current = now;
                void recreatePresence();
              }
              if (now - missingPresenceSinceRef.current < MISSING_PRESENCE_GRACE_MS) return;
              onLeaveRef.current();
              return;
            }
            missingPresenceSinceRef.current = null;
            if (mine) {
              const data = mine.data() as RoomParticipant;
              flagsRef.current.presenter = Boolean(data.presenter);
              flagsRef.current.handRaised = Boolean(data.raisedHand);
              setPresenter(Boolean(data.presenter));
              setHandRaised(Boolean(data.raisedHand));
              if (data.moderator && roleRef.current !== 'teacher') {
                roleRef.current = 'teacher';
                setEffectiveRole('teacher');
                flagsRef.current.presenter = true;
                setPresenter(true);
              } else if (!data.moderator && roleRef.current === 'teacher' && !canModerate) {
                roleRef.current = 'student';
                setEffectiveRole('student');
              }
            }

            // Presentation is a single seat. When a granted student stops
            // sharing, the moderator must get the seat back automatically —
            // otherwise the share button disappears for the teacher and nobody
            // can present the next item.
            if (canModerate && !leavingRef.current) {
              const active = docs.find((item) => item.screenSharing);
              if (active) {
                sharingPresenterRef.current = active.uid;
              } else if (sharingPresenterRef.current) {
                const previous = sharingPresenterRef.current;
                sharingPresenterRef.current = null;
                if (previous !== uidRef.current) {
                  void setDoc(
                    doc(paths.participants, previous),
                    { presenter: false, lastSeen: Date.now() },
                    { merge: true }
                  ).catch(() => undefined);
                }
                if (!flagsRef.current.presenter) void updateMyDoc({ presenter: true });
              }
            }
          })
        );

        unsubs.push(
          onSnapshot(query(paths.messages, orderBy('at')), (snapshot) => {
            setMessages(
              snapshot.docs.slice(-300).map((item) => {
                const data = item.data() as {
                  sender?: string;
                  senderUid?: string;
                  text?: string;
                  at?: number;
                };
                return {
                  id: item.id,
                  sender: String(data.sender || ''),
                  senderUid: String(data.senderUid || ''),
                  text: String(data.text || ''),
                  isLocal: String(data.senderUid || '') === uidRef.current,
                  at: Number(data.at || 0),
                };
              })
            );
          })
        );

        unsubs.push(
          onSnapshot(query(paths.commands, where('to', 'in', ['all', user.uid])), (snapshot) => {
            snapshot.forEach((item) => {
              const command = item.data() as RoomCommand;
              const id = item.id;
              if (processedRef.current.has(id)) return;
              processedRef.current.add(id);
              const createdAt = Number(command.createdAt || 0);
              if (
                createdAt > 0 &&
                (createdAt < sessionStartedAt - COMMAND_TTL_MS || createdAt > Date.now() + 5000)
              ) {
                void deleteDoc(doc(paths.commands, id)).catch(() => undefined);
                return;
              }
              const timer = window.setTimeout(() => {
                void deleteDoc(doc(paths.commands, id)).catch(() => undefined);
              }, 3500);
              commandCleanupRef.current.push(timer);
              if (command.type === 'kick' || command.type === 'end-meeting') {
                leavingRef.current = true;
                suppressLeaveRef.current = true;
                onKickedRef.current?.();
              } else if (command.type === 'mute-all') {
                void setMicEnabledDirect(false);
                setMutedByTeacher(true);
              } else if (command.type === 'unmute-all') {
                setMutedByTeacher(false);
                void setMicEnabledDirect(true);
              } else if (command.type === 'camera-on-all') {
                void setCameraEnabledDirect(true);
              }
              syncParticipants();
            });
          })
        );
      } catch (failure) {
        if (cancelled) return;
        setError(failure instanceof Error ? failure.message : 'تعذّر فتح الغرفة');
        setStatus('error');
      }
    };

    void start();

    return () => {
      cancelled = true;
      const ownEndpointId = sessionRef.current?.getLocalEndpointId?.();
      const otherTabLive = jitsiRemoteRef.current.some(
        (remote) => remote.uid === uidRef.current && remote.id !== ownEndpointId
      );
      window.clearTimeout(joinTimer);
      window.clearInterval(heartbeat);
      commandCleanupRef.current.forEach((timer) => window.clearTimeout(timer));
      commandCleanupRef.current = [];
      unsubs.forEach((unsubscribe) => unsubscribe());
      unsubsRef.current = [];
      processedRef.current.clear();
      processedVideoRef.current?.stop();
      processedVideoRef.current = null;
      void sessionRef.current?.dispose();
      sessionRef.current = null;
      jitsiRemoteRef.current = [];
      setConnectionState('idle');
      setPeerConnected(false);
      void nativeScreenSessionRef.current?.stop().catch(() => undefined);
      nativeScreenSessionRef.current = null;
      audioRef.current = null;
      videoRef.current = null;
      screenRef.current = null;
      presentationSourceRef.current = null;
      setPresentationSource(null);
      if (presentationNoticeTimerRef.current !== null) {
        window.clearTimeout(presentationNoticeTimerRef.current);
        presentationNoticeTimerRef.current = null;
      }
      streamCacheRef.current.clear();
      requestingMediaRef.current = false;
      micBusyRef.current = false;
      setMicBusy(false);
      missingPresenceSinceRef.current = null;
      stoppingPresentationRef.current = false;
      // Reconnects and epoch rotations restart this effect. Deleting our doc
      // from the *old* cleanup raced the new session's setDoc and ejected the
      // student. Defer the delete one tick and skip it when a newer session
      // has already taken over; a real unmount still cleans up presence.
      if (uidRef.current && !otherTabLive) {
        const leavingUid = uidRef.current;
        window.setTimeout(() => {
          if (sessionGenerationRef.current !== generation) return;
          void deleteDoc(doc(paths.participants, leavingUid)).catch(() => undefined);
        }, 0);
      } else if (uidRef.current) {
        void updateMyDoc({ micOn: false, cameraOn: false, screenSharing: false });
      }
      if (uidRef.current) {
        void writeAttendance({ leftAt: Date.now(), lastSeen: Date.now() });
      }
    };
  }, [
    enabled,
    epoch,
    paths,
    roomSlug,
    retryToken,
    userId,
    canModerate,
    startMuted,
    startCameraOff,
    resolveEpoch,
    requestMedia,
    recreatePresence,
    setMicEnabledDirect,
    setCameraEnabledDirect,
    applyLocalStreams,
    syncParticipants,
    updateMyDoc,
    writeAttendance,
  ]);

  // Wait for Jitsi's real mute flag before updating the UI. An optimistic flip
  // used to be reverted by onLocalStreams, which felt like a dead/laggy button.
  const toggleMic = useCallback(async () => {
    await setMicEnabledDirect(!flagsRef.current.micOn);
  }, [setMicEnabledDirect]);

  const toggleCamera = useCallback(() => {
    const next = !flagsRef.current.cameraOn;
    flagsRef.current.cameraOn = next;
    setCameraOn(next);
    void sessionRef.current?.setCameraEnabled(next);
    void updateMyDoc({ cameraOn: next });
    syncParticipants();
  }, [syncParticipants, updateMyDoc]);

  const toggleShareScreen = useCallback(async () => {
    if (!flagsRef.current.presenter) return;
    const session = sessionRef.current;
    if (!session) return;

    const stopPresentation = async () => {
      // Shared across calls: the original `onended` closure and a second click
      // must not run two full teardowns on the same Jitsi track.
      if (stoppingPresentationRef.current) return;
      stoppingPresentationRef.current = true;
      // Publish the stop before waiting for LJM teardown. Remote devices use
      // this flag as the authoritative signal, so a slow/failed removeTrack
      // can no longer leave their presentation tile stuck on screen.
      void updateMyDoc({ screenSharing: false });
      sharingSeenRef.current.delete(uidRef.current);
      try {
        const activeTrack = screenRef.current;
        if (activeTrack) activeTrack.onended = null;
        await nativeScreenSessionRef.current?.stop().catch(() => undefined);
        nativeScreenSessionRef.current = null;
        activeTrack?.stop();
        screenRef.current = null;
        // Wait until the desktop track is really gone from the conference;
        // clearing the UI first made it look like sharing had stopped while
        // the old track was still being sent.
        await session.stopScreenShare().catch(() => undefined);
        presentationSourceRef.current = null;
        setPresentationSource(null);
        setPresentationNotice(null);
        flagsRef.current.screenSharing = false;
        setScreenSharing(false);
        void updateMyDoc({ screenSharing: false });
        syncParticipants();
      } finally {
        stoppingPresentationRef.current = false;
      }
    };

    if (screenRef.current) {
      await stopPresentation();
      return;
    }

    let track: MediaStreamTrack | undefined;
    let source: 'screen' | 'camera' = 'screen';

    if (isNativeScreenCaptureAvailable()) {
      try {
        const capture = await startNativeScreenCapture();
        nativeScreenSessionRef.current = capture;
        track = capture.track;
      } catch (failure) {
        const message = String((failure as Error)?.message ?? '');
        if (!/USER_CANCELLED|cancel/i.test(message)) {
          setMediaError(
            languageRef.current === 'ar'
              ? 'تعذّر التقاط الشاشة. اسمح بمشاركة الشاشة ثم حاول مرة أخرى.'
              : 'Could not capture the screen. Allow screen sharing and try again.'
          );
        }
        return;
      }
    } else {
      const media = navigator.mediaDevices;
      if (!media) {
        setMediaError(
          languageRef.current === 'ar'
            ? 'متصفحك لا يدعم مشاركة الوسائط.'
            : 'This browser cannot share media.'
        );
        return;
      }
      if (typeof media.getDisplayMedia === 'function') {
        try {
          const stream = await media.getDisplayMedia({
            video: {
              // 720p at 15 fps keeps slides crisp while avoiding the encoder
              // backlog that makes the shared picture arrive late.
              frameRate: { ideal: 15, max: 15 },
              width: { ideal: 1280, max: 1280 },
              height: { ideal: 720, max: 720 },
            },
            audio: false,
          });
          track = stream.getVideoTracks()[0];
          // Jitsi uses "motion" for screen shares above 5 fps; prioritizing
          // detail here makes the browser queue frames and delays the picture.
          if (track && 'contentHint' in track) track.contentHint = 'motion';
        } catch (failure) {
          const name = (failure as DOMException)?.name || '';
          const capabilityError = ['NotFoundError', 'NotSupportedError', 'TypeError', 'SecurityError'].includes(name);
          if (!capabilityError) return;
        }
      }

      if (!track) {
        source = 'camera';
        try {
          const liveCamera = videoRef.current;
          if (liveCamera && liveCamera.readyState === 'live') {
            track = liveCamera.clone();
            track.enabled = true;
          } else {
            const stream = await media.getUserMedia({
              video: {
                facingMode: { ideal: 'environment' },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            });
            track = stream.getVideoTracks()[0];
          }
        } catch {
          setMediaError(
            languageRef.current === 'ar'
              ? 'تعذّر بدء العرض. اسمح بالكاميرا ثم حاول مرة أخرى.'
              : 'Could not start presenting. Allow camera access and try again.'
          );
          return;
        }
      }
    }

    try {
      await session.startScreenShare(track, source);
    } catch (failure) {
      setMediaError(failure instanceof Error ? failure.message : 'تعذّر بدء العرض.');
      track.stop();
      // LJM may have added the wrapped track before addTrack() failed. Clear
      // both sides or the next tap looks "stopped" while a dead track lingers.
      await nativeScreenSessionRef.current?.stop().catch(() => undefined);
      nativeScreenSessionRef.current = null;
      await session.stopScreenShare().catch(() => undefined);
      screenRef.current = null;
      flagsRef.current.screenSharing = false;
      setScreenSharing(false);
      return;
    }
    screenRef.current = track;
    presentationSourceRef.current = source;
    setPresentationSource(source);
    flagsRef.current.screenSharing = true;
    setScreenSharing(true);
    void updateMyDoc({ screenSharing: source === 'camera' ? 'camera' : true });
    syncParticipants();

    const showNotice = (notice: string) => {
      setPresentationNotice(notice);
      if (presentationNoticeTimerRef.current !== null) {
        window.clearTimeout(presentationNoticeTimerRef.current);
      }
      presentationNoticeTimerRef.current = window.setTimeout(() => {
        setPresentationNotice(null);
        presentationNoticeTimerRef.current = null;
      }, 7000);
    };

    if (source === 'camera') {
      showNotice(
        languageRef.current === 'ar'
          ? 'الجوال لا يدعم التقاط الشاشة، بنعرض الكاميرا بدلًا منها. وجّه الكاميرا للسبورة أو الكتاب.'
          : 'This phone cannot capture its screen, so the camera is shared instead. Point it at the board or book.'
      );
    } else if (!isNativeScreenCaptureAvailable()) {
      showNotice(
        languageRef.current === 'ar'
          ? 'اختار «الشاشة كاملة» من نافذة المشاركة عشان الطلاب يشوفوا كل الشاشة.'
          : 'Choose “Entire screen” in the browser picker so students see the full screen.'
      );
    }

    track.onended = () => stopPresentation();
  }, [syncParticipants, updateMyDoc]);

  // Floating share chip (Android PiP): the native consent sheet has already
  // been accepted, so reuse the ordinary presenter path with a queued track.
  useEffect(() => {
    if (!enabled || !isNativeScreenCaptureAvailable()) return;
    return watchExternalScreenCapture({
      onStarted: async (capture) => {
        if (!flagsRef.current.presenter || screenRef.current || !sessionRef.current) {
          await capture.stop().catch(() => undefined);
          return;
        }
        queueExternalCapture(capture);
        await toggleShareScreen();
      },
      onStopped: () => {
        if (screenRef.current) void toggleShareScreen();
      },
    });
  }, [enabled, toggleShareScreen]);

  const toggleHand = useCallback(() => {
    const next = !flagsRef.current.handRaised;
    flagsRef.current.handRaised = next;
    setHandRaised(next);
    void updateMyDoc({ raisedHand: next });
    syncParticipants();
  }, [syncParticipants, updateMyDoc]);

  const sendMessage = useCallback(
    async (text: string) => {
      const value = text.trim().slice(0, 1000);
      if (!value) return;
      // Firestore rules require the sender to match this UID's presence name.
      // Read it back instead of trusting a local name that may still be stale.
      const presence = uidRef.current
        ? await getDoc(doc(paths.participants, uidRef.current)).catch(() => null)
        : null;
      const storedName = presence?.data()?.name;
      await addDoc(paths.messages, {
        sender:
          typeof storedName === 'string' && storedName
            ? storedName
            : displayNameRef.current,
        senderUid: uidRef.current,
        text: value,
        at: Date.now(),
      });
    },
    [paths.messages, paths.participants]
  );

  const muteAll = useCallback(async () => {
    if (roleRef.current !== 'teacher') return;
    await addDoc(paths.commands, {
      from: uidRef.current,
      to: 'all',
      type: 'mute-all',
      createdAt: Date.now(),
    } satisfies RoomCommand);
    // The sender receives its own `to: all` command, but apply locally too so
    // the moderator's mic never stays open while the snapshot is in flight.
    void setMicEnabledDirect(false);
    setMutedByTeacher(true);
  }, [paths.commands, setMicEnabledDirect]);

  const unmuteAll = useCallback(async () => {
    if (roleRef.current !== 'teacher') return;
    await addDoc(paths.commands, {
      from: uidRef.current,
      to: 'all',
      type: 'unmute-all',
      createdAt: Date.now(),
    } satisfies RoomCommand);
    void setMicEnabledDirect(true);
  }, [paths.commands, setMicEnabledDirect]);

  const cameraOnAll = useCallback(async () => {
    if (roleRef.current !== 'teacher') return;
    await addDoc(paths.commands, {
      from: uidRef.current,
      to: 'all',
      type: 'camera-on-all',
      createdAt: Date.now(),
    } satisfies RoomCommand);
    void setCameraEnabledDirect(true);
  }, [paths.commands, setCameraEnabledDirect]);

  const kickParticipant = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') throw new Error('FORBIDDEN');
      const target = moderationUid(id);
      if (!target) return;
      await addDoc(paths.commands, {
        from: uidRef.current,
        to: target,
        type: 'kick',
        target,
        createdAt: Date.now(),
      } satisfies RoomCommand);
      await deleteDoc(doc(paths.waiting, target)).catch(() => undefined);
    },
    [moderationUid, paths.commands, paths.waiting]
  );

  const grantModerator = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') return;
      const target = moderationUid(id);
      if (!target) return;
      await setDoc(
        doc(paths.participants, target),
        { moderator: true, role: 'teacher', presenter: true, lastSeen: Date.now() },
        { merge: true }
      );
    },
    [moderationUid, paths.participants]
  );

  const grantPresenter = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') return;
      const target = moderationUid(id);
      if (!target) return;
      const docs = await getDocs(paths.participants);
      await Promise.all(
        docs.docs.map((item) =>
          setDoc(
            doc(paths.participants, item.id),
            { presenter: item.id === target, lastSeen: Date.now() },
            { merge: true }
          )
        )
      );
    },
    [moderationUid, paths.participants]
  );

  /**
   * Granting the presentation seat clears it from the teacher's presence doc.
   * Taking it back must write the teacher's doc too — otherwise the share
   * button stays hidden until a reload recreates presence.
   */
  const restoreMyPresenterSeat = useCallback(
    async (revokedId: string) => {
      if (!canModerate || !uidRef.current || revokedId === uidRef.current) return;
      await setDoc(
        doc(paths.participants, uidRef.current),
        { presenter: true, lastSeen: Date.now() },
        { merge: true }
      ).catch(() => undefined);
      flagsRef.current.presenter = true;
      setPresenter(true);
    },
    [canModerate, paths.participants]
  );

  const revokeModerator = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') return;
      const target = moderationUid(id);
      if (!target) return;
      await setDoc(
        doc(paths.participants, target),
        { moderator: false, role: 'student', presenter: false, lastSeen: Date.now() },
        { merge: true }
      );
      await restoreMyPresenterSeat(target);
    },
    [moderationUid, paths.participants, restoreMyPresenterSeat]
  );

  const revokePresenter = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') return;
      const target = moderationUid(id);
      if (!target) return;
      await setDoc(
        doc(paths.participants, target),
        { presenter: false, lastSeen: Date.now() },
        { merge: true }
      );
      await restoreMyPresenterSeat(target);
    },
    [moderationUid, paths.participants, restoreMyPresenterSeat]
  );

  const toggleRecording = useCallback(async () => {
    if (!recordingAllowedRef.current) throw new Error('FORBIDDEN');
    if (recordingBusyRef.current) return;
    const session = sessionRef.current;
    if (!session) return;
    recordingBusyRef.current = true;
    try {
      if (recordingRef.current) await session.stopRecording();
      else await session.startRecording();
    } catch (error) {
      setError(
        error instanceof Error && error.message
          ? error.message
          : 'تعذّر تغيير حالة التسجيل. أعد المحاولة.'
      );
      throw error;
    } finally {
      recordingBusyRef.current = false;
    }
  }, []);

  /** Owner/moderator ends the lesson for every connected participant. */
  const endMeetingForEveryone = useCallback(async () => {
    if (roleRef.current !== 'teacher') throw new Error('FORBIDDEN');
    await addDoc(paths.commands, {
      from: uidRef.current,
      to: 'all',
      type: 'end-meeting',
      createdAt: Date.now(),
    } satisfies RoomCommand);
    leavingRef.current = true;
    suppressLeaveRef.current = true;
    onLeaveRef.current();
  }, [paths.commands]);

  /** Spotlight is a shared view state, written only by the room moderator. */
  const setSpotlight = useCallback(
    async (id: string | null) => {
      if (roleRef.current !== 'teacher') return;
      const uid = id === 'local' ? uidRef.current : id;
      await setDoc(
        paths.spotlight,
        { uid, by: uidRef.current, at: Date.now() },
        { merge: true }
      );
    },
    [paths.spotlight]
  );

  const hangup = useCallback(() => {
    leavingRef.current = true;
    onLeaveRef.current();
  }, []);

  return {
    containerRef: { current: null } as React.RefObject<HTMLDivElement | null>,
    status,
    error,
    micOn,
    cameraOn,
    screenSharing,
    presentationSource,
    presentationNotice,
    handRaised,
    participants,
    messages,
    recording,
    effectiveRole,
    roomName,
    recordingEnabled: recordingAllowed,
    isDemo: false,
    isLiveKit: false,
    isP2P: true,
    isJitsiNative: true,
    presenter,
    mediaError,
    micBusy,
    micError,
    mutedByTeacher,
    peerConnected,
    connectionState,
    spotlightUid,
    setSpotlight,
    endMeetingForEveryone,
    requestMedia: () => void requestMedia(),
    setMicEnabled: (enabled: boolean) => void setMicEnabledDirect(enabled),
    toggleMic,
    toggleCamera,
    toggleShareScreen,
    toggleChat: () => undefined,
    toggleParticipantsPane: () => undefined,
    toggleHand,
    sendMessage,
    muteAll,
    unmuteAll,
    cameraOnAll,
    kickParticipant,
    grantModerator,
    grantPresenter,
    revokeModerator,
    revokePresenter,
    toggleRecording,
    hangup,
    refreshParticipants: syncParticipants,
  };
}
