import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { RECORDING_ENABLED } from '../services/jitsi/config';
import type {
  ChatMessage,
  JitsiParticipant,
  LanguageCode,
  MeetingIdentity,
} from '../services/jitsi/types';
import type { MeetingStatus } from './useJitsiMeeting';

interface UseLocalMeetingArgs {
  enabled: boolean;
  roomSlug: string;
  identity: MeetingIdentity;
  language: LanguageCode;
  onLeaveRequest: () => void;
}

const DEMO_PEERS: JitsiParticipant[] = [
  {
    id: 'demo-layla',
    displayName: 'Layla · Instructor',
    role: 'teacher',
    isLocal: false,
    isModerator: true,
    raisedHand: false,
  },
  {
    id: 'demo-omar',
    displayName: 'Omar',
    role: 'student',
    isLocal: false,
    isModerator: false,
    raisedHand: true,
  },
  {
    id: 'demo-sara',
    displayName: 'Sara',
    role: 'student',
    isLocal: false,
    isModerator: false,
    raisedHand: false,
  },
];

/**
 * Local media-backend simulator used for white-label demos and development.
 * It implements the exact same contract as useJitsiMeeting so the Sabeel UI
 * never needs to know which backend is active. No third-party script or UI.
 */
export function useLocalMeeting({
  enabled,
  roomSlug,
  identity,
  language,
  onLeaveRequest,
}: UseLocalMeetingArgs) {
  const leaveRef = useRef(onLeaveRequest);
  leaveRef.current = onLeaveRequest;
  const replyTimerRef = useRef(0);

  const [status, setStatus] = useState<MeetingStatus>('idle');
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [recording, setRecording] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [peers, setPeers] = useState(DEMO_PEERS);

  useEffect(() => {
    if (!enabled) return;
    setStatus('connecting');
    const timer = window.setTimeout(() => setStatus('joined'), 650);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(replyTimerRef.current);
    };
  }, [enabled, roomSlug]);

  const participants = useMemo<JitsiParticipant[]>(
    () => [
      {
        id: 'local',
        displayName: identity.displayName,
        role: identity.role === 'teacher' ? 'teacher' : 'student',
        isLocal: true,
        isModerator: identity.role === 'teacher',
        raisedHand: handRaised,
      },
      ...peers,
    ],
    [identity.displayName, identity.role, handRaised, peers]
  );

  const toggleMic = useCallback(() => setMicOn((value) => !value), []);
  const toggleCamera = useCallback(() => setCameraOn((value) => !value), []);
  const toggleShareScreen = useCallback(
    () => setScreenSharing((value) => !value),
    []
  );
  const toggleHand = useCallback(() => setHandRaised((value) => !value), []);
  const toggleRecording = useCallback(
    () => RECORDING_ENABLED && setRecording((value) => !value),
    []
  );

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim().slice(0, 1000);
      if (!trimmed) return;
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

      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = window.setTimeout(() => {
        setMessages((previous) => [
          ...previous.slice(-99),
          {
            id: `reply-${Date.now()}`,
            sender: 'Layla · Instructor',
            text:
              language === 'ar'
                ? 'تم استلام رسالتك ✅ هذه تجربة محلية لواجهة سبيل ميت.'
                : 'Message received ✅ This is a local Sabeel Meet demo.',
            isLocal: false,
            at: Date.now(),
          },
        ]);
      }, 900);
    },
    [identity.displayName, language]
  );

  const kickParticipant = useCallback((id: string) => {
    setPeers((current) => current.filter((person) => person.id !== id));
  }, []);

  const grantModerator = useCallback((id: string) => {
    setPeers((current) =>
      current.map((person) =>
        person.id === id
          ? { ...person, isModerator: true, role: 'teacher' }
          : person
      )
    );
  }, []);

  const muteAll = useCallback(() => {
    setPeers((current) => current.map((person) => ({ ...person, raisedHand: false })));
  }, []);

  const hangup = useCallback(() => leaveRef.current(), []);

  return {
    containerRef: { current: null } as RefObject<HTMLDivElement | null>,
    status,
    error: null as string | null,
    micOn,
    cameraOn,
    screenSharing,
    handRaised,
    participants,
    messages,
    recording,
    effectiveRole: identity.role,
    roomName: `sabeel_demo_${roomSlug}`,
    recordingEnabled: RECORDING_ENABLED,
    isDemo: true,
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
    toggleRecording,
    hangup,
    refreshParticipants: () => undefined,
  };
}
