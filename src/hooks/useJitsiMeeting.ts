import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildJitsiOptions,
  JITSI_DOMAIN,
  RECORDING_ENABLED,
  toJitsiRoomName,
} from '../services/jitsi/config';
import { loadJitsiApi } from '../services/jitsi/loader';
import type {
  ChatMessage,
  JitsiMeetExternalAPI,
  JitsiParticipant,
  LanguageCode,
  MeetingIdentity,
} from '../services/jitsi/types';

export type MeetingStatus = 'idle' | 'connecting' | 'joined' | 'error';

interface UseJitsiMeetingArgs {
  enabled: boolean;
  roomSlug: string;
  identity: MeetingIdentity;
  language: LanguageCode;
  onLeaveRequest: () => void;
  /** Increment to rebuild the API instance after a failed connection. */
  retryToken?: number;
}

type EventPayload = Record<string, unknown>;
const asPayload = (value: unknown): EventPayload =>
  value && typeof value === 'object' ? (value as EventPayload) : {};

/**
 * Owns the JitsiExternalAPI lifecycle. All state and commands are exposed to
 * the React UI; Jitsi's own DOM is only the video surface inside containerRef.
 */
export function useJitsiMeeting({
  enabled,
  roomSlug,
  identity,
  language,
  onLeaveRequest,
  retryToken = 0,
}: UseJitsiMeetingArgs) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<JitsiMeetExternalAPI | null>(null);
  const localIdRef = useRef<string>('');
  const raisedHandsRef = useRef<Record<string, boolean>>({});
  const joinedRef = useRef(false);
  const onLeaveRef = useRef(onLeaveRequest);
  onLeaveRef.current = onLeaveRequest;

  const [status, setStatus] = useState<MeetingStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [participants, setParticipants] = useState<JitsiParticipant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [recording, setRecording] = useState(false);

  const run = useCallback((command: string, ...args: unknown[]) => {
    apiRef.current?.executeCommand(command, ...args);
  }, []);

  const refreshParticipants = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      const info = await api.getRoomsInfo();
      const mainRoom = info.rooms.find((room) => room.isMainRoom) ?? info.rooms[0];
      const list: JitsiParticipant[] = (mainRoom?.participants ?? []).map((person) => {
        const isTeacher = /moderator|teacher|instructor/i.test(person.role || '');
        return {
          id: person.id,
          displayName: person.displayName || identity.displayName,
          role: isTeacher ? 'teacher' : 'student',
          isLocal: person.id === localIdRef.current,
          isModerator: isTeacher,
          raisedHand: Boolean(raisedHandsRef.current[person.id]),
        };
      });
      setParticipants(list);
    } catch {
      // Participant refresh is best effort; events will retry it.
    }
  }, [identity.displayName]);

  useEffect(() => {
    if (!enabled) return;
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let joinTimer = 0;
    const listeners: Array<[string, (payload?: unknown) => void]> = [];

    const listen = (event: string, handler: (payload?: unknown) => void) => {
      listeners.push([event, handler]);
      apiRef.current?.addListener(event, handler);
    };

    setStatus('connecting');
    setError(null);

    loadJitsiApi(JITSI_DOMAIN)
      .then((ApiConstructor) => {
        if (cancelled) return;
        container.innerHTML = '';
        const api = new ApiConstructor(
          JITSI_DOMAIN,
          buildJitsiOptions({ roomSlug, identity, language, parentNode: container })
        );
        apiRef.current = api;

        listen('videoConferenceJoined', (payload) => {
          joinedRef.current = true;
          window.clearTimeout(joinTimer);
          localIdRef.current = String(asPayload(payload).id || '');
          setStatus('joined');
          void refreshParticipants();
        });
        listen('participantJoined', () => void refreshParticipants());
        listen('participantLeft', () => void refreshParticipants());
        listen('participantRoleChanged', () => void refreshParticipants());

        listen('participantPropertyChanged', (payload) => {
          const data = asPayload(payload);
          const property = String(data.property || '');
          if (property !== 'raisedHand' && property !== 'handRaised') return;
          const id = String(data.id || '');
          raisedHandsRef.current[id] = Boolean(data.value);
          if (id === localIdRef.current) setHandRaised(Boolean(data.value));
          void refreshParticipants();
        });

        listen('audioMuteStatusChanged', (payload) => {
          setMicOn(!Boolean(asPayload(payload).muted));
        });
        listen('videoMuteStatusChanged', (payload) => {
          setCameraOn(!Boolean(asPayload(payload).muted));
        });
        listen('screenSharingStatusChanged', (payload) => {
          setScreenSharing(Boolean(asPayload(payload).sharing));
        });
        listen('recordingStatusChanged', (payload) => {
          setRecording(Boolean(asPayload(payload).on));
        });

        listen('incomingMessage', (payload) => {
          const data = asPayload(payload);
          const from = String(data.from || '');
          if (from && from === localIdRef.current) return;
          setMessages((previous) => [
            ...previous.slice(-99),
            {
              id: `msg-${Date.now()}-${previous.length}`,
              sender: String(data.nickname || 'Sabeel'),
              text: String(data.message || ''),
              isLocal: false,
              at: Date.now(),
            },
          ]);
        });

        listen('errorOccurred', (payload) => {
          const data = asPayload(payload);
          const nested = asPayload(data.error);
          setError(String(nested.message || data.message || 'Jitsi error'));
        });

        listen('readyToClose', () => onLeaveRef.current());
        listen('videoConferenceLeft', () => onLeaveRef.current());

        joinTimer = window.setTimeout(() => {
          if (!joinedRef.current) {
            setError(
              language === 'ar'
                ? 'تعذّر الاتصال بغرفة الاجتماع. تحقق من الشبكة ثم حاول مرة أخرى.'
                : 'Could not join the meeting room. Check your connection and retry.'
            );
          }
        }, 15000);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setStatus('error');
        setError(reason instanceof Error ? reason.message : String(reason));
      });

    return () => {
      cancelled = true;
      window.clearTimeout(joinTimer);
      listeners.forEach(([event, handler]) => {
        try {
          apiRef.current?.removeListener(event, handler);
        } catch {
          // API may already be disposed.
        }
      });
      apiRef.current?.dispose();
      apiRef.current = null;
      container.innerHTML = '';
      joinedRef.current = false;
    };
  }, [enabled, roomSlug, identity, language, retryToken, refreshParticipants]);

  const toggleMic = useCallback(() => run('toggleAudio'), [run]);
  const toggleCamera = useCallback(() => run('toggleVideo'), [run]);
  const toggleShareScreen = useCallback(() => run('toggleShareScreen'), [run]);
  const toggleChat = useCallback(() => run('toggleChat'), [run]);
  const toggleParticipantsPane = useCallback(
    (open: boolean) => run('toggleParticipantsPane', open),
    [run]
  );

  const toggleHand = useCallback(() => {
    run('toggleRaiseHand');
    setHandRaised((previous) => {
      const next = !previous;
      if (localIdRef.current) raisedHandsRef.current[localIdRef.current] = next;
      void refreshParticipants();
      return next;
    });
  }, [run, refreshParticipants]);

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim().slice(0, 1000);
      if (!trimmed) return;
      run('sendChatMessage', trimmed, undefined, true);
      setMessages((previous) => [
        ...previous.slice(-99),
        {
          id: `local-${Date.now()}`,
          sender: identity.displayName,
          text: trimmed,
          isLocal: true,
          at: Date.now(),
        },
      ]);
    },
    [run, identity.displayName]
  );

  const muteAll = useCallback(() => run('muteEveryone', 'audio'), [run]);
  const kickParticipant = useCallback(
    (participantId: string) => run('kickParticipant', participantId),
    [run]
  );
  const grantModerator = useCallback(
    (participantId: string) => run('grantModerator', participantId),
    [run]
  );

  const toggleRecording = useCallback(() => {
    if (!RECORDING_ENABLED) return;
    if (apiRef.current?.getSupportedCommands) {
      const supported = apiRef.current.getSupportedCommands();
      if (supported && !supported.includes(recording ? 'stopRecording' : 'startRecording')) {
        return;
      }
    }
    run(recording ? 'stopRecording' : 'startRecording');
  }, [run, recording]);

  const hangup = useCallback(() => {
    run('hangup');
    onLeaveRef.current();
  }, [run]);

  return {
    containerRef,
    status,
    error,
    micOn,
    cameraOn,
    screenSharing,
    handRaised,
    participants,
    messages,
    recording,
    effectiveRole: identity.role,
    roomName: toJitsiRoomName(roomSlug),
    recordingEnabled: RECORDING_ENABLED,
    isDemo: false,
    toggleMic,
    toggleCamera,
    toggleShareScreen,
    toggleChat,
    toggleParticipantsPane,
    toggleHand,
    sendMessage,
    muteAll,
    kickParticipant,
    grantModerator,
    toggleRecording,
    hangup,
    refreshParticipants,
  };
}
