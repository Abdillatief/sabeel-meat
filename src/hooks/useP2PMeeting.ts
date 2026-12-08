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
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  isNativeScreenCaptureAvailable,
  queueExternalCapture,
  startNativeScreenCapture,
  watchExternalScreenCapture,
  type NativeScreenSession,
} from '../services/nativeScreenCapture';
import { toLiveKitRoomName } from '../services/jitsi/config';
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
import { reloadForSelfHeal } from '../services/selfHeal';
import { isLocalRecordingActive } from '../services/localRecording';
import {
  buildIceServers,
  fetchTurnSettings,
  type TurnSettings,
} from '../services/turnRelay';
import {
  acquireScreenWakeLock,
  installMediaSession,
  refreshScreenWakeLock,
  releaseScreenWakeLock,
  resumeMediaElements,
  watchMediaResume,
} from '../services/mediaResilience';

/**
 * Sabeel Meet — direct browser-to-browser (P2P) media backend.
 *
 * Firebase is used ONLY for signaling/presence/chat/commands. Audio, camera and
 * screen share travel directly between peers, so there is no media server, no
 * minute counter, no third-party UI and no always-on machine. Designed for
 * small classes (2-6 participants).
 */

interface UseP2PMeetingArgs {
  enabled: boolean;
  roomSlug: string;
  identity: MeetingIdentity;
  language: LanguageCode;
  onLeaveRequest: () => void;
  onKicked?: () => void;
  retryToken?: number;
  /** Verified auth UID from the access gate. Never infer role from this alone. */
  userId?: string;
  /** Only the room owner / main account gets staff controls in a room. */
  canModerate?: boolean;
  startMuted?: boolean;
  /** The join gate decides whether the camera starts on. */
  startCameraOff?: boolean;
  /** Include tab/system audio with the screen share when the browser allows it. */
  shareAudio?: boolean;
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
  /** `'camera'` is the mobile fallback when the browser cannot capture a display. */
  screenSharing: boolean | 'camera';
  appHidden?: boolean;
  joinedAt: number;
  lastSeen?: number;
}

interface RoomSignal {
  from: string;
  to: string;
  type: 'offer' | 'answer' | 'ice' | 'reset' | 'restart-request';
  sdp?: string;
  candidate?: RTCIceCandidateInit;
  labels?: Record<string, string>;
  createdAt: number;
}

interface RoomCommand {
  from: string;
  to: string;
  type: 'kick' | 'mute-all' | 'unmute-all' | 'camera-on-all' | 'end-meeting';
  target?: string;
  createdAt: number;
}

interface RemoteTracks {
  audio?: MediaStreamTrack;
  video?: MediaStreamTrack;
  screen?: MediaStreamTrack;
  /** Tab/system sound that came with the shared screen. */
  screenAudio?: MediaStreamTrack;
}

// A filtered school/carrier network can only carry the lesson through a relay.
// The Worker issues one per session (see services/turnRelay), so a relay can be
// added without rebuilding the app. STUN alone is used until then — the old
// shared Open Relay credentials are dead and only delayed every connection.
const RELAY_STALL_MS = 12_000;

// Signals and presence are short-lived. Without these limits, a document from
// a closed tab is replayed on the next join and corrupts a fresh negotiation
// (m-line order mismatch, stale answers, ghost participants).
const SIGNAL_TTL_MS = 45_000;
// A phone that froze its page, throttled its timers or lost its signaling
// listener can sit on "connecting" for the whole lesson while the teacher only
// sees a silent participant. Re-open the room from a clean state on our own:
// a saved name means the page rejoins without anyone tapping anything.
const SELF_HEAL_AFTER_MS = 75_000;
const SELF_HEAL_COOLDOWN_MS = 180_000;
const SELF_HEAL_KEY = 'sabeel_p2p_self_heal_at';
const HEARTBEAT_MS = 10_000;
const PRESENCE_TTL_MS = 45_000;
// A command left in Firestore from an earlier lesson must never kick someone
// who opens the same permanent link hours later.
const COMMAND_TTL_MS = 15_000;

const freshSignal = (signal: RoomSignal) =>
  Date.now() - Number(signal.createdAt || 0) <= SIGNAL_TTL_MS;

const livePresence = (participant: RoomParticipant) =>
  Date.now() - Number(participant.lastSeen || participant.joinedAt || 0) <= PRESENCE_TTL_MS;

