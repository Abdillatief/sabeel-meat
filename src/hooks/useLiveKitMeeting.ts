import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteTrack,
  type TrackPublication,
} from 'livekit-client';
import { getFirebaseIdToken } from '../lib/firebase';
import {
  LIVEKIT_TOKEN_URL,
  LIVEKIT_URL,
  RECORDING_ENABLED,
  toLiveKitRoomName,
} from '../services/jitsi/config';
import type {
  ChatMessage,
  JitsiParticipant,
  LanguageCode,
  MeetingIdentity,
} from '../services/jitsi/types';
import type { MeetingStatus } from './useJitsiMeeting';

interface UseLiveKitMeetingArgs {
  enabled: boolean;
  roomSlug: string;
  identity: MeetingIdentity;
  language: LanguageCode;
  onLeaveRequest: () => void;
  /** Increment to rebuild the session after a failed connection. */
  retryToken?: number;
}

interface TracksForParticipant {
  videoTrack?: Track;
  audioTrack?: Track;
  screenTrack?: Track;
}

type Signal =
  | { type: 'chat'; text: string; sender: string }
  | { type: 'hand'; raised: boolean }
  | { type: 'mute-all' }
  | { type: 'grant-moderator'; target?: string };

function readRole(participant: Participant): 'teacher' | 'student' {
  try {
    const meta = participant.metadata ? JSON.parse(participant.metadata) : {};
    const role = String(meta.role || '').toLowerCase();
    return ['teacher', 'instructor', 'faculty', 'moderator'].includes(role)
      ? 'teacher'
      : 'student';
  } catch {
    return 'student';
  }
}

