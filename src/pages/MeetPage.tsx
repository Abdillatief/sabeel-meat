import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useBlocker, useNavigate, useParams } from 'react-router-dom';
import { Activity, Loader2, Lock, PictureInPicture2, RefreshCw, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useJitsiMeeting } from '../hooks/useJitsiMeeting';
import { useJitsiNativeMeeting } from '../hooks/useJitsiNativeMeeting';
import { useLiveKitMeeting } from '../hooks/useLiveKitMeeting';
import { useLocalMeeting } from '../hooks/useLocalMeeting';
import { useMeetingIdentity } from '../hooks/useMeetingIdentity';
import { useP2PMeeting } from '../hooks/useP2PMeeting';
import { useRecordingAccess } from '../hooks/useRecordingAccess';
import { useRoomAccess } from '../hooks/useRoomAccess';
import { useReactions } from '../hooks/useReactions';
import { useSpeakerActivity } from '../hooks/useSpeakerActivity';
import { useWaitingAlerts } from '../hooks/useWaitingAlerts';
import { useWhiteboard } from '../hooks/useWhiteboard';
import { playSound, type SoundName } from '../services/sound';
import {
  isLocalRecordingSupported,
  startLocalRecording,
  stopLocalRecording,
} from '../services/localRecording';
import {
  getInviteUrl,
  IS_DEMO_MEDIA,
  IS_JITSI_NATIVE_MEDIA,
  IS_LIVEKIT_MEDIA,
  IS_NATIVE_MEDIA,
  IS_P2P_MEDIA,
  normalizeRoomSlug,
} from '../services/jitsi/config';
import { needsCameraPresentation } from '../services/mediaSupport';
import { requestOverlayPermission } from '../services/appPermissions';
import {
  hideMeetingBubble,
  hideMeetingShareChip,
  isMeetingBubbleEnabled,
  isMeetingBubbleSupported,
  setMeetingShareChipState,
  showMeetingBubble,
  showMeetingShareChip,
  startMeetingBubble,
  stopMeetingBubble,
  syncMeetingBubbleTypes,
  updateMeetingBubble,
} from '../services/meetingBubble';
import {
  exitNativeMini,
  isNativeMiniSupported,
  setNativeMeetingActive,
} from '../services/nativeMiniMeeting';
import {
  isDesktopPipSupported,
  openDesktopPip,
  type DesktopPipSession,
} from '../services/desktopPip';
import { ChatPanel } from '../components/meet/ChatPanel';
import { DemoStage } from '../components/meet/DemoStage';
import { JoinGate } from '../components/meet/JoinGate';
import { LiveKitStage } from '../components/meet/LiveKitStage';
import { MEET_COPY } from '../components/meet/copy';
import { MiniMeeting } from '../components/meet/MiniMeeting';
import { MeetBrand } from '../components/meet/MeetBrand';
import { MeetHeader } from '../components/meet/MeetHeader';
import { MeetToolbar } from '../components/meet/MeetToolbar';
import { MicGuidance } from '../components/meet/MicGuidance';
import { P2PStage } from '../components/meet/P2PStage';
import { ParticipantsPanel } from '../components/meet/ParticipantsPanel';
import { ReactionLayer } from '../components/meet/ReactionLayer';
import { WaitingRoom } from '../components/meet/WaitingRoom';
import { WhiteboardPanel } from '../components/meet/WhiteboardPanel';
import { Modal } from '../components/ui/Modal';
import { PhonePipMeeting } from '../components/meet/PhonePipMeeting';
import {
  loadJoinPreferences,
  loadMediaEffects,
  loadShareKeepCamera,
  saveJoinPreferences,
  saveShareKeepCamera,
  type JoinPreferences,
  type MediaEffectSettings,
} from '../services/meetingPreferences';
import { applyAudioOutput, loadOutputPreference } from '../services/audioOutput';
import { selfHealInProgress } from '../services/selfHeal';


type PanelName = 'chat' | 'participants' | null;

const DESKTOP_PIP_SUPPORTED = isDesktopPipSupported();