const waitFor = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export function useP2PMeeting({
  enabled,
  roomSlug,
  identity,
  language,
  onLeaveRequest,
  onKicked,
  retryToken = 0,
  userId,
  canModerate = false,
  startMuted = false,
  startCameraOff = false,
  shareAudio = true,
  effects,
}: UseP2PMeetingArgs) {
  const roomName = useMemo(() => toLiveKitRoomName(roomSlug), [roomSlug]);
  const paths = useMemo(
    () => ({
      participants: collection(db, 'meetRooms', roomName, 'participants'),
      signals: collection(db, 'meetRooms', roomName, 'signals'),
      messages: collection(db, 'meetRooms', roomName, 'messages'),
      commands: collection(db, 'meetRooms', roomName, 'commands'),
      waiting: collection(db, 'meetRooms', roomName, 'waiting'),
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
  // Phones release the mic/camera while the page is hidden. The tracks often
  // come back "live" but muted, so the student needs a visible way to resume.
  const [mediaInterrupted, setMediaInterrupted] = useState(false);
  const [mutedByTeacher, setMutedByTeacher] = useState(false);
  const [peerConnected, setPeerConnected] = useState(false);
  const peerConnectedRef = useRef(false);
  useEffect(() => {
    peerConnectedRef.current = peerConnected;
  }, [peerConnected]);
  // A peer is in the room but ICE never found a route. Usually a filtered
  // network that needs a relay, so the UI can name the cause instead of
  // spinning forever.
  const [connectionTrouble, setConnectionTrouble] = useState(false);
  const unconnectedSinceRef = useRef(0);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [participants, setParticipants] = useState<JitsiParticipant[]>([]);
  // Teacher choice, shared through meetRooms/{room}/settings/chat: whether
  // students may see the messages that were already sent.
  const [chatHistoryVisible, setChatHistoryVisibleFlag] = useState(true);
  const [chatHiddenAt, setChatHiddenAt] = useState(0);
  const visibleMessages = useMemo(
    () =>
      canModerate || chatHistoryVisible
        ? messages
        : messages.filter((message) => message.at >= chatHiddenAt),
    [messages, canModerate, chatHistoryVisible, chatHiddenAt]
  );
  const [effectiveRole, setEffectiveRole] = useState<Role>('student');

  const uidRef = useRef('');
  const roleRef = useRef<Role>('student');
  const startMutedRef = useRef(startMuted);
  startMutedRef.current = startMuted;
  const displayNameRef = useRef(identity.displayName);
  displayNameRef.current = identity.displayName;
  const namesRef = useRef<Map<string, string>>(new Map());
  const presenceRef = useRef<Map<string, RoomParticipant>>(new Map());
  const leavingRef = useRef(false);
  const onLeaveRef = useRef(onLeaveRequest);
  onLeaveRef.current = onLeaveRequest;
  const onKickedRef = useRef(onKicked);
  onKickedRef.current = onKicked;
  const suppressLeaveRef = useRef(false);
  const flagsRef = useRef({ micOn: false, cameraOn: false, handRaised: false, screenSharing: false, presenter: false });
  const audioRef = useRef<MediaStreamTrack | null>(null);
  const videoRef = useRef<MediaStreamTrack | null>(null);
  const sourceVideoRef = useRef<MediaStreamTrack | null>(null);
  const processedVideoRef = useRef<{ stop: () => void } | null>(null);
  const effectsRef = useRef<MediaEffectSettings | undefined>(effects);
  const screenRef = useRef<MediaStreamTrack | null>(null);
  const screenAudioRef = useRef<MediaStreamTrack | null>(null);
  const shareAudioRef = useRef(shareAudio);
  shareAudioRef.current = shareAudio;
  const startCameraOffRef = useRef(startCameraOff);
  startCameraOffRef.current = startCameraOff;
  const [screenAudioOn, setScreenAudioOn] = useState(false);
  const awayRef = useRef(isAppAway());
  const nativeScreenSessionRef = useRef<NativeScreenSession | null>(null);
  const presentationSourceRef = useRef<'screen' | 'camera' | null>(null);
  const presentationNoticeTimerRef = useRef<number | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const txLabelsRef = useRef<Map<string, Map<RTCRtpTransceiver, string>>>(new Map());
  const remoteLabelsRef = useRef<Map<string, Record<string, string>>>(new Map());
  const remoteTracksRef = useRef<Map<string, RemoteTracks>>(new Map());
  const offeredRef = useRef<Set<string>>(new Set());
  const processedRef = useRef<Set<string>>(new Set());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const restartOffersRef = useRef<Set<string>>(new Set());
  const disconnectTimersRef = useRef<Map<string, number>>(new Map());
  const restartPeerRef = useRef<(peerId: string) => void>(() => undefined);
  const turnRef = useRef<TurnSettings | null>(null);
  const stallTimersRef = useRef<Map<string, number>>(new Map());
  // A failed connection is retried for as long as both people stay in the
  // room. Delays grow so a blocked network never spins in a tight loop.
  const reconnectTimersRef = useRef<Map<string, number>>(new Map());
  const retryAttemptsRef = useRef<Map<string, number>>(new Map());
  const queueReconnectRef = useRef<(peerId: string) => void>(() => undefined);
  const touchPresenceRef = useRef<() => void>(() => undefined);
  const signalQueueRef = useRef<Promise<void>>(Promise.resolve());
  const unsubsRef = useRef<Array<() => void>>([]);
  const requestingMediaRef = useRef(false);
  const mediaRequestedRef = useRef({ audio: false, video: false });
  const deniedMediaRef = useRef({ audio: false, video: false });
  const streamCacheRef = useRef<Map<string, MediaStream>>(new Map());
  const lastRecoveryRef = useRef(0);
  const reconnectRef = useRef<() => void>(() => undefined);
  const commandCleanupRef = useRef<number[]>([]);

  // Android's foreground bubble pings the WebView while the app is in the
  // background; browsers throttle setInterval there, so a native tick keeps
  // our presence fresh and stops peers being dropped as "offline".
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

  // Opt-in only: set localStorage 'sabeel:diag' to '1' before joining to log
  // ICE state, round-trip time and packet loss every 5s in the console.
  useEffect(() => {
    let enabled = false;
    try {
      enabled = localStorage.getItem('sabeel:diag') === '1';
    } catch {
      // Storage can be disabled; diagnostics are optional.
    }
    if (!enabled) return;
    const timer = window.setInterval(() => {
      pcsRef.current.forEach(async (pc, id) => {
        try {
          const stats = await pc.getStats();
          let lost = 0;
          let rtt = 0;
          let pair = '';
          stats.forEach((report) => {
            const item = report as unknown as Record<string, unknown>;
            if (report.type === 'inbound-rtp') lost += Number(item.packetsLost ?? 0);
            if (report.type === 'candidate-pair' && item.state === 'succeeded') {
              pair = 'succeeded';
              rtt = Number(item.currentRoundTripTime ?? 0) * 1000;
            }
          });
          console.info('[sabeel diag]', id, pc.iceConnectionState, {
            pair,
            rttMs: Math.round(rtt),
            lost,
          });
        } catch {
          // A peer can disappear between getStats calls.
        }
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const syncParticipants = useCallback(() => {
    // Keep one MediaStream object per track signature. Presence heartbeats call
    // this every few seconds; rebuilding the streams made every <audio>/<video>
    // detach and call play() again — heard on mobile as sound cutting out.
    const streamFor = (owner: string, tracks: MediaStreamTrack[]) => {
      const signature = tracks.map((track) => track.id).join('|');
      const cacheKey = `${owner}:${signature}`;
      const cached = streamCacheRef.current.get(cacheKey);
      if (cached) return cached;
      Array.from(streamCacheRef.current.keys())
        .filter((key) => key.startsWith(`${owner}:`) && key !== cacheKey)
        .forEach((key) => streamCacheRef.current.delete(key));
      const stream = new MediaStream(tracks);
      streamCacheRef.current.set(cacheKey, stream);
      return stream;
    };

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
        'self',
        [audioRef.current, videoRef.current].filter(Boolean) as MediaStreamTrack[]
      ),
    };
    if (flagsRef.current.screenSharing && screenRef.current) {
      self.screenStream = streamFor('self-screen', [screenRef.current]);
    }
    const others: JitsiParticipant[] = [];
    // Presence (Firestore) drives names/badges; tracks (WebRTC) drive video.
    presenceRef.current.forEach((presence, id) => {
      const tracks = remoteTracksRef.current.get(id) || {};
      const stream = streamFor(
        `peer-${id}`,
        [tracks.audio, tracks.video].filter(Boolean) as MediaStreamTrack[]
      );
      others.push({
        id,
        displayName: String(presence.name || namesRef.current.get(id) || id).slice(0, 100),
        role: presence.role === 'teacher' ? 'teacher' : 'student',
        isLocal: false,
        isModerator: Boolean(presence.moderator),
        presenter: Boolean(presence.presenter),
        raisedHand: Boolean(presence.raisedHand),
        micOn: presence.micOn,
        cameraOn: presence.cameraOn,
        screenSharing: Boolean(presence.screenSharing),
        presentationSource: presence.screenSharing === 'camera' ? 'camera' : 'screen',
        appHidden: Boolean(presence.appHidden),
        mediaStream: stream,
        // The screen m-line exists from the first offer, but it carries a
        // muted placeholder track until someone actually shares. Only show a
        // screen tile when presence confirms an active presentation.
        screenStream:
          presence.screenSharing && tracks.screen
            ? streamFor(`peer-screen-${id}`, [tracks.screen])
            : undefined,
        screenAudioStream:
          presence.screenSharing && tracks.screenAudio
            ? streamFor(`peer-screen-audio-${id}`, [tracks.screenAudio])
            : undefined,
      });
    });
    setParticipants([self, ...others]);
  }, []);

  const attachLocalTracks = useCallback((pc: RTCPeerConnection, peerId: string) => {
    const labels = remoteLabelsRef.current.get(peerId);
    const byLabel = new Map<string, string>();
    if (labels) Object.entries(labels).forEach(([mid, label]) => byLabel.set(label, mid));
    const tracks: Record<string, MediaStreamTrack | null> = {
      audio: audioRef.current,
      video: videoRef.current,
      screen: screenRef.current,
      'screen-audio': screenAudioRef.current,
    };
    const own = txLabelsRef.current.get(peerId);
    pc.getTransceivers().forEach((transceiver) => {
      const label = own?.get(transceiver) || (transceiver.mid ? byLabel.get(transceiver.mid) : undefined);
      if (!label) return;
      // An answerer's transceivers are created recv-only by setRemoteDescription.
      // Without this the answer would not send our audio/video back to the peer.
      if (transceiver.direction !== 'sendrecv') {
        try {
          transceiver.direction = 'sendrecv';
        } catch {
          // Already negotiated / stopped — replaceTrack still applies.
        }
      }
      void transceiver.sender.replaceTrack(tracks[label] ?? null).catch(() => undefined);
    });
  }, []);

  const publishLabels = useCallback((pc: RTCPeerConnection, peerId: string) => {
    // Firestore rejects `undefined` field values. Always return an object.
    const labels: Record<string, string> = {};
    const own = txLabelsRef.current.get(peerId);
    own?.forEach((label, transceiver) => {
      if (transceiver.mid) labels[transceiver.mid] = label;
    });
    return labels;
  }, []);

  const dropPeer = useCallback((peerId: string, notify = false) => {
    const stallTimer = stallTimersRef.current.get(peerId);
    if (stallTimer !== undefined) {
      window.clearTimeout(stallTimer);
      stallTimersRef.current.delete(peerId);
    }
    const pendingTimer = disconnectTimersRef.current.get(peerId);
    if (pendingTimer !== undefined) {
      window.clearTimeout(pendingTimer);
      disconnectTimersRef.current.delete(peerId);
    }
    restartOffersRef.current.delete(peerId);
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      pc.getReceivers().forEach((receiver) => receiver.track?.stop());
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.close();
    }
    pcsRef.current.delete(peerId);
    txLabelsRef.current.delete(peerId);
    remoteLabelsRef.current.delete(peerId);
    remoteTracksRef.current.delete(peerId);
    pendingIceRef.current.delete(peerId);
    offeredRef.current.delete(peerId);
    setPeerConnected(
      Array.from(pcsRef.current.values()).some(
        (item) =>
          item.connectionState === 'connected' ||
          item.iceConnectionState === 'connected' ||
          item.iceConnectionState === 'completed'
      )
    );
    syncParticipants();
    if (notify && uidRef.current && !leavingRef.current) {
      queueReconnectRef.current(peerId);
    }
  }, [syncParticipants]);

  const queueReconnect = useCallback(
    (peerId: string) => {
      if (leavingRef.current || !uidRef.current) return;
      if (reconnectTimersRef.current.has(peerId)) return;
      const attempts = (retryAttemptsRef.current.get(peerId) || 0) + 1;
      retryAttemptsRef.current.set(peerId, attempts);
      // 0.8s, 1.6s, 3.2s … capped at 20s. There is no attempt limit: a student
      // whose network recovers mid-lesson is picked up again automatically.
      const delay = Math.min(20_000, 800 * 2 ** Math.min(attempts - 1, 5));
      const timer = window.setTimeout(() => {
        reconnectTimersRef.current.delete(peerId);
        if (leavingRef.current || !presenceRef.current.has(peerId)) {
          retryAttemptsRef.current.delete(peerId);
          return;
        }
        // Drop the stale peer on both sides; the lower UID re-offers. A
        // half-open peer would otherwise keep an old offer alive forever.
        dropPeer(peerId, false);
        void addDoc(paths.signals, {
          from: uidRef.current,
          to: peerId,
          type: 'reset',
          createdAt: Date.now(),
        } satisfies RoomSignal).catch(() => undefined);
        queueMicrotask(() => reconnectRef.current());
      }, delay);
      reconnectTimersRef.current.set(peerId, timer);
    },
    [dropPeer, paths.signals]
  );
  queueReconnectRef.current = queueReconnect;

  const clearReconnectTimer = useCallback((peerId: string) => {
    const timer = reconnectTimersRef.current.get(peerId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      reconnectTimersRef.current.delete(peerId);
    }
    retryAttemptsRef.current.delete(peerId);
  }, []);

  const ensurePeer = useCallback(
    (peerId: string, initiate: boolean): RTCPeerConnection => {
      const existing = pcsRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: buildIceServers(turnRef.current) });
      const own = new Map<RTCRtpTransceiver, string>();
      if (initiate) {
        own.set(pc.addTransceiver('audio', { direction: 'sendrecv' }), 'audio');
        own.set(pc.addTransceiver('video', { direction: 'sendrecv' }), 'video');
        own.set(pc.addTransceiver('video', { direction: 'sendrecv' }), 'screen');
        // A dedicated audio m-line carries tab/system sound from a screen
        // share without mixing it into the microphone track.
        own.set(pc.addTransceiver('audio', { direction: 'sendrecv' }), 'screen-audio');
        txLabelsRef.current.set(peerId, own);
        // Attach the current tracks before createOffer(). A peer that joins
        // while someone is already presenting would otherwise negotiate an
        // empty screen m-line, and replaceTrack alone would not make it send.
        attachLocalTracks(pc, peerId);
      }

      pc.ontrack = (event) => {
        const labels = remoteLabelsRef.current.get(peerId) || {};
        const label = event.transceiver.mid ? labels[event.transceiver.mid] : undefined;
        const entry = remoteTracksRef.current.get(peerId) || {};
        if (label === 'screen-audio') entry.screenAudio = event.track;
        else if (label === 'audio' || (!label && event.track.kind === 'audio')) entry.audio = event.track;
        else if (label === 'screen') entry.screen = event.track;
        else entry.video = event.track;
        remoteTracksRef.current.set(peerId, entry);
        syncParticipants();
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !uidRef.current) return;
        const signal: RoomSignal = {
          from: uidRef.current,
          to: peerId,
          type: 'ice',
          candidate: event.candidate.toJSON(),
          createdAt: Date.now(),
        };
        void addDoc(paths.signals, signal).catch(() => undefined);
      };

      const clearDisconnectTimer = () => {
        const timer = disconnectTimersRef.current.get(peerId);
        if (timer !== undefined) {
          window.clearTimeout(timer);
          disconnectTimersRef.current.delete(peerId);
        }
      };
      const isConnected = (item: RTCPeerConnection) =>
        item.connectionState === 'connected' ||
        item.iceConnectionState === 'connected' ||
        item.iceConnectionState === 'completed';
      const watchDisconnect = () => {
        const current = pcsRef.current.get(peerId);
        if (!current || isConnected(current)) {
          clearDisconnectTimer();
          return;
        }
        const isDisconnected =
          current.connectionState === 'disconnected' ||
          current.iceConnectionState === 'disconnected';
        if (!isDisconnected || disconnectTimersRef.current.has(peerId)) return;
        // Mobile networks often drop an ICE route for a few seconds. Restart
        // ICE before tearing the peer down; a full rebuild costs another offer,
        // answer and several seconds of silence.
        const timer = window.setTimeout(() => {
          disconnectTimersRef.current.delete(peerId);
          const latest = pcsRef.current.get(peerId);
          if (latest && !isConnected(latest)) restartPeerRef.current(peerId);
        }, 4000);
        disconnectTimersRef.current.set(peerId, timer);
      };
      const clearStallTimer = () => {
        const timer = stallTimersRef.current.get(peerId);
        if (timer !== undefined) {
          window.clearTimeout(timer);
          stallTimersRef.current.delete(peerId);
        }
      };
      const updateConnected = () => {
        if (isConnected(pc)) {
          clearDisconnectTimer();
          clearStallTimer();
          clearReconnectTimer(peerId);
          setConnectionTrouble(false);
        }
        setPeerConnected(Array.from(pcsRef.current.values()).some(isConnected));
      };
      pc.onconnectionstatechange = () => {
        updateConnected();
        if (pc.connectionState === 'failed') dropPeer(peerId, true);
        else watchDisconnect();
      };
      pc.oniceconnectionstatechange = () => {
        updateConnected();
        if (pc.iceConnectionState === 'failed') dropPeer(peerId, true);
        else watchDisconnect();
      };

      pcsRef.current.set(peerId, pc);

      // Direct connections finish in under a couple of seconds. One that is
      // still gathering after 12s is stuck on a blocked path: restart ICE once
      // (a cheap re-route) and only then rebuild the peer. Without this a
      // filtered network sat on "connecting" forever.
      const stallCheck = (stage: number) => {
        stallTimersRef.current.delete(peerId);
        const latest = pcsRef.current.get(peerId);
        if (!latest) return;
        if (isConnected(latest)) {
          setConnectionTrouble(false);
          return;
        }
        setConnectionTrouble(true);
        if (stage === 0) {
          // The first relay lookup is capped at 2.5s and a school link often
          // needs longer, which is exactly how a filtered network ends up with
          // STUN only. Fetch it again before the retry, then rebuild.
          void fetchTurnSettings({ force: true, timeoutMs: 6000 })
            .then((saved) => {
              if (saved) {
                turnRef.current = saved;
                setTurnConfigured(true);
              }
            })
            .catch(() => undefined)
            .finally(() => {
              const current = pcsRef.current.get(peerId);
              if (current && current.signalingState !== 'stable' && !isConnected(current)) {
                dropPeer(peerId, false);
              }
              restartPeerRef.current(peerId);
            });
          stallTimersRef.current.set(
            peerId,
            window.setTimeout(() => stallCheck(1), RELAY_STALL_MS)
          );
          return;
        }
        dropPeer(peerId, true);
      };
      stallTimersRef.current.set(
        peerId,
        window.setTimeout(() => stallCheck(0), RELAY_STALL_MS)
      );

      return pc;
    },
    [attachLocalTracks, dropPeer, paths.signals, syncParticipants, clearReconnectTimer]
  );

  const drainIce = useCallback((pc: RTCPeerConnection, peerId: string) => {
    const queued = pendingIceRef.current.get(peerId) || [];
    queued.forEach((candidate) => void pc.addIceCandidate(candidate).catch(() => undefined));
    pendingIceRef.current.delete(peerId);
  }, []);

  const handleSignal = useCallback(
    async (signal: RoomSignal) => {
      if (!uidRef.current || signal.to !== uidRef.current) return;
      if (!freshSignal(signal)) return;

      // A failed peer asks the other side to drop too, then the deterministic
      // offer owner rebuilds the connection. Without this the answerer can be
      // stuck forever after a single ICE failure.
      if (signal.type === 'reset') {
        dropPeer(signal.from, false);
        // The peer that sent the reset dropped its side too. Only the lower
        // UID sends offers, so this either re-offers at once or stays ready
        // for that offer instead of waiting for a signal that never comes.
        queueMicrotask(() => reconnectRef.current());
        return;
      }

      // The answerer asks the deterministic offer owner to restart ICE after a
      // transient network switch instead of dropping and renegotiating.
      if (signal.type === 'restart-request') {
        if (uidRef.current && uidRef.current < signal.from) {
          restartPeerRef.current(signal.from);
        }
        return;
      }

      if (signal.type === 'ice') {
        const pc = pcsRef.current.get(signal.from);
        if (pc?.remoteDescription) {
          if (signal.candidate) await pc.addIceCandidate(signal.candidate);
        } else if (signal.candidate) {
          const list = pendingIceRef.current.get(signal.from) || [];
          list.push(signal.candidate);
          pendingIceRef.current.set(signal.from, list);
        }
        return;
      }

      if (signal.type === 'offer' && signal.sdp) {
        // A peer left half-negotiated (an answer that never reached
        // Firestore, or a failed track attach) used to ignore every following
        // offer forever, so the class sat on "connecting" while the teacher
        // re-offered into the void. Rebuild it and answer this offer.
        const wedged = pcsRef.current.get(signal.from);
        if (wedged && wedged.signalingState !== 'stable') dropPeer(signal.from, false);
        const pc = ensurePeer(signal.from, false);
        if (pc.signalingState !== 'stable') return;
        try {
          const incomingLabels = signal.labels || {};
          remoteLabelsRef.current.set(signal.from, incomingLabels);
          await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
          // The answerer's transceivers are created by setRemoteDescription. Map
          // them back to the offer's labels so it can send its own audio/video
          // on the matching m-lines AND tell the offerer which m-line is screen.
          const own = new Map<RTCRtpTransceiver, string>();
          pc.getTransceivers().forEach((transceiver) => {
            const label = transceiver.mid ? incomingLabels[transceiver.mid] : undefined;
            if (label) own.set(transceiver, label);
          });
          txLabelsRef.current.set(signal.from, own);
          attachLocalTracks(pc, signal.from);
          drainIce(pc, signal.from);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await addDoc(paths.signals, {
            from: uidRef.current,
            to: signal.from,
            type: 'answer',
            sdp: answer.sdp,
            labels: publishLabels(pc, signal.from),
            createdAt: Date.now(),
          } satisfies RoomSignal);
        } catch (error) {
          // Never stay wedged: drop the peer and ask for a clean exchange.
          console.error('P2P answer failed', error);
          dropPeer(signal.from, true);
        }
        return;
      }

      if (signal.type === 'answer' && signal.sdp) {
        const pc = pcsRef.current.get(signal.from);
        // currentLocalDescription is only set AFTER the answer is applied;
        // while waiting for it the offer lives in pendingLocalDescription.
        // Use the signaling state so a real answer is never discarded.
        if (!pc || pc.signalingState !== 'have-local-offer') return;
        remoteLabelsRef.current.set(signal.from, signal.labels || {});
        await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
        attachLocalTracks(pc, signal.from);
        drainIce(pc, signal.from);
      }
    },
    [attachLocalTracks, drainIce, dropPeer, ensurePeer, paths.signals, publishLabels]
  );

  const queueSignal = useCallback(
    (signal: RoomSignal) => {
      signalQueueRef.current = signalQueueRef.current.then(async () => {
        try {
          await handleSignal(signal);
        } catch (err) {
          console.error('P2P signal failed', err);
        }
      });
    },
    [handleSignal]
  );

  // Only the lower UID sends offers. This is shared by presence snapshots and
  // by the rebuild path after an ICE failure so both sides recover together.
  const attemptOffers = useCallback(() => {
    presenceRef.current.forEach((remote) => {
      const id = remote.uid;
      if (!id || uidRef.current >= id) return;
      // A peer waiting out its backoff owns the next move; offering now would
      // create a connection the scheduled retry drops a moment later.
      if (reconnectTimersRef.current.has(id)) return;
      const pc = ensurePeer(id, true);
      if (offeredRef.current.has(id)) return;
      // After a completed negotiation the offerer's localDescription is still
      // an offer; only a pending ICE restart is allowed to send a new one.
      if (!restartOffersRef.current.has(id) && pc.localDescription?.type === 'offer') return;
      if (pc.signalingState !== 'stable') return;
      offeredRef.current.add(id);
      void (async () => {
        try {
          const needsRestart = restartOffersRef.current.has(id);
          const offer = await pc.createOffer(needsRestart ? { iceRestart: true } : undefined);
          restartOffersRef.current.delete(id);
          await pc.setLocalDescription(offer);
          await addDoc(paths.signals, {
            from: uidRef.current,
            to: id,
            type: 'offer',
            sdp: offer.sdp,
            labels: publishLabels(pc, id),
            createdAt: Date.now(),
          } satisfies RoomSignal);
        } catch {
          // An offer that never reached the peer would otherwise leave a
          // localDescription that blocks every later attempt.
          offeredRef.current.delete(id);
          dropPeer(id, true);
        }
      })();
    });
  }, [dropPeer, ensurePeer, paths.signals, publishLabels]);
  reconnectRef.current = attemptOffers;

  // ICE restart is driven only by the lower UID, so both sides apply exactly
  // one re-offer. The answerer sends a small signal asking for it instead of
  // tearing down the peer and renegotiating from zero.
  const restartPeer = useCallback(
    (peerId: string) => {
      if (!uidRef.current) return;
      let pc = pcsRef.current.get(peerId);
      if (pc && pc.signalingState !== 'stable') {
        const connected =
          pc.connectionState === 'connected' || pc.iceConnectionState === 'connected';
        if (!connected) {
          // A wedged peer can never restart ICE; start from zero instead.
          dropPeer(peerId, false);
          pc = pcsRef.current.get(peerId);
        }
      }
      if (!pc) {
        if (uidRef.current < peerId) {
          offeredRef.current.delete(peerId);
          attemptOffers();
        } else {
          void addDoc(paths.signals, {
            from: uidRef.current,
            to: peerId,
            type: 'restart-request',
            createdAt: Date.now(),
          } satisfies RoomSignal).catch(() => undefined);
        }
        return;
      }
      if (pc.signalingState !== 'stable') return;
      if (uidRef.current < peerId) {
        offeredRef.current.delete(peerId);
        restartOffersRef.current.add(peerId);
        attemptOffers();
      } else {
        void addDoc(paths.signals, {
          from: uidRef.current,
          to: peerId,
          type: 'restart-request',
          createdAt: Date.now(),
        } satisfies RoomSignal).catch(() => undefined);
      }
    },
    [attemptOffers, dropPeer, paths.signals]
  );
  restartPeerRef.current = restartPeer;

  const updateMyDoc = useCallback(
    async (patch: Partial<RoomParticipant>) => {
      if (!uidRef.current) return;
      await setDoc(
        doc(paths.participants, uidRef.current),
        patch,
        { merge: true }
      );
    },
    [paths.participants]
  );

  useEffect(() => {
    if (!enabled) return;
    const updateAway = () => {
      const hidden = isAppAway();
      if (awayRef.current === hidden) return;
      awayRef.current = hidden;
      void updateMyDoc({ appHidden: hidden }).catch(() => undefined);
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
  }, [enabled, syncParticipants, updateMyDoc]);

  /** Publish the canvas/noise-processed copies instead of the raw devices. */
  const applyP2PEffects = useCallback(async () => {
    const settings = effectsRef.current;
    // Acoustic echo cancellation is a safety default, not an optional effect.
    // Without it a student hears their own voice coming back from the other
    // phone's speaker. It also has to be re-applied after a device is re-opened.
    applyNoiseCancel(audioRef.current, settings?.noiseCancel !== false);
    if (!settings) return;
    const needsVideo = settings.blurBackground || settings.brightness > 1;
    const source = sourceVideoRef.current ?? videoRef.current;
    if (!needsVideo || !source) {
      processedVideoRef.current?.stop();
      processedVideoRef.current = null;
      if (source && videoRef.current !== source) {
        videoRef.current = source;
        pcsRef.current.forEach((pc, peerId) => attachLocalTracks(pc, peerId));
        syncParticipants();
      }
      return;
    }
    processedVideoRef.current?.stop();
    processedVideoRef.current = null;
    const processed = await processVideoTrack(source, settings);
    processedVideoRef.current = processed;
    videoRef.current = processed.track;
    pcsRef.current.forEach((pc, peerId) => attachLocalTracks(pc, peerId));
    syncParticipants();
  }, [attachLocalTracks, syncParticipants]);

  useEffect(() => {
    effectsRef.current = effects;
    void applyP2PEffects();
  }, [effects, applyP2PEffects]);

  /** Ask only for missing devices; never replace a live track or un-mute a user. */
  const requestMedia = useCallback(async () => {
    // A hidden page keeps its tracks "live" but muted; only ask for devices
    // again once we are visible, otherwise mobile browsers reject the request.
    const stale = (track: MediaStreamTrack | null) =>
      !track ||
      track.readyState !== 'live' ||
      (track.muted && document.visibilityState === 'visible');
    const needAudio = stale(audioRef.current);
    const needVideo = stale(videoRef.current);
    if ((!needAudio && !needVideo) || requestingMediaRef.current) return;
    requestingMediaRef.current = true;

    // Phones refuse two simultaneous device requests: parallel audio+video
    // fails with NotReadableError on Android and AbortError on iOS. Ask one at
    // a time and retry briefly — the camera may still be held by the preview
    // that was stopped when the gate closed.
    const acquire = async (kind: 'audio' | 'video') => {
      const constraints: MediaStreamConstraints =
        kind === 'audio'
          ? {
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                channelCount: { ideal: 1 },
              },
              video: false,
            }
          : {
              audio: false,
              video: {
                facingMode: 'user',
                width: { ideal: 720 },
                height: { ideal: 480 },
                frameRate: { ideal: 24, max: 30 },
              },
            };
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          const track = stream.getTracks().find((item) => item.kind === kind) || null;
          if (!track) stream.getTracks().forEach((item) => item.stop());
          deniedMediaRef.current[kind] = false;
          return track;
        } catch (error) {
          const name = (error as DOMException)?.name || '';
          if (
            name === 'NotAllowedError' ||
            name === 'PermissionDeniedError' ||
            name === 'SecurityError'
          ) {
            deniedMediaRef.current[kind] = true;
            return null;
          }
          if (attempt === 2) return null;
          await waitFor(250 * (attempt + 1));
        }
      }
      return null;
    };

    try {
      // Sequential on purpose — Promise.all here is what breaks on mobile.
      const audio = needAudio ? await acquire('audio') : null;
      const video = needVideo ? await acquire('video') : null;
      const patch: Partial<RoomParticipant> = {};

      if (needAudio) {
        audioRef.current?.stop();
        audioRef.current = audio;
        if (audio) {
          audio.enabled = mediaRequestedRef.current.audio
            ? flagsRef.current.micOn
            : !startMutedRef.current;
          mediaRequestedRef.current.audio = true;
          applyNoiseCancel(audio, effectsRef.current?.noiseCancel !== false);
        }
        flagsRef.current.micOn = audio?.enabled ?? false;
        setMicOn(flagsRef.current.micOn);
        patch.micOn = flagsRef.current.micOn;
      }

      if (needVideo) {
        processedVideoRef.current?.stop();
        processedVideoRef.current = null;
        if (sourceVideoRef.current && sourceVideoRef.current !== video) sourceVideoRef.current.stop();
        sourceVideoRef.current = video;
        videoRef.current = video;
        if (video) {
          video.enabled = mediaRequestedRef.current.video
            ? flagsRef.current.cameraOn
            : !startCameraOffRef.current;
          mediaRequestedRef.current.video = true;
        }
        flagsRef.current.cameraOn = Boolean(video?.enabled);
        setCameraOn(flagsRef.current.cameraOn);
        patch.cameraOn = flagsRef.current.cameraOn;
      }

      const haveAudio = Boolean(audioRef.current);
      const haveVideo = Boolean(videoRef.current);
      if (
        audioRef.current &&
        audioRef.current.readyState === 'live' &&
        !audioRef.current.muted
      ) {
        setMediaInterrupted(false);
      }
      if (videoRef.current && videoRef.current.readyState === 'live' && !videoRef.current.muted) {
        setMediaInterrupted(false);
      }
      const denied = deniedMediaRef.current;
      setMediaError(
        denied.audio || denied.video
          ? language === 'ar'
            ? 'الصلاحية مرفوضة. افتح إعدادات الموقع في المتصفح واسمح بالمايك والكاميرا، ثم اضغط إعادة المحاولة.'
            : 'Permission denied. Allow the mic and camera in your browser site settings, then retry.'
          : !haveAudio && !haveVideo
            ? 'تعذّر الوصول للميكروفون والكاميرا. اسمح بالصلاحيات ثم أعد المحاولة.'
            : !haveVideo
              ? 'الكاميرا غير متاحة — الميكروفون يعمل فقط.'
              : !haveAudio
                ? 'الميكروفون غير متاح — الكاميرا تعمل فقط.'
                : null
      );
      if (Object.keys(patch).length) void updateMyDoc(patch);
      await applyP2PEffects();
      pcsRef.current.forEach((pc, peerId) => attachLocalTracks(pc, peerId));
      syncParticipants();
    } finally {
      requestingMediaRef.current = false;
    }
  }, [applyP2PEffects, attachLocalTracks, language, syncParticipants, updateMyDoc]);

  // Returning from another app is the hardest mobile case: browsers release
  // devices and suspend audio while hidden. Replay the elements, re-open any
  // track that ended, re-attach it to the mesh and restart a stale ICE route.
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const stopWatching = watchMediaResume(() => {
      if (disposed || !uidRef.current || leavingRef.current) return;
      void refreshScreenWakeLock();
      const stalled = (track: MediaStreamTrack | null) =>
        !track || track.readyState !== 'live' || track.muted;
      const needsMedia = stalled(audioRef.current) || stalled(videoRef.current);
      if (needsMedia) {
        void requestMedia();
        // Give the browser a moment to reopen the devices before asking the
        // student to act; some phones need a real tap here.
        window.setTimeout(() => {
          if (disposed) return;
          setMediaInterrupted(stalled(audioRef.current) || stalled(videoRef.current));
        }, 2500);
      } else {
        setMediaInterrupted(false);
      }
      const now = Date.now();
      if (now - lastRecoveryRef.current > 5000 && pcsRef.current.size) {
        lastRecoveryRef.current = now;
        pcsRef.current.forEach((_, peerId) => restartPeer(peerId));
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
  }, [enabled, requestMedia, restartPeer]);

  // Students often allow the microphone a second after the room opens, or a
  // phone releases the device when the tab is backgrounded. Without a retry
  // they stay silent until they reload the page.
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (!uidRef.current || leavingRef.current) return;
      if (deniedMediaRef.current.audio && deniedMediaRef.current.video) return;
      const needsAudio = !audioRef.current || audioRef.current.readyState !== 'live';
      const needsVideo = !videoRef.current || videoRef.current.readyState !== 'live';
      if (needsAudio || needsVideo) void requestMedia();
    }, 6000);
    return () => window.clearInterval(timer);
  }, [enabled, requestMedia]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let joined = false;
    const sessionStartedAt = Date.now();
    const unsubs = unsubsRef.current;
    // Never leave the room stuck on "connecting" if Firebase is misconfigured.
    const joinTimer = window.setTimeout(() => {
      if (!cancelled && !joined) {
        setError('تعذّر الاتصال بـ Firebase — فعّل Authentication و Firestore وانشر القواعد.');
        setStatus('error');
      }
    }, 12000);
    let heartbeat = 0;

    const start = async () => {
      try {
        setStatus('connecting');
        setError(null);
        setMutedByTeacher(false);
        suppressLeaveRef.current = false;
        const user = auth.currentUser || (await signInAnonymously(auth).then((r) => r.user));
        if (cancelled) return;
        if (!user) throw new Error('تعذّر إنشاء هوية المستخدم');
        if (userId && user.uid !== userId) {
          setError('تغيّرت هوية الدخول. أعد فتح رابط الفصل.');
          setStatus('error');
          return;
        }

        uidRef.current = user.uid;
        // Room authority comes from the link owner (or the main account), not
        // from a global staff role: another teacher still waits at the gate.
        const role: Role = canModerate ? 'teacher' : 'student';
        roleRef.current = role;
        if (cancelled) return;
        setEffectiveRole(role);

        // Remove leftovers from closed tabs before listening for signals or
        // presence; otherwise stale offers/answers replay and break WebRTC.
        // The relay is read together with the cleanup so a slow Firestore adds
        // no extra wait, and any peer created below already has it.
        const [oldSignals, oldPresence, savedTurn] = await Promise.all([
          getDocs(query(paths.signals, where('to', '==', user.uid))).catch(() => null),
          getDocs(paths.participants).catch(() => null),
          fetchTurnSettings(),
        ]);
        turnRef.current = savedTurn;
        setTurnConfigured(Boolean(savedTurn));
        oldSignals?.docs.forEach((item) => {
          if (!freshSignal(item.data() as RoomSignal)) void deleteDoc(item.ref).catch(() => undefined);
        });
        oldPresence?.docs.forEach((item) => {
          const data = item.data() as RoomParticipant;
          if (item.id !== user.uid && !livePresence(data)) {
            void deleteDoc(item.ref).catch(() => undefined);
          }
        });

        // A presence doc left by a previous lesson must not turn this fresh
        // join into an update: students may only patch a few live flags, not
        // rewrite role/name/joinedAt. A *live* doc from another tab of the same
        // identity is reused, so opening a second tab cannot eject the first.
        const selfDoc = oldPresence?.docs.find((item) => item.id === user.uid);
        const selfData = selfDoc?.data() as RoomParticipant | undefined;
        const selfLive = Boolean(
          selfDoc &&
            selfData &&
            livePresence(selfData) &&
            Date.now() - Number(selfData.lastSeen || 0) < PRESENCE_TTL_MS
        );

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
          // The owner may refresh the shared presence in place.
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
          // Students may only touch their own live flags; keep the existing
          // granted role/presenter state until the presence snapshot arrives.
          await updateMyDoc({ lastSeen: Date.now() }).catch(() => undefined);
        }
        if (cancelled) return;
        const livePresenter = selfLive && !canModerate ? Boolean(selfData?.presenter) : role === 'teacher';
        setPresenter(livePresenter);
        flagsRef.current.presenter = livePresenter;
        syncParticipants();
        joined = true;
        setStatus('joined');

        // Durable lesson history for the attendance page. The rules let a
        // student write only their own row, and only once per lesson.
        void (async () => {
          const attendanceRef = doc(db, 'meetRooms', roomName, 'attendance', user.uid);
          const existing = await getDoc(attendanceRef).catch(() => null);
          if (existing?.exists()) {
            await setDoc(
              attendanceRef,
              { lastSeen: Date.now() },
              { merge: true }
            ).catch(() => undefined);
            return;
          }
          await setDoc(attendanceRef, {
            uid: user.uid,
            name: displayNameRef.current || 'Sabeel Student',
            role,
            roomSlug,
            joinedAt: Date.now(),
            lastSeen: Date.now(),
          }).catch(() => undefined);
        })();

        let attendanceBeats = 0;
        const touchPresence = () => {
          if (uidRef.current && !leavingRef.current) {
            void updateMyDoc({ lastSeen: Date.now() }).catch(() => undefined);
            // The attendance report treats a stale lastSeen as "disconnected",
            // so refresh it every 30s without tripling lesson writes.
            if (attendanceBeats++ % 3 === 0) {
              void setDoc(
                doc(db, 'meetRooms', roomName, 'attendance', uidRef.current),
                { lastSeen: Date.now() },
                { merge: true }
              ).catch(() => undefined);
            }
          }
        };
        touchPresenceRef.current = touchPresence;
        heartbeat = window.setInterval(touchPresence, HEARTBEAT_MS);

        // Permission prompts must never block joining. Tracks are enabled as
        // soon as the browser grants them; peers pick them up via replaceTrack.
        void requestMedia();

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
            docs.forEach((item) => namesRef.current.set(item.uid, item.name));
            syncParticipants();

            const mine = snapshot.docs.find((item) => item.id === uidRef.current);
            if (!mine && !leavingRef.current && !suppressLeaveRef.current) {
              onLeaveRef.current();
              return;
            }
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
                // The room owner revoked our moderator grant. Drop the elevated
                // controls at once so the UI matches the authoritative flag.
                roleRef.current = 'student';
                setEffectiveRole('student');
              }
            }

            // Peers that left or expired must be torn down, otherwise their
            // receiver tracks and "connected" badge stay alive forever.
            const liveIds = new Set(docs.map((item) => item.uid));
            Array.from(pcsRef.current.keys()).forEach((id) => {
              if (!liveIds.has(id)) dropPeer(id, false);
            });
            attemptOffers();
          })
        );

        unsubs.push(
          // No orderBy here: Firestore would require a composite index.
          // Sorting client-side keeps setup to "paste rules → publish".
          onSnapshot(query(paths.signals, where('to', '==', user.uid)), (snapshot) => {
            const incoming = snapshot.docs
              .map((item) => ({ id: item.id, signal: item.data() as RoomSignal }))
              .filter((item) => !processedRef.current.has(item.id))
              .sort((a, b) => (a.signal.createdAt || 0) - (b.signal.createdAt || 0));
            incoming.forEach(({ id, signal }) => {
              processedRef.current.add(id);
              queueSignal(signal);
              void deleteDoc(doc(paths.signals, id)).catch(() => undefined);
            });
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
          onSnapshot(doc(db, 'meetRooms', roomName, 'settings', 'chat'), (snapshot) => {
            const data = snapshot.data() as
              | { historyVisibleForStudents?: boolean; hiddenAt?: number }
              | undefined;
            setChatHistoryVisibleFlag(data?.historyVisibleForStudents !== false);
            setChatHiddenAt(Number(data?.hiddenAt || 0));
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
                // Old class-wide commands are safe to remove; they belong to a
                // previous session and must not affect a later lesson.
                void deleteDoc(doc(paths.commands, id)).catch(() => undefined);
                return;
              }
              // Rules allow recipients to clean up only after a short delay so
              // a targeted student cannot erase a class-wide command instantly.
              const timer = window.setTimeout(() => {
                void deleteDoc(doc(paths.commands, id)).catch(() => undefined);
              }, 3500);
              commandCleanupRef.current.push(timer);
              if (command.type === 'kick' || command.type === 'end-meeting') {
                // Mark this as a real departure so the cleanup below removes
                // our presence; the waiting approval is deleted by the owner.
                leavingRef.current = true;
                suppressLeaveRef.current = true;
                onKickedRef.current?.();
              } else if (command.type === 'mute-all') {
                if (audioRef.current) audioRef.current.enabled = false;
                flagsRef.current.micOn = false;
                setMicOn(false);
                setMutedByTeacher(true);
                void updateMyDoc({ micOn: false });
              } else if (command.type === 'unmute-all') {
                if (audioRef.current && audioRef.current.readyState === 'live') {
                  audioRef.current.enabled = true;
                  flagsRef.current.micOn = true;
                  setMicOn(true);
                  setMutedByTeacher(false);
                  void updateMyDoc({ micOn: true });
                } else {
                  void requestMedia();
                }
              } else if (command.type === 'camera-on-all') {
                if (videoRef.current && videoRef.current.readyState === 'live') {
                  videoRef.current.enabled = true;
                  flagsRef.current.cameraOn = true;
                  setCameraOn(true);
                  void updateMyDoc({ cameraOn: true });
                } else {
                  void requestMedia();
                }
              }
              syncParticipants();
            });
          })
        );
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'تعذّر فتح الغرفة');
        setStatus('error');
      }
    };

    void start();

    return () => {
      cancelled = true;
      window.clearTimeout(joinTimer);
      window.clearInterval(heartbeat);
      commandCleanupRef.current.forEach((timer) => window.clearTimeout(timer));
      commandCleanupRef.current = [];
      stallTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      stallTimersRef.current.clear();
      reconnectTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      reconnectTimersRef.current.clear();
      retryAttemptsRef.current.clear();
      setConnectionTrouble(false);
      unsubs.forEach((unsubscribe) => unsubscribe());
      unsubsRef.current = [];
      pcsRef.current.forEach((pc) => {
        pc.ontrack = null;
        pc.onicecandidate = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.close();
      });
      pcsRef.current.clear();
      txLabelsRef.current.clear();
      remoteLabelsRef.current.clear();
      remoteTracksRef.current.clear();
      pendingIceRef.current.clear();
      offeredRef.current.clear();
      processedRef.current.clear();
      streamCacheRef.current.clear();
      deniedMediaRef.current = { audio: false, video: false };
      audioRef.current?.stop();
      processedVideoRef.current?.stop();
      sourceVideoRef.current?.stop();
      videoRef.current?.stop();
      void nativeScreenSessionRef.current?.stop().catch(() => undefined);
      nativeScreenSessionRef.current = null;
      screenRef.current?.stop();
      screenAudioRef.current?.stop();
      screenAudioRef.current = null;
      setScreenAudioOn(false);
      audioRef.current = null;
      videoRef.current = null;
      sourceVideoRef.current = null;
      processedVideoRef.current = null;
      screenRef.current = null;
      presentationSourceRef.current = null;
      setPresentationSource(null);
      if (presentationNoticeTimerRef.current !== null) {
        window.clearTimeout(presentationNoticeTimerRef.current);
        presentationNoticeTimerRef.current = null;
      }
      // Remove presence only on a real leave. An effect restart (identity or
      // settings arriving) must not delete the fresh doc created by the next
      // run — that race made a student leave immediately after joining.
      // Closed tabs simply expire through the presence TTL.
      if (uidRef.current && leavingRef.current) {
        const left = Date.now();
        void deleteDoc(doc(paths.participants, uidRef.current)).catch(() => undefined);
        void setDoc(
          doc(db, 'meetRooms', roomName, 'attendance', uidRef.current),
          { leftAt: left, lastSeen: left },
          { merge: true }
        ).catch(() => undefined);
      }
    };
  }, [enabled, paths, attemptOffers, dropPeer, queueSignal, syncParticipants, updateMyDoc, requestMedia, retryToken, userId, canModerate]);

  /** Idempotent mic control used by PTT and admin commands. */
  const setMicEnabledDirect = useCallback(
    (enabled: boolean) => {
      const track = audioRef.current;
      if (!track || track.readyState !== 'live') {
        void requestMedia();
        return;
      }
      if (track.enabled === enabled) return;
      track.enabled = enabled;
      flagsRef.current.micOn = enabled;
      setMicOn(enabled);
      if (enabled) setMutedByTeacher(false);
      void updateMyDoc({ micOn: enabled });
      syncParticipants();
    },
    [requestMedia, syncParticipants, updateMyDoc]
  );

  const setCameraEnabledDirect = useCallback(
    (enabled: boolean) => {
      const track = videoRef.current;
      if (!track || track.readyState !== 'live') {
        void requestMedia();
        return;
      }
      if (track.enabled === enabled) return;
      track.enabled = enabled;
      flagsRef.current.cameraOn = enabled;
      setCameraOn(enabled);
      void updateMyDoc({ cameraOn: enabled });
      syncParticipants();
    },
    [requestMedia, syncParticipants, updateMyDoc]
  );

  const toggleMic = useCallback(() => {
    setMicEnabledDirect(!flagsRef.current.micOn);
  }, [setMicEnabledDirect]);

  const toggleCamera = useCallback(() => {
    if (!videoRef.current) {
      void requestMedia();
      return;
    }
    const next = !videoRef.current.enabled;
    videoRef.current.enabled = next;
    flagsRef.current.cameraOn = next;
    setCameraOn(next);
    void updateMyDoc({ cameraOn: next });
    syncParticipants();
  }, [requestMedia, syncParticipants, updateMyDoc]);

  const toggleShareScreen = useCallback(async () => {
    // The toolbar hides this for students; guard the hook as well so a
    // non-presenter can never push a screen track into the mesh.
    if (!flagsRef.current.presenter) return;

    const stopPresentation = () => {
      void nativeScreenSessionRef.current?.stop().catch(() => undefined);
      nativeScreenSessionRef.current = null;
      screenRef.current?.stop();
      screenRef.current = null;
      screenAudioRef.current?.stop();
      screenAudioRef.current = null;
      setScreenAudioOn(false);
      presentationSourceRef.current = null;
      setPresentationSource(null);
      setPresentationNotice(null);
      flagsRef.current.screenSharing = false;
      setScreenSharing(false);
      void updateMyDoc({ screenSharing: false });
      pcsRef.current.forEach((peer, peerId) => attachLocalTracks(peer, peerId));
      syncParticipants();
    };

    if (screenRef.current) {
      stopPresentation();
      return;
    }

    let track: MediaStreamTrack | undefined;
    let displayAudio: MediaStreamTrack | null = null;
    let source: 'screen' | 'camera' = 'screen';

    // The APK owns a real Android MediaProjection bridge: it opens Android's
    // consent sheet and streams the actual screen, with no camera fallback.
    if (isNativeScreenCaptureAvailable()) {
      try {
        const session = await startNativeScreenCapture();
        nativeScreenSessionRef.current = session;
        track = session.track;
      } catch (error) {
        const message = String((error as Error)?.message ?? '');
        if (!/USER_CANCELLED|cancel/i.test(message)) {
          setMediaError(
            language === 'ar'
              ? 'تعذّر التقاط الشاشة. اسمح بمشاركة الشاشة ثم حاول مرة أخرى.'
              : 'Could not capture the screen. Allow screen sharing and try again.'
          );
        }
        return;
      }
    } else {
      // Real display capture stays the first choice wherever the browser
      // supports it (desktop, and Safari 27+ on iPhone).
      const media = navigator.mediaDevices;
      if (!media) {
        setMediaError(
          language === 'ar'
            ? 'متصفحك لا يدعم مشاركة الوسائط.'
            : 'This browser cannot share media.'
        );
        return;
      }
      if (typeof media.getDisplayMedia === 'function') {
        try {
          const stream = await media.getDisplayMedia({
            video: {
              frameRate: { ideal: 24, max: 30 },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            // Chrome/Edge deliver tab audio; Firefox and some systems can
            // only share video, which is handled silently below.
            audio: shareAudioRef.current,
          });
          track = stream.getVideoTracks()[0];
          displayAudio = stream.getAudioTracks()[0] || null;
          if (!track && displayAudio) {
            displayAudio.stop();
            displayAudio = null;
          }
        } catch (error) {
          const name = (error as DOMException)?.name || '';
          // A user cancelling the picker (`NotAllowedError`/`AbortError`) must
          // never silently switch to the camera. Only capability errors fall
          // through to the mobile presentation path.
          const capabilityError = ['NotFoundError', 'NotSupportedError', 'TypeError', 'SecurityError'].includes(name);
          if (!capabilityError) return;
        }
      }

      if (!track) {
        source = 'camera';
        try {
          // Reuse the live camera track when possible so we do not fight the
          // phone for a second camera. The clone keeps streaming even if the
          // local camera tile is later muted.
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
            language === 'ar'
              ? 'تعذّر بدء العرض. اسمح بالكاميرا ثم حاول مرة أخرى.'
              : 'Could not start presenting. Allow camera access and try again.'
          );
          return;
        }
      }
    }

    screenRef.current = track;
    if (displayAudio) {
      screenAudioRef.current = displayAudio;
      setScreenAudioOn(true);
    }
    presentationSourceRef.current = source;
    setPresentationSource(source);
    flagsRef.current.screenSharing = true;
    setScreenSharing(true);
    void updateMyDoc({ screenSharing: source === 'camera' ? 'camera' : true });
    pcsRef.current.forEach((pc, id) => attachLocalTracks(pc, id));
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
        language === 'ar'
          ? 'الجوال لا يدعم التقاط الشاشة، بنعرض الكاميرا بدلًا منها. وجّه الكاميرا للسبورة أو الكتاب.'
          : 'This phone cannot capture its screen, so the camera is shared instead. Point it at the board or book.'
      );
    } else if (!isNativeScreenCaptureAvailable() && displayAudio) {
      showNotice(
        language === 'ar'
          ? 'المشاركة شغّالة بالصوت. صوت التاب/النظام بيوصل للطلاب، ومايكك شغّال لوحده.'
          : 'Sharing with sound. Tab/system audio reaches students and your microphone stays separate.'
      );
    } else if (!isNativeScreenCaptureAvailable()) {
      showNotice(
        language === 'ar'
          ? 'المشاركة شغّالة بدون صوت — المتصفح ماسمحش بمشاركة صوت التاب. اختار «تبويب» مع «مشاركة صوت التاب» لو عايز الصوت.'
          : 'Sharing without sound — this browser did not provide tab audio. Pick a Tab with “Share tab audio” for sound.'
      );
    }

    track.onended = () => {
      stopPresentation();
    };
  }, [attachLocalTracks, language, syncParticipants, updateMyDoc]);

  // The floating widget starts MediaProjection outside the lesson. Reuse the
  // same presenter path once the approved track arrives from the bridge.
  useEffect(() => {
    if (!enabled || !isNativeScreenCaptureAvailable()) return;
    return watchExternalScreenCapture({
      onStarted: async (capture) => {
        if (!flagsRef.current.presenter || screenRef.current) {
          await capture.stop().catch(() => undefined);
          return;
        }
        queueExternalCapture(capture);
        await toggleShareScreen();
      },
      onStopped: () => {
        if (screenRef.current) toggleShareScreen();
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
      await addDoc(paths.messages, {
        sender: displayNameRef.current,
        senderUid: uidRef.current,
        text: value,
        at: Date.now(),
      });
    },
    [paths.messages]
  );

  const deleteMessage = useCallback(
    async (messageId: string) => {
      if (!canModerate) return;
      await deleteDoc(doc(paths.messages, messageId));
    },
    [canModerate, paths.messages]
  );

  const clearMessages = useCallback(async () => {
    if (!canModerate) return;
    const snapshot = await getDocs(paths.messages);
    let batch = writeBatch(db);
    let pending = 0;
    for (const item of snapshot.docs) {
      batch.delete(item.ref);
      pending += 1;
      if (pending >= 400) {
        await batch.commit();
        batch = writeBatch(db);
        pending = 0;
      }
    }
    if (pending > 0) await batch.commit();
  }, [canModerate, paths.messages]);

  const setChatHistoryVisible = useCallback(
    async (visible: boolean) => {
      if (!canModerate) return;
      await setDoc(
        doc(db, 'meetRooms', roomName, 'settings', 'chat'),
        { historyVisibleForStudents: visible, hiddenAt: visible ? 0 : Date.now() },
        { merge: true }
      );
    },
    [canModerate, roomName]
  );

  const muteAll = useCallback(async () => {
    if (roleRef.current !== 'teacher') return;
    await addDoc(paths.commands, {
      from: uidRef.current,
      to: 'all',
      type: 'mute-all',
      createdAt: Date.now(),
    } satisfies RoomCommand);
    setMicEnabledDirect(false);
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
    setMicEnabledDirect(true);
  }, [paths.commands, setMicEnabledDirect]);

  const cameraOnAll = useCallback(async () => {
    if (roleRef.current !== 'teacher') return;
    await addDoc(paths.commands, {
      from: uidRef.current,
      to: 'all',
      type: 'camera-on-all',
      createdAt: Date.now(),
    } satisfies RoomCommand);
    setCameraEnabledDirect(true);
  }, [paths.commands, setCameraEnabledDirect]);

  const kickParticipant = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') throw new Error('FORBIDDEN');
      // Do not delete presence here: the kicked client goes back to the
      // waiting gate and its hook cleanup removes its own document. Deleting
      // it first can fire the other clients' "presence vanished" leave path
      // before the kick command is processed.
      await addDoc(paths.commands, {
        from: uidRef.current,
        to: id,
        type: 'kick',
        target: id,
        createdAt: Date.now(),
      } satisfies RoomCommand);
      // Invalidate the approval as well, so reopening the invite link sends
      // the student back through the waiting gate instead of walking in.
      await deleteDoc(doc(paths.waiting, id)).catch(() => undefined);
    },
    [paths.commands, paths.waiting]
  );

  const grantModerator = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') return;
      // Privilege is written by the moderator, never self-granted by the
      // recipient. Firestore rules allow this write only for owner/admin.
      await setDoc(
        doc(paths.participants, id),
        { moderator: true, role: 'teacher', presenter: true, lastSeen: Date.now() },
        { merge: true }
      );
    },
    [paths.participants]
  );

  const grantPresenter = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') return;
      const docs = await getDocs(paths.participants);
      await Promise.all(
        docs.docs.map((item) =>
          setDoc(
            doc(paths.participants, item.id),
            { presenter: item.id === id, lastSeen: Date.now() },
            { merge: true }
          )
        )
      );
    },
    [paths.participants]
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
      // Only the room owner/admin may write this (enforced by Firestore rules).
      // Returning the target to a plain student also drops presenter privilege.
      await setDoc(
        doc(paths.participants, id),
        { moderator: false, role: 'student', presenter: false, lastSeen: Date.now() },
        { merge: true }
      );
      await restoreMyPresenterSeat(id);
    },
    [paths.participants, restoreMyPresenterSeat]
  );

  const revokePresenter = useCallback(
    async (id: string) => {
      if (roleRef.current !== 'teacher') return;
      await setDoc(
        doc(paths.participants, id),
        { presenter: false, lastSeen: Date.now() },
        { merge: true }
      );
      await restoreMyPresenterSeat(id);
    },
    [paths.participants, restoreMyPresenterSeat]
  );

  // Watches the worst case: someone is in the room, the lesson is live and the
  // connection never forms. Nothing the student can do fixes a frozen page, so
  // the app restarts itself instead of waiting for a reload that never comes.
  // The anchor is a single timestamp read from refs, so a flapping participant
  // list or a momentary "connecting" can never postpone it forever.
  useEffect(() => {
    if (status !== 'joined') return;
    unconnectedSinceRef.current = Date.now();
    const tick = () => {
      // Connected, no visible peer, or the page is in the background: nothing
      // to repair, so keep the anchor fresh.
      if (
        peerConnectedRef.current ||
        document.visibilityState !== 'visible' ||
        presenceRef.current.size === 0 ||
        // A recording owns the page: restarting it would cut the file and lose
        // the lesson, which is far worse than a connection retry.
        isLocalRecordingActive()
      ) {
        unconnectedSinceRef.current = Date.now();
        return;
      }
      if (Date.now() - unconnectedSinceRef.current < SELF_HEAL_AFTER_MS) return;
      let lastHeal = 0;
      try {
        lastHeal = Number(sessionStorage.getItem(SELF_HEAL_KEY) || 0);
      } catch {
        lastHeal = 0;
      }
      if (Date.now() - lastHeal < SELF_HEAL_COOLDOWN_MS) return;
      try {
        sessionStorage.setItem(SELF_HEAL_KEY, String(Date.now()));
      } catch {
        // Private mode: the cooldown is lost, the reload still helps.
      }
      reloadForSelfHeal();
    };
    const timer = window.setInterval(tick, 5000);
    return () => window.clearInterval(timer);
  }, [status]);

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
    messages: visibleMessages,
    chatHistoryVisibleForStudents: chatHistoryVisible,
    deleteMessage,
    clearMessages,
    setChatHistoryVisible,
    recording: false,
    effectiveRole,
    roomName,
    recordingEnabled: false,
    isDemo: false,
    isLiveKit: false,
    isP2P: true,
    presenter,
    mediaError,
    mediaInterrupted,
    peerConnected,
    connectionTrouble,
    turnConfigured,
    mutedByTeacher,
    screenAudioOn,
    shareAudio: shareAudioRef.current,
    setShareAudio: (next: boolean) => {
      shareAudioRef.current = next;
      if (screenAudioRef.current && !next) {
        screenAudioRef.current.stop();
        screenAudioRef.current = null;
        setScreenAudioOn(false);
        pcsRef.current.forEach((pc, peerId) => attachLocalTracks(pc, peerId));
        syncParticipants();
      }
    },
    requestMedia: () => void requestMedia(),
    retryMedia: () => {
      deniedMediaRef.current = { audio: false, video: false };
      void requestMedia();
    },
    setMicEnabled: (enabled: boolean) => setMicEnabledDirect(enabled),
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
    toggleRecording: () => undefined,
    hangup,
    refreshParticipants: syncParticipants,
  };
}