/** Stable per-tab identity so a refresh rejoins as the same participant. */
function stableIdentity(roomName: string, name: string, role: string): string {
  const key = `sabeel_lk_identity_${roomName}`;
  try {
    const saved = sessionStorage.getItem(key);
    if (saved) return saved;
  } catch {
    // Storage may be disabled; a temporary identity still works.
  }
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || 'guest';
  const id = `${clean}-${role}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    sessionStorage.setItem(key, id);
  } catch {
    // Ignore storage failures.
  }
  return id;
}

/**
 * LiveKit media backend. LiveKit only carries media/data; every visible
 * control, tile and panel is rendered by Sabeel. No third-party UI is shown.
 */
export function useLiveKitMeeting({
  enabled,
  roomSlug,
  identity,
  language,
  onLeaveRequest,
  retryToken = 0,
}: UseLiveKitMeetingArgs) {
  const roomRef = useRef<Room | null>(null);
  // The server decides the role from the verified Firebase account, never the URL.
  const [localRole, setLocalRole] = useState<'teacher' | 'student'>('student');
  const localRoleRef = useRef<'teacher' | 'student'>('student');
  const tracksRef = useRef<Record<string, TracksForParticipant>>({});
  const raisedRef = useRef<Record<string, boolean>>({});
  const promotedRef = useRef<Record<string, boolean>>({});
  const audioByTrackRef = useRef<Map<RemoteTrack, HTMLMediaElement[]>>(new Map());
  const leaveRef = useRef(onLeaveRequest);
  leaveRef.current = onLeaveRequest;

  const [status, setStatus] = useState<MeetingStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [participants, setParticipants] = useState<JitsiParticipant[]>([]);

  const roomName = useMemo(() => toLiveKitRoomName(roomSlug), [roomSlug]);

  const publish = useCallback((signal: Signal) => {
    const room = roomRef.current;
    if (!room) return;
    void room.localParticipant
      .publishData(new TextEncoder().encode(JSON.stringify(signal)), { reliable: true })
      .catch(() => undefined);
  }, []);

  // Moderation requests carry the Firebase ID token; the server re-checks the
  // role instead of trusting anything sent by the browser.
  const moderationHeaders = useCallback(async (): Promise<HeadersInit> => {
    const idToken = await getFirebaseIdToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    return headers;
  }, []);

  const syncParticipants = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    const list: JitsiParticipant[] = [];

    const push = (participant: Participant, isLocal: boolean) => {
      const tracks = tracksRef.current[participant.identity] ?? {};
      const baseRole = isLocal ? localRoleRef.current : readRole(participant);
      const isModerator = Boolean(promotedRef.current[participant.identity]) || baseRole === 'teacher';
      list.push({
        id: participant.identity,
        displayName: participant.name || identity.displayName,
        role: isModerator ? 'teacher' : 'student',
        isLocal,
        isModerator,
        raisedHand: Boolean(raisedRef.current[participant.identity]),
        videoTrack: tracks.videoTrack,
        audioTrack: tracks.audioTrack,
        screenTrack: tracks.screenTrack,
        micOn: tracks.audioTrack ? !tracks.audioTrack.isMuted : isLocal ? micOn : false,
        cameraOn: tracks.videoTrack ? !tracks.videoTrack.isMuted : isLocal ? cameraOn : false,
      });
    };

    push(room.localParticipant, true);
    room.remoteParticipants.forEach((participant) => push(participant, false));
    setParticipants(list);
  }, [cameraOn, identity.displayName, micOn]);

  useEffect(() => {
    if (!enabled) return;
    if (!LIVEKIT_URL || !LIVEKIT_TOKEN_URL) {
      setError('VITE_LIVEKIT_URL / VITE_LIVEKIT_TOKEN_URL is not configured');
      setStatus('error');
      return;
    }

    let cancelled = false;
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    localRoleRef.current = 'student';
    setLocalRole('student');
    tracksRef.current = {};
    raisedRef.current = {};
    promotedRef.current = {};
    audioByTrackRef.current.clear();
    setStatus('connecting');
    setError(null);
    setMessages([]);
    setParticipants([]);

    const onTrack = (
      track: RemoteTrack,
      publication: TrackPublication,
      participant: Participant
    ) => {
      if (cancelled) return;
      const id = participant.identity;
      const current = tracksRef.current[id] ?? {};
      if (publication.source === Track.Source.ScreenShare && track.kind === Track.Kind.Video) {
        current.screenTrack = track;
      } else if (track.kind === Track.Kind.Video) {
        current.videoTrack = track;
      } else if (track.kind === Track.Kind.Audio) {
        current.audioTrack = track;
      }
      tracksRef.current[id] = current;

      if (track.kind === Track.Kind.Audio) {
        const element = track.attach();
        element.autoplay = true;
        element.muted = participant.identity === room.localParticipant.identity;
        element.style.display = 'none';
        element.dataset.sabeelLiveKitAudio = 'true';
        document.body.appendChild(element);
        audioByTrackRef.current.set(track, [element]);
      }
      syncParticipants();
    };

    const onTrackGone = (
      track: RemoteTrack,
      _publication: TrackPublication,
      participant: Participant
    ) => {
      const current = tracksRef.current[participant.identity];
      if (!current) return;
      if (current.screenTrack === track) current.screenTrack = undefined;
      if (current.videoTrack === track) current.videoTrack = undefined;
      if (current.audioTrack === track) current.audioTrack = undefined;
      audioByTrackRef.current.get(track)?.forEach((element) => element.remove());
      audioByTrackRef.current.delete(track);
      track.detach();
      syncParticipants();
    };

    const onData = (payload: Uint8Array, participant?: Participant) => {
      if (cancelled || !participant || participant.identity === room.localParticipant.identity) {
        return;
      }
      let signal: Signal;
      try {
        signal = JSON.parse(new TextDecoder().decode(payload)) as Signal;
      } catch {
        return;
      }

      if (signal.type === 'chat') {
        setMessages((prev) => [
          ...prev.slice(-99),
          {
            id: `lk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            sender: signal.sender || participant.name || participant.identity,
            text: String(signal.text || '').slice(0, 1000),
            isLocal: false,
            at: Date.now(),
          },
        ]);
      } else if (signal.type === 'hand') {
        raisedRef.current[participant.identity] = signal.raised;
        if (participant.identity === room.localParticipant.identity) setHandRaised(signal.raised);
        syncParticipants();
      } else if (signal.type === 'mute-all') {
        void room.localParticipant
          .setMicrophoneEnabled(false)
          .then(() => {
            setMicOn(false);
            syncParticipants();
          })
          .catch(() => undefined);
      } else if (
        signal.type === 'grant-moderator' &&
        (!signal.target || signal.target === room.localParticipant.identity)
      ) {
        promotedRef.current[room.localParticipant.identity] = true;
        localRoleRef.current = 'teacher';
        setLocalRole('teacher');
        syncParticipants();
      }
    };

    room.on(RoomEvent.ParticipantConnected, syncParticipants);
    const applyRole = (participant: Participant) => {
      if (participant.identity === room.localParticipant.identity) {
        const next = readRole(participant);
        if (next !== localRoleRef.current) {
          localRoleRef.current = next;
          setLocalRole(next);
        }
      }
      syncParticipants();
    };
    const onMetadata = (_metadata: string | undefined, participant: Participant) =>
      applyRole(participant);
    const onAttributes = (_attributes: Record<string, string>, participant: Participant) =>
      applyRole(participant);
    room.on(RoomEvent.ParticipantMetadataChanged, onMetadata);
    room.on(RoomEvent.ParticipantAttributesChanged, onAttributes);
    room.on(RoomEvent.ParticipantDisconnected, (participant: Participant) => {
      delete tracksRef.current[participant.identity];
      delete raisedRef.current[participant.identity];
      delete promotedRef.current[participant.identity];
      syncParticipants();
    });
    room.on(RoomEvent.TrackSubscribed, onTrack);
    room.on(RoomEvent.TrackUnsubscribed, onTrackGone);
    room.on(RoomEvent.LocalTrackPublished, syncParticipants);
    room.on(RoomEvent.LocalTrackUnpublished, syncParticipants);
    room.on(RoomEvent.TrackMuted, syncParticipants);
    room.on(RoomEvent.TrackUnmuted, syncParticipants);
    room.on(RoomEvent.DataReceived, onData);
    room.on(RoomEvent.Disconnected, () => {
      if (!cancelled) leaveRef.current();
    });

    const start = async () => {
      const tokenUrl = new URL(LIVEKIT_TOKEN_URL, window.location.origin);
      tokenUrl.searchParams.set('room', roomName);
      tokenUrl.searchParams.set('name', identity.displayName);
      tokenUrl.searchParams.set(
        'identity',
        stableIdentity(roomName, identity.displayName, identity.role)
      );
      tokenUrl.searchParams.set('lang', language);

      const idToken = await getFirebaseIdToken();
      const headers: HeadersInit = idToken ? { Authorization: `Bearer ${idToken}` } : {};
      const response = await fetch(tokenUrl, { credentials: 'same-origin', headers });
      if (!response.ok) {
        throw new Error((await response.text()).slice(0, 200) || `token HTTP ${response.status}`);
      }
      const serverRole = response.headers.get('X-Sabeel-Role');
      if (serverRole === 'teacher' || serverRole === 'student') {
        localRoleRef.current = serverRole;
        setLocalRole(serverRole);
      }
      const token = (await response.text()).trim();
      if (cancelled) return;

      await room.connect(LIVEKIT_URL, token, { autoSubscribe: true });
      if (cancelled) {
        void room.disconnect();
        return;
      }
      syncParticipants();
      publish({ type: 'hand', raised: handRaised });
      setStatus('joined');
    };

    start().catch((reason: unknown) => {
      if (cancelled) return;
      setError(reason instanceof Error ? reason.message : String(reason));
      setStatus('error');
    });

    return () => {
      cancelled = true;
      roomRef.current = null;
      const emitter = room as unknown as { removeAllListeners?: () => void };
      emitter.removeAllListeners?.();
      void room.disconnect();
      audioByTrackRef.current.forEach((elements) => elements.forEach((element) => element.remove()));
      audioByTrackRef.current.clear();
    };
    // The initial hand state is published once at join; toggles publish signals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, roomName, identity.displayName, identity.role, language, retryToken, publish]);

  useEffect(() => {
    syncParticipants();
  }, [micOn, cameraOn, screenSharing, syncParticipants]);

  const storeLocalTrack = useCallback((source: keyof TracksForParticipant, track?: Track) => {
    const room = roomRef.current;
    if (!room) return;
    const id = room.localParticipant.identity;
    tracksRef.current[id] = { ...(tracksRef.current[id] ?? {}), [source]: track };
    syncParticipants();
  }, [syncParticipants]);

  const toggleMic = useCallback(() => {
    const next = !micOn;
    void roomRef.current?.localParticipant
      .setMicrophoneEnabled(next)
      .then((publication) => {
        setMicOn(next);
        storeLocalTrack('audioTrack', publication?.track);
      })
      .catch(() => undefined);
  }, [micOn, storeLocalTrack]);

  const toggleCamera = useCallback(() => {
    const next = !cameraOn;
    void roomRef.current?.localParticipant
      .setTrackEnabled(Track.Source.Camera, next)
      .then((publication) => {
        setCameraOn(next);
        storeLocalTrack('videoTrack', publication?.track);
      })
      .catch(() => undefined);
  }, [cameraOn, storeLocalTrack]);

  const toggleShareScreen = useCallback(() => {
    const next = !screenSharing;
    void roomRef.current?.localParticipant
      .setTrackEnabled(Track.Source.ScreenShare, next)
      .then((publication) => {
        setScreenSharing(next);
        storeLocalTrack('screenTrack', publication?.track);
      })
      .catch(() => undefined);
  }, [screenSharing, storeLocalTrack]);

  const toggleHand = useCallback(() => {
    const next = !handRaised;
    const room = roomRef.current;
    setHandRaised(next);
    if (room) {
      raisedRef.current[room.localParticipant.identity] = next;
      syncParticipants();
    }
    publish({ type: 'hand', raised: next });
  }, [handRaised, publish, syncParticipants]);

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim().slice(0, 1000);
      if (!trimmed) return;
      publish({ type: 'chat', text: trimmed, sender: identity.displayName });
      setMessages((prev) => [
        ...prev.slice(-99),
        {
          id: `local-${Date.now()}`,
          sender: identity.displayName,
          text: trimmed,
          isLocal: true,
          at: Date.now(),
        },
      ]);
    },
    [identity.displayName, publish]
  );

  const muteAll = useCallback(() => {
    void (async () => {
      try {
        await fetch('/api/livekit/mute-all', {
          method: 'POST',
          headers: await moderationHeaders(),
          body: JSON.stringify({ room: roomName }),
        });
      } catch {
        // Best effort: the participant list refreshes from server events.
      }
    })();
    void roomRef.current?.localParticipant
      .setMicrophoneEnabled(false)
      .then(() => {
        setMicOn(false);
        syncParticipants();
      })
      .catch(() => undefined);
    publish({ type: 'mute-all' });
  }, [moderationHeaders, publish, roomName, syncParticipants]);

  const kickParticipant = useCallback(
    async (id: string) => {
      try {
        await fetch('/api/livekit/kick', {
          method: 'POST',
          headers: await moderationHeaders(),
          body: JSON.stringify({ room: roomName, identity: id }),
        });
      } catch {
        // Best effort: the participant list refreshes from server events.
      }
    },
    [moderationHeaders, roomName]
  );

  const grantModerator = useCallback(
    (id: string) => {
      void (async () => {
        try {
          await fetch('/api/livekit/moderator', {
            method: 'POST',
            headers: await moderationHeaders(),
            body: JSON.stringify({ room: roomName, identity: id }),
          });
        } catch {
          // Best effort: server metadata updates other participants on reconnect.
        }
      })();
      promotedRef.current[id] = true;
      publish({ type: 'grant-moderator', target: id });
      syncParticipants();
    },
    [moderationHeaders, publish, roomName, syncParticipants]
  );

  const hangup = useCallback(() => {
    void roomRef.current?.disconnect();
    leaveRef.current();
  }, []);

  return {
    containerRef: { current: null } as React.RefObject<HTMLDivElement | null>,
    status,
    error,
    micOn,
    cameraOn,
    screenSharing,
    handRaised,
    participants,
    messages,
    recording: false,
    effectiveRole: localRole,
    roomName,
    // Expose recording only when a real egress endpoint exists; never fake it.
    recordingEnabled: false && RECORDING_ENABLED,
    isDemo: false,
    isLiveKit: true,
    toggleMic,
    toggleCamera,
    toggleShareScreen,
    toggleChat: () => undefined,
    toggleParticipantsPane: () => undefined,
    toggleHand,
    sendMessage,
    muteAll,
    kickParticipant,
    grantModerator,
    toggleRecording: () => undefined,
    hangup,
    refreshParticipants: syncParticipants,
  };
}