/** Public, white-label meeting route: /meet/:roomSlug */
export function MeetPage() {
  const { roomSlug: rawSlug = '' } = useParams();
  const roomSlug = normalizeRoomSlug(rawSlug);
  const { language, isDemo, theme, toggleTheme } = useApp();
  const copy = MEET_COPY[language];
  const navigate = useNavigate();
  const waitingAlerts = useWaitingAlerts();

  // Lesson audio starts on the device's loudspeaker. A headset the student
  // picked in an earlier lesson is restored here, before the stage exists.
  useEffect(() => {
    void applyAudioOutput(loadOutputPreference());
  }, []);

  const { identity, nameRequired, submitName } = useMeetingIdentity(roomSlug);
  const [panel, setPanel] = useState<PanelName>(null);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState('');
  const [micReminder, setMicReminder] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [desktopPip, setDesktopPip] = useState<DesktopPipSession | null>(null);
  const desktopPipRef = useRef<DesktopPipSession | null>(null);
  const nativeMiniSupported = isNativeMiniSupported();
  const [nativePipActive, setNativePipActive] = useState(false);
  const bubbleEnabled = isMeetingBubbleEnabled();
  const [bubblePermissionNeeded, setBubblePermissionNeeded] = useState(false);
  const bubbleSupported = isMeetingBubbleSupported();
  // The bubble is only for when the lesson screen is not in front of the user
  // (app backgrounded or phone locked). It must never sit on top of the
  // meeting itself.
  const [appHidden, setAppHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
  );
  const [retryToken, setRetryToken] = useState(0);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [joinPrefs, setJoinPrefs] = useState<JoinPreferences>(() => loadJoinPreferences());
  // Screen shares carry tab/system audio when the browser provides one.
  const [shareAudio, setShareAudio] = useState(true);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [shareKeepCamera, setShareKeepCamera] = useState(() => loadShareKeepCamera());
  const [mediaEffects] = useState<MediaEffectSettings>(() => loadMediaEffects());
  const [localRecording, setLocalRecording] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef(0);
  const toastTimerRef = useRef(0);
  const micReminderTimerRef = useRef(0);
  const lastSpeakingTeacherRef = useRef<string | null>(null);
  const lastMicReminderAtRef = useRef(0);
  const lastUnseenRef = useRef(waitingAlerts.unseen);
  const [duplicateTab, setDuplicateTab] = useState(false);
  const tabIdRef = useRef(`tab-${Math.random().toString(36).slice(2, 10)}`);
  const pendingActionsRef = useRef<Set<string>>(new Set());
  const allowLeaveRef = useRef(false);

  const closeDesktopPip = useCallback(() => {
    const session = desktopPipRef.current;
    desktopPipRef.current = null;
    setDesktopPip(null);
    session?.close();
  }, []);

  const toggleDesktopPip = useCallback(() => {
    playSound('click');
    if (desktopPipRef.current) {
      closeDesktopPip();
      return;
    }
    void openDesktopPip({ dir: language === 'ar' ? 'rtl' : 'ltr' })
      .then((session) => {
        if (!session) return;
        desktopPipRef.current = session;
        session.window.addEventListener('pagehide', () => {
          if (desktopPipRef.current === session) {
            desktopPipRef.current = null;
            setDesktopPip(null);
          }
        });
        setDesktopPip(session);
      })
      .catch(() => undefined);
  }, [closeDesktopPip, language]);

  const leave = useCallback(() => {
    void setNativeMeetingActive(false);
    void exitNativeMini();
    void stopMeetingBubble();
    navigate('/');
  }, [navigate]);

  // Do not create a waiting request before the student has submitted a name.
  const access = useRoomAccess(roomSlug, identity.displayName, IS_NATIVE_MEDIA && !nameRequired);
  const recordingAccess = useRecordingAccess(access.uid, access.isAdmin);
  const recordingGrantRef = useRef(recordingAccess.granted);
  const admitted = access.state === 'ready';
  const collaboration = IS_NATIVE_MEDIA && admitted && !isDemo;
  const reactions = useReactions(roomSlug, collaboration, access.uid);

  const handleKicked = useCallback(() => {
    playSound('kick');
    // Leave the room completely. Rejoining from here would bypass a disabled
    // waiting gate; the invite link puts the student back through the gate.
    setPanel(null);
    leave();
  }, [leave]);

  // All hooks are always called (React rules); only the active one connects.
  const jitsi = useJitsiMeeting({
    enabled: !IS_DEMO_MEDIA && !IS_LIVEKIT_MEDIA && !IS_NATIVE_MEDIA && !nameRequired,
    roomSlug,
    identity,
    language,
    onLeaveRequest: leave,
    retryToken,
  });
  const livekit = useLiveKitMeeting({
    enabled: IS_LIVEKIT_MEDIA && !nameRequired,
    roomSlug,
    identity,
    language,
    onLeaveRequest: leave,
    retryToken,
  });
  const p2p = useP2PMeeting({
    enabled: IS_P2P_MEDIA && !nameRequired && admitted,
    roomSlug,
    identity,
    language,
    onLeaveRequest: leave,
    onKicked: handleKicked,
    retryToken,
    userId: access.uid,
    canModerate: access.canModerate,
    // The join gate decides: a student who enabled the mic there is heard
    // immediately instead of landing in a silent room.
    startMuted: !joinPrefs.micOn,
    startCameraOff: !joinPrefs.cameraOn,
    shareAudio,
    effects: mediaEffects,
  });
  const native = useJitsiNativeMeeting({
    enabled: IS_JITSI_NATIVE_MEDIA && !nameRequired && admitted,
    roomSlug,
    identity,
    language,
    onLeaveRequest: leave,
    onKicked: handleKicked,
    retryToken,
    userId: access.uid,
    canModerate: access.canModerate,
    recordingAllowed: recordingAccess.canRecord,
    startMuted: true,
    startCameraOff: !joinPrefs.cameraOn,
    effects: mediaEffects,
  });
  const local = useLocalMeeting({
    enabled: IS_DEMO_MEDIA && !nameRequired,
    roomSlug,
    identity,
    language,
    onLeaveRequest: leave,
  });
  const meeting = IS_DEMO_MEDIA
    ? local
    : IS_JITSI_NATIVE_MEDIA
      ? native
      : IS_P2P_MEDIA
        ? p2p
        : IS_LIVEKIT_MEDIA
          ? livekit
          : jitsi;

  const participantsRef = useRef(meeting.participants);
  participantsRef.current = meeting.participants;
  const recordingActive = IS_NATIVE_MEDIA ? localRecording : meeting.recording;

  // A data router lets us block browser Back during a live lesson instead of
  // silently dropping the call. Confirmation is always explicit — ESC only
  // closes the dialog, never the meeting.
  const isLiveMeeting = !nameRequired && (!IS_NATIVE_MEDIA || access.state === 'ready');
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isLiveMeeting &&
      !allowLeaveRef.current &&
      currentLocation.pathname !== nextLocation.pathname
  );
  useEffect(() => {
    if (blocker.state === 'blocked') setLeaveOpen(true);
  }, [blocker.state]);
  useEffect(() => {
    if (!isLiveMeeting) return;
    const warn = (event: BeforeUnloadEvent) => {
      // The automatic recovery has to be able to restart the page on its own;
      // a prompt here is what used to leave a stuck student stuck.
      if (selfHealInProgress()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isLiveMeeting]);

  const requestLeave = useCallback(() => {
    setPanel(null);
    setLeaveOpen(true);
  }, []);

  const confirmLeave = useCallback(
    (endForEveryone = false) => {
      setLeaveOpen(false);
      allowLeaveRef.current = true;
      const endAll = (
        meeting as {
          endMeetingForEveryone?: () => Promise<void> | void;
        }
      ).endMeetingForEveryone;
      if (endForEveryone && endAll) {
        void Promise.resolve(endAll()).catch(() => undefined);
      }
      closeDesktopPip();
      meeting.hangup();
    },
    [closeDesktopPip, meeting]
  );

  const handleJoin = useCallback(
    (name: string, preferences: JoinPreferences) => {
      saveJoinPreferences(preferences);
      setJoinPrefs(preferences);
      submitName(name);
    },
    [submitName]
  );

  const openShare = useCallback(() => {
    playSound('click');
    if (meeting.screenSharing) {
      void meeting.toggleShareScreen();
      return;
    }
    // From Android PiP the stock in-app dialog would be hidden behind the PiP
    // window. Hand control to the floating chip instead; it opens the same
    // system consent sheet and the lesson resumes sharing without a return.
    if (nativePipActive && bubbleSupported) {
      void showMeetingShareChip().then((shown) => {
        if (!shown) setShareDialogOpen(true);
      });
      return;
    }
    setShareDialogOpen(true);
  }, [bubbleSupported, meeting, nativePipActive]);

  const confirmShare = useCallback(() => {
    saveShareKeepCamera(shareKeepCamera);
    setShareDialogOpen(false);
    // Apply the choice before capture starts so the first shared frame already
    // matches what the student picked in the preflight dialog.
    if (shareKeepCamera !== meeting.cameraOn) meeting.toggleCamera();
    void meeting.toggleShareScreen();
  }, [meeting, shareKeepCamera]);

  // The computer uses a real Document PiP window outside the browser. It is
  // opened by an explicit toolbar click (the API requires a user gesture) and
  // never overlays the lesson itself. Android still owns its native PiP path.
  useEffect(() => {
    return () => {
      desktopPipRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (desktopPip && meeting.status !== 'joined') closeDesktopPip();
  }, [desktopPip, meeting.status, closeDesktopPip]);

  const p2pPermissions = IS_NATIVE_MEDIA
    ? (meeting as unknown as {
        grantPresenter: (id: string) => Promise<void>;
        revokePresenter: (id: string) => Promise<void>;
        revokeModerator: (id: string) => Promise<void>;
      })
    : undefined;
  const grantPresenter = p2pPermissions?.grantPresenter;
  const presenter = IS_NATIVE_MEDIA
    ? Boolean((meeting as unknown as { presenter: boolean }).presenter)
    : false;
  const canEditBoard = access.canModerate || presenter;
  // Chat moderation exists only in the P2P backend, so the controls stay hidden
  // in the other media modes instead of appearing as dead buttons.
  const mediaInterrupted =
    'mediaInterrupted' in meeting ? Boolean((meeting as { mediaInterrupted?: boolean }).mediaInterrupted) : false;
  const chatModeration = meeting as {
    deleteMessage?: (id: string) => Promise<void>;
    clearMessages?: () => Promise<void>;
    setChatHistoryVisible?: (visible: boolean) => Promise<void>;
    chatHistoryVisibleForStudents?: boolean;
  };
  const cameraPresentation = IS_NATIVE_MEDIA && needsCameraPresentation();
  const speakerActivity = useSpeakerActivity(
    meeting.participants,
    IS_NATIVE_MEDIA && meeting.status === 'joined'
  );

  // The phone PiP shows one person only: whoever is speaking, otherwise the
  // spotlighted student, otherwise the first remote camera in the room.
  const pipSpeaker = useMemo(() => {
    const roster = meeting.participants;
    if (!roster.length) return null;
    const byLevel = [...roster].sort(
      (a, b) => (speakerActivity.levels[b.id] ?? 0) - (speakerActivity.levels[a.id] ?? 0)
    )[0];
    const active = roster.find((person) => person.id === speakerActivity.activeId);
    const spotlight = (meeting as { spotlightUid?: string | null }).spotlightUid;
    const pinned = roster.find(
      (person) =>
        person.id === spotlight ||
        (person.isLocal && (spotlight === access.uid || spotlight === 'local'))
    );
    const remoteCamera = roster.find(
      (person) =>
        !person.isLocal &&
        person.cameraOn !== false &&
        Boolean(person.mediaStream?.getVideoTracks().length)
    );
    if (active && (speakerActivity.levels[active.id] ?? 0) > 0.02) return active;
    if (byLevel && (speakerActivity.levels[byLevel.id] ?? 0) > 0.02) return byLevel;
    if (pinned) return pinned;
    if (remoteCamera) return remoteCamera;
    return roster.find((person) => !person.isLocal) ?? roster[0];
  }, [meeting, speakerActivity, access.uid]);

  // Android: a live lesson can become a real mini meeting window when the
  // student goes Home or presses Back. The native side opens PiP before the
  // app loses focus; here we only keep its active state in sync.
  useEffect(() => {
    if (!nativeMiniSupported) return;
    void setNativeMeetingActive(meeting.status === 'joined');
    return () => {
      void setNativeMeetingActive(false);
    };
  }, [nativeMiniSupported, meeting.status]);

  useEffect(() => {
    if (!nativeMiniSupported) return;
    const handlePipChange = (event: Event) => {
      const active = Boolean((event as CustomEvent<{ active: boolean }>).detail?.active);
      setNativePipActive(active);
      document.documentElement.classList.toggle('sabeel-native-pip', active);
    };
    window.addEventListener('sabeel:native-pip', handlePipChange);
    return () => {
      window.removeEventListener('sabeel:native-pip', handlePipChange);
      document.documentElement.classList.remove('sabeel-native-pip');
    };
  }, [nativeMiniSupported]);

  // Track the Android lifecycle: locked screen / backgrounded app means the
  // meeting is no longer visible and the bubble may take over.
  useEffect(() => {
    const update = () => setAppHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pagehide', update);
    update();
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('pagehide', update);
    };
  }, []);

  // Android 14+ only allows a microphone foreground service to start while the
  // app is still in the foreground, so begin it on join — not on backgrounding.
  useEffect(() => {
    if (!bubbleSupported || meeting.status !== 'joined') {
      void stopMeetingBubble();
      return;
    }
    void startMeetingBubble(identity.displayName);
    return () => {
      void stopMeetingBubble();
    };
  }, [bubbleSupported, meeting.status, identity.displayName]);

  // The badge is an overlay layered on top of the keep-alive service. It is
  // only useful when the meeting screen is not in front of the student.
  useEffect(() => {
    if (!bubbleSupported || !bubbleEnabled || meeting.status !== 'joined' || !appHidden) {
      void hideMeetingBubble();
      return;
    }
    let cancelled = false;
    void showMeetingBubble(identity.displayName).then((shown) => {
      if (!cancelled) setBubblePermissionNeeded(!shown);
    });
    return () => {
      cancelled = true;
      void hideMeetingBubble();
    };
  }, [bubbleSupported, bubbleEnabled, meeting.status, appHidden, identity.displayName]);

  useEffect(() => {
    if (!bubbleSupported || meeting.status !== 'joined') return;
    const speaker = speakerActivity.activeId ? speakerActivity.activeName : null;
    void updateMeetingBubble(
      speaker ? `${speaker} · ${copy.speakingNow}` : identity.displayName,
      Boolean(speaker)
    );
  }, [
    bubbleSupported,
    meeting.status,
    speakerActivity.activeId,
    speakerActivity.activeName,
    identity.displayName,
    copy.speakingNow,
  ]);

  // Re-declare microphone/camera FGS types after a media state change.
  useEffect(() => {
    if (!bubbleSupported || meeting.status !== 'joined') return;
    void syncMeetingBubbleTypes();
  }, [bubbleSupported, meeting.status, meeting.micOn, meeting.cameraOn]);

  // Returning from Android's overlay settings re-checks permission and shows
  // the badge again if the lesson is still backgrounded.
  useEffect(() => {
    if (!bubbleSupported || !bubbleEnabled || meeting.status !== 'joined' || !appHidden) return;
    const retry = () => {
      void showMeetingBubble(identity.displayName).then((shown) =>
        setBubblePermissionNeeded(!shown)
      );
    };
    window.addEventListener('focus', retry);
    return () => {
      window.removeEventListener('focus', retry);
    };
  }, [bubbleSupported, bubbleEnabled, meeting.status, appHidden, identity.displayName]);

  // Floating share chip exists only while Android PiP is in front.
  useEffect(() => {
    if (!bubbleSupported || !nativePipActive || meeting.status !== 'joined') {
      void hideMeetingShareChip();
      return;
    }
    void showMeetingShareChip();
    return () => {
      void hideMeetingShareChip();
    };
  }, [bubbleSupported, nativePipActive, meeting.status]);

  useEffect(() => {
    void setMeetingShareChipState(Boolean(meeting.screenSharing));
  }, [bubbleSupported, meeting.screenSharing]);

  const board = useWhiteboard(
    roomSlug,
    collaboration,
    canEditBoard,
    access.canModerate,
    access.uid
  );

  // One overlay at a time. Chat/participants and the whiteboard are both full
  // sheets on a phone, so opening one must close the other.
  const openPanel = useCallback(
    (next: PanelName) => {
      setPanel(next);
      if (next && board.open) void board.toggleOpen();
    },
    [board.open, board.toggleOpen]
  );
  const toggleBoard = useCallback(() => {
    playSound('board');
    if (board.open) {
      void board.toggleOpen();
      return;
    }
    setPanel(null);
    void board.toggleOpen();
  }, [board.open, board.toggleOpen]);

  // A new waiting request pulls the teacher straight into the participants
  // panel, where the requests drawer is already sliding open.
  useEffect(() => {
    if (waitingAlerts.unseen > lastUnseenRef.current && access.canModerate) {
      openPanel('participants');
    }
    lastUnseenRef.current = waitingAlerts.unseen;
  }, [waitingAlerts.unseen, access.canModerate, openPanel]);

  const previousStatusRef = useRef(meeting.status);
  useEffect(() => {
    if (previousStatusRef.current !== 'joined' && meeting.status === 'joined') {
      playSound('join');
    }
    previousStatusRef.current = meeting.status;
  }, [meeting.status]);

  // Incoming chat and reactions get their own gentle cue. Your own send already
  // plays at the click, so it is deliberately skipped here.
  const lastMessageIdRef = useRef<string | null>(null);
  useEffect(() => {
    const newest = meeting.messages[meeting.messages.length - 1];
    if (!newest) return;
    if (lastMessageIdRef.current === null) {
      lastMessageIdRef.current = newest.id;
      return;
    }
    if (lastMessageIdRef.current === newest.id) return;
    lastMessageIdRef.current = newest.id;
    if (!newest.isLocal) playSound('message');
  }, [meeting.messages]);

  const knownReactionIdsRef = useRef<Set<string>>(new Set());
  const reactionsSeededRef = useRef(false);
  useEffect(() => {
    if (!collaboration) return;
    const current = reactions.reactions;
    if (!reactionsSeededRef.current) {
      current.forEach((reaction) => knownReactionIdsRef.current.add(reaction.id));
      reactionsSeededRef.current = true;
      return;
    }
    const fresh = current.filter((reaction) => !knownReactionIdsRef.current.has(reaction.id));
    current.forEach((reaction) => knownReactionIdsRef.current.add(reaction.id));
    if (fresh.some((reaction) => reaction.from !== access.uid)) playSound('reaction');
  }, [collaboration, reactions.reactions, access.uid]);

  const previousParticipantCountRef = useRef(meeting.participants.length);
  useEffect(() => {
    const count = meeting.participants.length;
    if (count < previousParticipantCountRef.current) playSound('leave');
    previousParticipantCountRef.current = count;
  }, [meeting.participants.length]);

  const toggleSound = useCallback(() => {
    waitingAlerts.setSoundEnabled(!waitingAlerts.soundEnabled);
  }, [waitingAlerts]);

  const flash = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2000);
  }, []);

  // A second tab of the same browser shares the anonymous identity and the
  // same microphone, so both sessions break. Ask for a single tab.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    setDuplicateTab(false);
    const channel = new BroadcastChannel(`sabeel-room-${roomSlug}`);
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; tabId?: string } | null;
      if (!data?.tabId || data.tabId === tabIdRef.current) return;
      if (data.type === 'ping') {
        channel.postMessage({ type: 'pong', tabId: tabIdRef.current });
        setDuplicateTab(true);
      } else if (data.type === 'pong') {
        setDuplicateTab(true);
      }
    };
    channel.postMessage({ type: 'ping', tabId: tabIdRef.current });
    return () => channel.close();
  }, [roomSlug]);

  // A link that is not tied to a registered room opens an empty, silent room.
  // Say it clearly instead of leaving the student waiting forever.
  useEffect(() => {
    if (!IS_NATIVE_MEDIA || isDemo || nameRequired) return;
    if (access.state === 'ready' && access.room === null) flash(copy.roomMissing);
  }, [access.state, access.room, isDemo, nameRequired, flash, copy.roomMissing]);

  // A muted student only needs a nudge when the teacher actually speaks.
  // speakerActivity publishes every ~90ms, so refs keep this to one short pill
  // per speaking burst (with a cooldown) instead of a permanent banner.
  useEffect(() => {
    if (!IS_NATIVE_MEDIA || meeting.status !== 'joined' || meeting.micOn) {
      lastSpeakingTeacherRef.current = null;
      return;
    }
    const id = speakerActivity.activeId;
    const level = id ? speakerActivity.levels[id] ?? 0 : 0;
    const teacher = id
      ? meeting.participants.find(
          (person) =>
            person.id === id &&
            !person.isLocal &&
            (person.isModerator ||
              person.role === 'teacher' ||
              person.role === 'moderator')
        )
      : undefined;
    if (!teacher || level <= 0.035) {
      lastSpeakingTeacherRef.current = null;
      return;
    }
    if (lastSpeakingTeacherRef.current === id) return;
    lastSpeakingTeacherRef.current = id;
    const now = Date.now();
    if (now - lastMicReminderAtRef.current < 15_000) return;
    lastMicReminderAtRef.current = now;
    setMicReminder(copy.micTeacherSpeaking);
    window.clearTimeout(micReminderTimerRef.current);
    micReminderTimerRef.current = window.setTimeout(() => setMicReminder(''), 2600);
  }, [
    IS_NATIVE_MEDIA,
    copy.micTeacherSpeaking,
    meeting.micOn,
    meeting.participants,
    meeting.status,
    speakerActivity.activeId,
    speakerActivity.levels,
  ]);

  const toggleLocalRecording = useCallback(async () => {
    if (!isLocalRecordingSupported()) throw new Error(copy.recordingUnsupported);
    if (localRecording) {
      await stopLocalRecording();
      setLocalRecording(false);
      return;
    }
    startLocalRecording(identity.roomTitle || roomSlug, () => participantsRef.current);
    setLocalRecording(true);
  }, [copy.recordingUnsupported, identity.roomTitle, localRecording, roomSlug]);

  // A newly approved recorder needs a fresh JaaS token with the recording
  // feature enabled. Reconnect once so the approval takes effect immediately.
  useEffect(() => {
    const wasGranted = recordingGrantRef.current;
    recordingGrantRef.current = recordingAccess.granted;
    if (!recordingAccess.granted || wasGranted || meeting.status !== 'joined') return;
    flash(copy.recordingEnabledNow);
    setRetryToken((value) => value + 1);
  }, [recordingAccess.granted, meeting.status, copy.recordingEnabledNow, flash]);

  // Clicking outside a sheet closes it. Check the pointer target itself — on
  // the first tap of a chat input the field is not focused yet, so inspecting
  // document.activeElement here used to close the sheet before typing began.
  const closePanelFromOutside = useCallback((event: ReactPointerEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('aside')) return;
    setPanel(null);
  }, []);

  // Never report success before Firestore has actually accepted the write.
  // Moderation actions close their panel so the next student is not hidden
  // behind a sheet that stayed open after the previous decision.
  const runAction = useCallback(
    (
      task: () => void | Promise<unknown>,
      successSound: SoundName = 'click',
      closePanel = false,
      actionKey?: string
    ) => {
      // Fast double-taps must not queue two Firestore writes for the same
      // student (two kicks, two moderator grants, ...).
      if (actionKey && pendingActionsRef.current.has(actionKey)) return;
      if (actionKey) pendingActionsRef.current.add(actionKey);
      const release = () => {
        if (actionKey) pendingActionsRef.current.delete(actionKey);
      };
      const done = () => {
        release();
        flash(copy.actionDone);
        playSound(successSound);
        if (closePanel) setPanel(null);
      };
      const failed = () => {
        release();
        flash(copy.actionFailed);
        playSound('error');
      };
      try {
        const result = task();
        if (result && typeof result.then === 'function') {
          result.then(done).catch(failed);
        } else {
          done();
        }
      } catch {
        failed();
      }
    },
    [copy.actionDone, copy.actionFailed, flash]
  );

  // One ordered ESC handler. Toolbar dropdowns handle ESC earlier in the
  // capture phase and stop propagation; the leave dialog owns ESC while open.
  // ESC never calls leave() — leaving always needs an explicit confirmation.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      if (leaveOpen) return;
      if (shareDialogOpen) {
        event.preventDefault();
        setShareDialogOpen(false);
        return;
      }
      if (panel) {
        event.preventDefault();
        setPanel(null);
        return;
      }
      if (document.fullscreenElement) {
        event.preventDefault();
        void document.exitFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [leaveOpen, shareDialogOpen, panel]);

  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(toastTimerRef.current);
      window.clearTimeout(micReminderTimerRef.current);
      void stopLocalRecording().catch(() => undefined);
      if (document.fullscreenElement) void document.exitFullscreen();
    },
    []
  );

  const copyLink = async () => {
    const url = getInviteUrl(roomSlug);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement('textarea');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      input.remove();
    }
    setCopied(true);
    playSound('click');
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2200);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void shellRef.current?.requestFullscreen?.();
    }
  };

  if (nameRequired) {
    return (
      <JoinGate
        language={language}
        roomSlug={roomSlug}
        initialPrefs={joinPrefs}
        mirror={mediaEffects.mirrorCamera}
        onSubmit={handleJoin}
      />
    );
  }

  if (IS_NATIVE_MEDIA && access.state !== 'ready') {
    return (
      <WaitingRoom
        language={language}
        name={identity.displayName}
        roomTitle={access.room?.title || identity.roomTitle}
        rejected={access.state === 'rejected' || (access.state === 'denied' && !access.error)}
        title={
          access.state === 'denied' && access.error ? copy.entryErrorTitle : undefined
        }
        hint={
          access.state === 'denied' && access.error ? copy.entryErrorHint : undefined
        }
        requestedAt={access.me?.requestedAt}
        error={
          access.error ||
          (access.state === 'denied'
            ? access.isLocked
              ? copy.roomLocked
              : copy.roomTaken
            : null)
        }
        onCancel={() => {
          void access.cancelRequest();
          leave();
        }}
        onRetry={() => void access.retryEntry()}
      />
    );
  }

  // While Android PiP is visible the window is a few centimetres wide. Render
  // a purpose-built surface instead of squeezing the entire toolbar into it.
  if (nativePipActive && meeting.status === 'joined') {
    return (
      <PhonePipMeeting
        language={language}
        participants={meeting.participants}
        speaker={pipSpeaker}
        micOn={meeting.micOn}
        cameraOn={meeting.cameraOn}
        onToggleMic={() => meeting.toggleMic()}
        onToggleCamera={() => meeting.toggleCamera()}
        onEnd={() => confirmLeave(false)}
        mirrorCamera={mediaEffects.mirrorCamera}
      />
    );
  }

  return (
    <div
      ref={shellRef}
      className="flex h-dvh flex-col overflow-hidden bg-[var(--meet-canvas)] text-[var(--meet-text)]"
    >
      <MeetHeader
        language={language}
        roomTitle={access.room?.title || identity.roomTitle}
        participantCount={meeting.participants.length}
        copied={copied}
        recording={recordingActive}
        darkMode={theme === 'dark'}
        onToggleTheme={() => {
          playSound('click');
          toggleTheme();
        }}
        onCopy={() => void copyLink()}
        onLeave={requestLeave}
      />

      {duplicateTab && (
        <div className="sabeel-fade-in mx-3 mt-2 flex flex-wrap items-center justify-center gap-2 rounded-[12px] border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-center text-[10px] font-semibold text-amber-300">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{copy.duplicateTab}</span>
          <button
            type="button"
            onClick={() => setDuplicateTab(false)}
            className="rounded-lg bg-amber-400/20 px-2.5 py-1 font-bold cursor-pointer hover:bg-amber-400/30"
          >
            {copy.dismiss}
          </button>
        </div>
      )}

      {IS_JITSI_NATIVE_MEDIA &&
        meeting.status === 'joined' &&
        (native.connectionState === 'reconnecting' ||
          native.connectionState === 'disconnected' ||
          native.connectionState === 'connecting') && (
          <div className="sabeel-fade-in mx-3 mt-2 flex flex-wrap items-center justify-center gap-2 rounded-[12px] border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-center text-[10px] font-semibold text-amber-300">
            <Activity className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
            <span>
              {native.connectionState === 'disconnected'
                ? copy.connectionLost
                : copy.weakConnection}
            </span>
            <button
              type="button"
              onClick={() => {
                playSound('click');
                setRetryToken((value) => value + 1);
              }}
              className="rounded-lg bg-amber-400/20 px-2.5 py-1 font-bold cursor-pointer hover:bg-amber-400/30"
            >
              {copy.reconnect}
            </button>
          </div>
        )}

      {access.canModerate && access.isLocked && meeting.status === 'joined' && (
        <div className="sabeel-fade-in mx-3 mt-2 flex flex-wrap items-center justify-center gap-2 rounded-[12px] border border-red-400/30 bg-red-500/10 px-3 py-1.5 text-center text-[10px] font-semibold text-red-300">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{copy.roomLockedNotice}</span>
          <button
            type="button"
            onClick={() => runAction(() => access.setRoomLock(false))}
            className="rounded-lg bg-red-500/20 px-2.5 py-1 font-bold cursor-pointer hover:bg-red-500/30"
          >
            {copy.unlockRoom}
          </button>
        </div>
      )}

      {bubbleSupported && bubblePermissionNeeded && meeting.status === 'joined' && (
        <div className="sabeel-fade-in mx-3 mt-2 flex flex-wrap items-center justify-center gap-2 rounded-[12px] border border-[var(--meet-accent-line)] bg-[#8FD3FF]/[0.06] px-3 py-1.5 text-center text-[10px] font-semibold text-[var(--meet-accent-text)]">
          <PictureInPicture2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{copy.bubblePermission}</span>
          <button
            type="button"
            title={copy.grantPermission}
            onClick={() => {
              playSound('click');
              void requestOverlayPermission().then(() =>
                showMeetingBubble(identity.displayName).then((shown) =>
                  setBubblePermissionNeeded(!shown)
                )
              );
            }}
            className="rounded-md bg-[var(--meet-text)] px-2.5 py-1 font-semibold text-[var(--meet-surface)] hover:opacity-90 cursor-pointer"
          >
            {copy.grantPermission}
          </button>
        </div>
      )}

      {mediaInterrupted && meeting.status === 'joined' && !desktopPip && (
        <div className="sabeel-fade-in mx-3 mt-2 flex flex-wrap items-center justify-center gap-2 rounded-[12px] border border-[var(--meet-accent-line)] bg-[#8FD3FF]/[0.08] px-3 py-2 text-center text-[10px] font-semibold text-[var(--meet-accent-text)]">
          <span>{copy.mediaInterrupted}</span>
          <button
            type="button"
            onClick={() => (meeting as { retryMedia?: () => void }).retryMedia?.()}
            className="rounded-md bg-[var(--meet-text)] px-2.5 py-1 font-semibold text-[var(--meet-surface)] hover:opacity-90 cursor-pointer"
          >
            {copy.resumeMedia}
          </button>
        </div>
      )}

      {desktopPip && meeting.status === 'joined' && (
        <MiniMeeting
          target={desktopPip.root}
          language={language}
          participants={meeting.participants}
          micOn={meeting.micOn}
          cameraOn={meeting.cameraOn}
          screenSharing={meeting.screenSharing}
          speakerActivity={speakerActivity}
          onToggleMic={() => meeting.toggleMic()}
          onToggleCamera={() => meeting.toggleCamera()}
          onToggleShare={openShare}
          onToggleChat={() => openPanel(panel === 'chat' ? null : 'chat')}
          onToggleParticipants={() =>
            openPanel(panel === 'participants' ? null : 'participants')
          }
          onLeave={() => meeting.hangup()}
          onClose={closeDesktopPip}
          showAwayStatus={access.canModerate}
          mirrorCamera={mediaEffects.mirrorCamera}
        />
      )}

      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1 bg-[var(--meet-canvas)]">
          {/* Jitsi, when selected, renders ONLY its video surface inside this container. */}
          {!IS_DEMO_MEDIA && !IS_LIVEKIT_MEDIA && !IS_NATIVE_MEDIA && (
            <div ref={meeting.containerRef} className="absolute inset-0 z-0" />
          )}

          {IS_DEMO_MEDIA && meeting.status === 'joined' && (
            <DemoStage
              language={language}
              identity={identity}
              participants={meeting.participants}
              micOn={meeting.micOn}
              cameraOn={meeting.cameraOn}
              screenSharing={meeting.screenSharing}
              handRaised={meeting.handRaised}
              recording={recordingActive}
              mirrorCamera={mediaEffects.mirrorCamera}
            />
          )}

          {IS_LIVEKIT_MEDIA && meeting.status === 'joined' && (
            <LiveKitStage
              language={language}
              identity={identity}
              localRole={meeting.effectiveRole}
              participants={meeting.participants}
              micOn={meeting.micOn}
              cameraOn={meeting.cameraOn}
              screenSharing={meeting.screenSharing}
              handRaised={meeting.handRaised}
              recording={recordingActive}
              mirrorCamera={mediaEffects.mirrorCamera}
            />
          )}

          {IS_NATIVE_MEDIA && meeting.status === 'joined' && (
            <P2PStage
              language={language}
              identity={identity}
              participants={meeting.participants}
              micOn={meeting.micOn}
              cameraOn={meeting.cameraOn}
              screenSharing={meeting.screenSharing}
              presentationSource={(meeting as { presentationSource?: 'screen' | 'camera' | null }).presentationSource}
              presentationNotice={(meeting as { presentationNotice?: string | null }).presentationNotice}
              handRaised={meeting.handRaised}
              presenter={'presenter' in meeting ? Boolean(meeting.presenter) : false}
              mediaError={(meeting as { mediaError?: string | null }).mediaError}
              peerConnected={Boolean((meeting as { peerConnected?: boolean }).peerConnected)}
              connectionTrouble={Boolean(
                (meeting as { connectionTrouble?: boolean }).connectionTrouble
              )}
              turnConfigured={
                (meeting as { turnConfigured?: boolean }).turnConfigured
              }
              isModerator={access.canModerate}
              speakerActivity={speakerActivity}
              spotlightUid={
                (meeting as { spotlightUid?: string | null }).spotlightUid ?? null
              }
              localUid={access.uid ?? undefined}
              onSpotlight={
                access.canModerate && 'setSpotlight' in meeting
                  ? (id) => {
                      playSound('click');
                      void (
                        meeting as {
                          setSpotlight: (id: string | null) => Promise<void>;
                        }
                      )
                        .setSpotlight(id)
                        .catch(() => flash(copy.actionFailed));
                    }
                  : undefined
              }
              onRetryMedia={(meeting as { requestMedia?: () => void }).requestMedia}
              showAwayStatus={access.canModerate}
              mirrorCamera={mediaEffects.mirrorCamera}
            />
          )}

          <MicGuidance
            language={language}
            visible={IS_NATIVE_MEDIA && meeting.status === 'joined'}
            micOn={meeting.micOn}
            micBusy={Boolean((meeting as { micBusy?: boolean }).micBusy)}
            micError={(meeting as { micError?: string | null }).micError ?? null}
            mutedByTeacher={Boolean((meeting as { mutedByTeacher?: boolean }).mutedByTeacher)}
            onUnmute={() => void meeting.toggleMic()}
          />

          {collaboration && <ReactionLayer reactions={reactions.reactions} />}

          {collaboration && board.open && (
            <WhiteboardPanel
              language={language}
              displayName={identity.displayName}
              strokes={board.strokes}
              canEdit={canEditBoard}
              canClear={access.canModerate}
              onAddStroke={board.addStroke}
              onUndo={board.undo}
              onClear={() => void board.clear()}
              onClose={toggleBoard}
            />
          )}

          {meeting.status !== 'joined' && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-[var(--meet-canvas)]">
              <div className="max-w-sm px-6 text-center">
                <MeetBrand />
                {meeting.error ? (
                  <>
                    <p className="mt-6 text-sm font-semibold text-red-300">
                      {copy.joinError}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--meet-muted)]" role="alert">
                      {meeting.error}
                    </p>
                    <p className="mx-auto mt-2 max-w-[18rem] text-[11px] leading-relaxed text-[var(--meet-faint)]">
                      {copy.joinErrorHint}
                    </p>
                    <button
                      type="button"
                      onClick={() => setRetryToken((value) => value + 1)}
                      className="mx-auto mt-5 flex items-center gap-2 rounded-[10px] bg-[var(--meet-text)] px-4 py-2.5 text-xs font-semibold text-[var(--meet-surface)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {copy.retry}
                    </button>
                  </>
                ) : (
                  <>
                    <Loader2 className="mx-auto mt-7 h-6 w-6 animate-spin text-[var(--meet-accent-text)]" />
                    <p className="mt-3 text-xs text-[var(--meet-muted)]">
                      {IS_DEMO_MEDIA ? copy.demoConnecting : copy.connecting}
                    </p>
                    <p dir="ltr" className="mt-1 text-[10px] text-[var(--meet-faint)]">
                      {meeting.roomName}
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          {toast && (
            <div
              role="status"
              className="sabeel-slide-up pointer-events-none absolute inset-x-4 bottom-4 z-30 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-full border border-[var(--meet-accent-line)] bg-[var(--meet-float)] px-4 py-2 text-center text-[11px] font-semibold text-[var(--meet-accent-text)] shadow-xl"
            >
              {toast}
            </div>
          )}

          {micReminder && (
            <div
              role="status"
              aria-live="polite"
              className="sabeel-slide-up pointer-events-none absolute inset-x-4 bottom-[76px] z-30 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-full border border-amber-300/40 bg-[#121212]/95 px-3 py-1.5 text-center text-[11px] font-semibold text-amber-100 shadow-xl"
            >
              {micReminder}
            </div>
          )}
        </div>

        <AnimatePresence>
          {panel && (
            <motion.div
              key="meeting-panel-layer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onPointerDown={closePanelFromOutside}
              className="absolute inset-0 z-20 bg-black/50 sm:bg-transparent"
            >
              <motion.div
                initial={{ opacity: 0, x: 24, scale: 0.98 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 16, scale: 0.98 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
                className="absolute inset-x-0 bottom-0 flex h-[78%] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[var(--meet-line)] shadow-2xl sm:inset-y-0 sm:end-0 sm:start-auto sm:h-full sm:w-[320px] sm:rounded-none sm:border-t-0 lg:w-[340px]"
              >
                {panel === 'chat' ? (
                  <ChatPanel
                    language={language}
                    messages={meeting.messages}
                    onSend={(text) => {
                      playSound('message');
                      return meeting.sendMessage(text);
                    }}
                    onClose={() => setPanel(null)}
                    canModerate={access.canModerate}
                    onDeleteMessage={chatModeration.deleteMessage}
                    onClearChat={chatModeration.clearMessages}
                    historyVisibleForStudents={chatModeration.chatHistoryVisibleForStudents !== false}
                    onToggleHistoryVisibility={chatModeration.setChatHistoryVisible}
                  />
                ) : (
                  <ParticipantsPanel
                    language={language}
                    participants={meeting.participants}
                    role={meeting.effectiveRole}
                    canModerate={access.canModerate}
                    entries={access.queue}
                    onApprove={(id) =>
                      runAction(() => access.approve(id), 'approve', true, `approve:${id}`)
                    }
                    onReject={(id) =>
                      runAction(() => access.reject(id), 'click', true, `reject:${id}`)
                    }
                    onAdmitAll={() => runAction(() => access.admitAll())}
                    roomLocked={access.isLocked}
                    onToggleLock={() => runAction(() => access.setRoomLock(!access.isLocked))}
                    onClose={() => setPanel(null)}
                    onKick={(id) =>
                      runAction(() => meeting.kickParticipant(id), 'kick', true, `kick:${id}`)
                    }
                    onGrantModerator={(id) =>
                      runAction(() => meeting.grantModerator(id), 'approve', true, `grantMod:${id}`)
                    }
                    onGrantPresenter={
                      grantPresenter
                        ? (id) =>
                            runAction(() => grantPresenter(id), 'approve', true, `grantPres:${id}`)
                        : undefined
                    }
                    onRevokePresenter={
                      p2pPermissions
                        ? (id) =>
                            runAction(
                              () => p2pPermissions.revokePresenter(id),
                              'click',
                              true,
                              `revokePres:${id}`
                            )
                        : undefined
                    }
                    onRevokeModerator={
                      p2pPermissions
                        ? (id) =>
                            runAction(
                              () => p2pPermissions.revokeModerator(id),
                              'click',
                              true,
                              `revokeMod:${id}`
                            )
                        : undefined
                    }
                    canManageRecording={access.isAdmin}
                    recordingApprovals={recordingAccess.grants}
                    onApproveRecording={(id) =>
                      runAction(
                        () => recordingAccess.approve(id),
                        'approve',
                        false,
                        `grantRec:${id}`
                      )
                    }
                    onRevokeRecording={(id) =>
                      runAction(
                        () => recordingAccess.revoke(id),
                        'click',
                        false,
                        `revokeRec:${id}`
                      )
                    }
                  />
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <footer className="sabeel-safe-bottom border-t border-[var(--meet-line)] bg-[var(--meet-surface)]">
        <MeetToolbar
          language={language}
          role={meeting.effectiveRole}
          micOn={meeting.micOn}
          micBusy={(meeting as { micBusy?: boolean }).micBusy}
          cameraOn={meeting.cameraOn}
          screenSharing={meeting.screenSharing}
          handRaised={meeting.handRaised}
          recording={recordingActive}
          recordingEnabled={meeting.recordingEnabled}
          presenter={'presenter' in meeting ? Boolean(meeting.presenter) : false}
          canShare={
            !IS_NATIVE_MEDIA || ('presenter' in meeting && Boolean(meeting.presenter))
          }
          cameraPresentation={cameraPresentation}
          presentationSource={(meeting as { presentationSource?: 'screen' | 'camera' | null }).presentationSource}
          chatOpen={panel === 'chat'}
          participantsOpen={panel === 'participants'}
          isFullscreen={isFullscreen}
          pipSupported={DESKTOP_PIP_SUPPORTED && !nativeMiniSupported}
          pipOpen={Boolean(desktopPip)}
          onTogglePip={toggleDesktopPip}
          collaboration={collaboration}
          canModerate={access.canModerate}
          pendingCount={access.queue.length}
          roomLocked={access.isLocked}
          onToggleLock={() =>
            runAction(() =>
              access.setRoomLock(!access.isLocked).then(() => {
                flash(access.isLocked ? copy.roomUnlocked : copy.roomLockedNotice);
              })
            )
          }
          boardOpen={board.open}
          soundEnabled={waitingAlerts.soundEnabled}
          onToggleSound={toggleSound}
          onToggleBoard={toggleBoard}
          onReaction={(emoji) => {
            playSound('reaction');
            void reactions.send(emoji);
          }}
          onToggleMic={() => {
            playSound('click');
            meeting.toggleMic();
          }}
          onToggleCamera={() => {
            playSound('click');
            meeting.toggleCamera();
          }}
          onToggleShare={openShare}
          onToggleHand={() => {
            playSound('hand');
            meeting.toggleHand();
          }}
          onToggleChat={() => {
            playSound('click');
            openPanel(panel === 'chat' ? null : 'chat');
          }}
          onToggleParticipants={() => {
            playSound('click');
            openPanel(panel === 'participants' ? null : 'participants');
          }}
          onToggleRecording={() => {
            playSound('click');
            if (!meeting.recordingEnabled) {
              flash(copy.recordingDenied);
              return;
            }
            const wasRecording = recordingActive;
            const action = IS_NATIVE_MEDIA
              ? toggleLocalRecording()
              : Promise.resolve(meeting.toggleRecording());
            void action
              .then(() => flash(
                IS_NATIVE_MEDIA && !wasRecording
                  ? copy.recordingSaved
                  : wasRecording
                    ? copy.recordingStopped
                    : copy.recordingStarted
              ))
              .catch((error: unknown) => flash(
                error instanceof Error && error.message
                  ? error.message
                  : copy.recordingUnsupported
              ));
          }}
          onMuteAll={() => runAction(() => meeting.muteAll())}
          onUnmuteAll={
            'unmuteAll' in meeting
              ? () => runAction(() => meeting.unmuteAll())
              : undefined
          }
          onCameraOnAll={
            'cameraOnAll' in meeting
              ? () => runAction(() => meeting.cameraOnAll())
              : undefined
          }
          shareAudio={shareAudio}
          onToggleShareAudio={
            access.canModerate
              ? () => {
                  const next = !shareAudio;
                  setShareAudio(next);
                  (
                    meeting as { setShareAudio?: (value: boolean) => void }
                  ).setShareAudio?.(next);
                  flash(next ? copy.soundOn : copy.soundOff);
                }
              : undefined
          }
          onModerate={() => {
            playSound('click');
            openPanel('participants');
          }}
          onFullscreen={() => {
            playSound('click');
            toggleFullscreen();
          }}
          onLeave={() => {
            playSound('leave');
            requestLeave();
          }}
        />
      </footer>

      <Modal
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title={copy.leaveTitle}
        description={copy.leaveDescription}
        maxWidthClass="max-w-sm"
      >
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => confirmLeave(false)}
            className="w-full rounded-[10px] bg-[var(--meet-text)] px-4 py-2.5 text-[13px] font-semibold text-[var(--meet-surface)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] cursor-pointer"
          >
            {copy.leave}
          </button>
          {access.canModerate && (
            <button
              type="button"
              onClick={() => confirmLeave(true)}
              className="w-full rounded-[12px] border border-red-400/40 bg-red-500/10 px-4 py-2.5 text-sm font-bold text-red-200 hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 cursor-pointer"
            >
              {copy.endForEveryone}
            </button>
          )}
          <button
            type="button"
            onClick={() => setLeaveOpen(false)}
            className="w-full rounded-[12px] border border-[var(--meet-line)] px-4 py-2.5 text-sm font-semibold text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] cursor-pointer"
          >
            {copy.stay}
          </button>
        </div>
      </Modal>

      <Modal
        open={shareDialogOpen}
        onClose={() => setShareDialogOpen(false)}
        title={copy.shareSetup}
        description={copy.shareKeepCameraHint}
        maxWidthClass="max-w-sm"
      >
        <div className="flex flex-col gap-3">
          <button
            type="button"
            aria-pressed={shareKeepCamera}
            onClick={() => {
              playSound('click');
              setShareKeepCamera((value) => !value);
            }}
            className={`sabeel-tap flex min-h-[56px] items-center gap-3 rounded-[12px] border px-3 text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] ${
              shareKeepCamera
                ? 'border-[var(--meet-accent-line)] bg-[var(--meet-accent-wash)]'
                : 'border-[var(--meet-line)] bg-[var(--meet-hover)]'
            }`}
          >
            <span
              className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${
                shareKeepCamera
                  ? 'border-[var(--meet-accent-text)] bg-[#8FD3FF] text-[#121212]'
                  : 'border-[var(--meet-line-strong)] text-transparent'
              }`}
            >
              ✓
            </span>
            <span className="text-sm font-bold text-[var(--meet-text)]">{copy.shareKeepCamera}</span>
          </button>
          <button
            type="button"
            onClick={confirmShare}
            className="w-full rounded-[10px] bg-[var(--meet-text)] px-4 py-2.5 text-[13px] font-semibold text-[var(--meet-surface)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] cursor-pointer"
          >
            {copy.startSharing}
          </button>
          <button
            type="button"
            onClick={() => setShareDialogOpen(false)}
            className="w-full rounded-[12px] border border-[var(--meet-line)] px-4 py-2.5 text-sm font-semibold text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] cursor-pointer"
          >
            {copy.cancel}
          </button>
        </div>
      </Modal>
    </div>
  );
}
