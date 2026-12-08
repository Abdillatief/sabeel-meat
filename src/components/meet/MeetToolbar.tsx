import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  BellOff,
  BellRing,
  Hand,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  PenLine,
  PhoneOff,
  PictureInPicture2,
  Presentation,
  Radio,
  Unlock,
  Smile,
  UserX,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LanguageCode, MeetingRole } from '../../services/jitsi/types';
import {
  applyAudioOutput,
  canPickAudioOutput,
  canSelectAudioOutput,
  listAudioOutputs,
  loadOutputPreference,
  promptAudioOutput,
  type AudioOutput,
} from '../../services/audioOutput';
import { DownloadAppButton } from '../ui/DownloadAppButton';
import { MEET_COPY } from './copy';

interface ToolButtonProps {
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp?: () => void;
  onPointerLeave?: () => void;
  onPointerCancel?: () => void;
  children: ReactNode;
}

function ToolButton({
  label,
  onClick,
  active,
  danger,
  disabled,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
  onPointerCancel,
  children,
}: ToolButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave}
      onPointerCancel={onPointerCancel}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`sabeel-tap grid h-10 w-10 place-items-center rounded-[10px] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] cursor-pointer disabled:cursor-wait disabled:opacity-60 ${
        danger
          ? 'border-red-300/60 bg-red-500/10 text-red-600 hover:bg-red-500/20 dark:text-red-300'
          : active
            ? 'border-[var(--meet-line-strong)] bg-[var(--meet-surface-2)] text-[var(--meet-text)]'
            : 'border-[var(--meet-line)] bg-[var(--meet-surface)] text-[var(--meet-muted)] hover:border-[var(--meet-line-strong)] hover:text-[var(--meet-text)]'
      }`}
    >
      {children}
    </button>
  );
}

interface MenuButtonProps {
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  badge?: number;
  wide?: boolean;
  children: ReactNode;
}

/**
 * Where the lesson sound comes out. The loudspeaker is the default; a student
 * with wired earphones or a paired Bluetooth headset can move it here without
 * leaving the lesson. Hidden when the browser cannot route audio outputs.
 */
function AudioOutputRow({ language }: { language: LanguageCode }) {
  const copy = MEET_COPY[language];
  const [devices, setDevices] = useState<AudioOutput[]>([]);
  const [value, setValue] = useState(() => loadOutputPreference());

  useEffect(() => {
    if (!canPickAudioOutput()) return;
    let alive = true;
    const load = () => {
      void listAudioOutputs().then((rows) => {
        if (alive) setDevices(rows);
      });
    };
    load();
    // A headset plugged in or paired during the lesson shows up immediately.
    const media = navigator.mediaDevices;
    media?.addEventListener?.('devicechange', load);
    return () => {
      alive = false;
      media?.removeEventListener?.('devicechange', load);
    };
  }, []);

  const choices = devices.filter((device) => device.deviceId && device.deviceId !== 'default');
  // Android lists almost nothing here; its system picker is the way to reach
  // the earpiece or a paired Bluetooth headset.
  const systemPicker = canSelectAudioOutput();
  if (!systemPicker && (!canPickAudioOutput() || choices.length === 0)) return null;

  return (
    <div className="col-span-2 flex items-center gap-2 rounded-[8px] px-2.5 py-1.5">
      <span className="grid h-5 w-5 shrink-0 place-items-center text-[var(--meet-muted)]">
        <Volume2 className="h-4 w-4" />
      </span>
      {choices.length > 0 && (
        <>
          <label htmlFor="meet-audio-output" className="sr-only">
            {copy.audioOutput}
          </label>
          <select
            id="meet-audio-output"
            value={value}
            title={copy.audioOutputHint}
            aria-label={copy.audioOutput}
            onChange={(event) => {
              const next = event.target.value;
              setValue(next);
              void applyAudioOutput(next);
            }}
            className="min-w-0 flex-1 cursor-pointer rounded-[6px] border border-[var(--meet-line)] bg-[var(--meet-surface-2)] px-1.5 py-1 text-[11px] font-medium text-[var(--meet-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)]"
          >
            <option value="default">{copy.audioOutputDefault}</option>
            {choices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label}
              </option>
            ))}
          </select>
        </>
      )}
      {systemPicker && (
        <button
          type="button"
          title={copy.audioOutputHint}
          aria-label={copy.audioOutputChoose}
          onClick={() => {
            void promptAudioOutput().then((picked) => {
              if (!picked) return;
              setValue(picked.deviceId);
              void applyAudioOutput(picked.deviceId);
            });
          }}
          className="min-w-0 flex-1 cursor-pointer truncate rounded-[6px] border border-[var(--meet-line)] bg-[var(--meet-surface-2)] px-2 py-1 text-[11px] font-medium text-[var(--meet-text)] hover:bg-[var(--meet-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)]"
        >
          {copy.audioOutputChoose}
        </button>
      )}
    </div>
  );
}

/** Labelled menu row — always shows its feature name, never a mystery icon. */
function MenuButton({ label, onClick, active, danger, badge, wide, children }: MenuButtonProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`relative flex items-center gap-2 rounded-[8px] border px-2.5 py-2 text-start text-[12px] font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] ${
        wide ? 'col-span-2 justify-center' : ''
      } ${
        danger
          ? 'border-transparent bg-transparent text-red-600 hover:bg-red-500/10 dark:text-red-300'
          : active
            ? 'border-[var(--meet-line-strong)] bg-[var(--meet-surface-2)] text-[var(--meet-text)]'
            : 'border-transparent text-[var(--meet-muted)] hover:bg-[var(--meet-surface-2)] hover:text-[var(--meet-text)]'
      }`}
    >
      <span className="grid h-5 w-5 shrink-0 place-items-center">{children}</span>
      <span className="flex-1 truncate">{label}</span>
      {Boolean(badge && badge > 0) && (
        <span className="sabeel-badge-pop grid h-4 min-w-4 place-items-center rounded-full bg-[#8FD3FF] px-1 text-[9px] font-bold text-[#121212]">
          {badge}
        </span>
      )}
    </button>
  );
}

interface MeetToolbarProps {
  language: LanguageCode;
  role: MeetingRole;
  micOn: boolean;
  micBusy?: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  recording: boolean;
  recordingEnabled: boolean;
  presenter?: boolean;
  /** In P2P mode only the granted presenter may share their screen. */
  canShare?: boolean;
  /** True on devices where the camera is the presentation source. */
  cameraPresentation?: boolean;
  presentationSource?: 'screen' | 'camera' | null;
  chatOpen: boolean;
  participantsOpen: boolean;
  isFullscreen: boolean;
  /** Document PiP: a real window outside the browser, desktop only. */
  pipSupported?: boolean;
  pipOpen?: boolean;
  onTogglePip?: () => void;
  collaboration?: boolean;
  canModerate?: boolean;
  pendingCount?: number;
  roomLocked?: boolean;
  onToggleLock?: () => void;
  boardOpen?: boolean;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onToggleBoard?: () => void;
  onReaction?: (emoji: string) => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleShare: () => void;
  onToggleHand: () => void;
  onToggleChat: () => void;
  onToggleParticipants: () => void;
  onToggleRecording: () => void;
  onMuteAll: () => void;
  onUnmuteAll?: () => void;
  onCameraOnAll?: () => void;
  /** Include tab/system audio with the screen share when the browser allows. */
  shareAudio?: boolean;
  onToggleShareAudio?: () => void;
  onModerate: () => void;
  onFullscreen: () => void;
  onLeave: () => void;
}

/** The only control surface in the room — no third-party toolbar is used. */
export function MeetToolbar(props: MeetToolbarProps) {
  const copy = MEET_COPY[props.language];
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const reactionsRef = useRef<HTMLDivElement | null>(null);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const emojis = [
    { emoji: '👏', ar: 'تصفيق', en: 'Applause' },
    { emoji: '❤️', ar: 'قلب', en: 'Heart' },
    { emoji: '😂', ar: 'ضحك', en: 'Laugh' },
    { emoji: '😮', ar: 'دهشة', en: 'Wow' },
    { emoji: '🎉', ar: 'احتفال', en: 'Celebrate' },
    { emoji: '👍', ar: 'إعجاب', en: 'Like' },
    { emoji: '🤔', ar: 'تفكير', en: 'Thinking' },
    { emoji: '✋', ar: 'رفع اليد', en: 'Raise hand' },
  ];
  const cameraPresentation = Boolean(props.cameraPresentation || props.presentationSource === 'camera');
  const shareLabel = props.presenter
    ? props.screenSharing
      ? cameraPresentation
        ? copy.stopPresentingCamera
        : copy.stopPresenting
      : cameraPresentation
        ? copy.presentCamera
        : copy.present
    : props.screenSharing
      ? cameraPresentation
        ? copy.stopShareCamera
        : copy.stopShare
      : cameraPresentation
        ? copy.shareCamera
        : copy.share;
  const ShareIcon = cameraPresentation ? Video : props.presenter ? Presentation : MonitorUp;

  const run = (action?: () => void) => {
    setMoreOpen(false);
    setReactionsOpen(false);
    action?.();
  };

  useEffect(() => {
    if (!reactionsOpen && !moreOpen) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      // Toolbar buttons own their toggling; only genuine outside clicks close.
      if (target.closest('button')) return;
      if (reactionsRef.current?.contains(target) || moreRef.current?.contains(target)) return;
      setReactionsOpen(false);
      setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [reactionsOpen, moreOpen]);

  // Capture phase wins over MeetPage's panel/modal/fullscreen ESC handler.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (!reactionsOpen && !moreOpen)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setReactionsOpen(false);
      setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [reactionsOpen, moreOpen]);

  // A side sheet takes over the screen; the toolbar menus must not float above it.
  useEffect(() => {
    if (props.chatOpen || props.participantsOpen || props.boardOpen) {
      setReactionsOpen(false);
      setMoreOpen(false);
    }
  }, [props.chatOpen, props.participantsOpen, props.boardOpen]);

  return (
    <div className="relative">
      {props.collaboration && reactionsOpen && (
        <div
          ref={reactionsRef}
          className="absolute bottom-full left-1/2 z-40 mb-2 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap justify-center gap-0.5 rounded-[12px] border border-[var(--meet-line)] bg-[var(--meet-surface)] px-2 py-1.5 shadow-[var(--meet-shadow)]"
        >
          {emojis.map(({ emoji, ar, en }) => (
            <button
              key={emoji}
              type="button"
              title={props.language === 'ar' ? ar : en}
              aria-label={`${copy.reactions} ${props.language === 'ar' ? ar : en}`}
              onClick={() => {
                props.onReaction?.(emoji);
                setReactionsOpen(false);
              }}
              className="sabeel-tap rounded-md px-1.5 py-1 text-lg hover:bg-[var(--meet-surface-2)] cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {moreOpen && (
        <div
          ref={moreRef}
          className="absolute bottom-full end-2 z-40 mb-2 grid w-[min(19rem,calc(100vw-1.5rem))] grid-cols-2 gap-0.5 rounded-[12px] border border-[var(--meet-line)] bg-[var(--meet-surface)] p-1.5 shadow-[var(--meet-shadow)]"
        >
          <MenuButton label={copy.chat} onClick={() => run(props.onToggleChat)} active={props.chatOpen}>
            <MessageSquare className="h-4 w-4" />
          </MenuButton>
          <MenuButton
            label={copy.participantsPanel}
            onClick={() => run(props.onToggleParticipants)}
            active={props.participantsOpen}
            badge={props.pendingCount}
          >
            <Users className="h-4 w-4" />
          </MenuButton>
          {props.onToggleSound && (
            <MenuButton
              label={props.soundEnabled === false ? copy.soundOff : copy.soundOn}
              onClick={() => run(props.onToggleSound)}
              active={props.soundEnabled !== false}
            >
              {props.soundEnabled === false ? (
                <BellOff className="h-4 w-4" />
              ) : (
                <BellRing className="h-4 w-4" />
              )}
            </MenuButton>
          )}
          <MenuButton label={props.isFullscreen ? copy.exitFullscreen : copy.fullscreen} onClick={() => run(props.onFullscreen)}>
            {props.isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </MenuButton>
          {props.collaboration && (
            <MenuButton
              label={copy.reactions}
              onClick={() => {
                setMoreOpen(false);
                setReactionsOpen((value) => !value);
              }}
            >
              <Smile className="h-4 w-4" />
            </MenuButton>
          )}
          {props.canModerate && props.onToggleLock && (
            <MenuButton
              label={props.roomLocked ? copy.unlockRoom : copy.lockRoom}
              onClick={() => run(props.onToggleLock)}
              active={props.roomLocked}
            >
              {props.roomLocked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            </MenuButton>
          )}
          {props.recordingEnabled && (
            <MenuButton
              label={props.recording ? copy.stopRecording : copy.recording}
              onClick={() => run(props.onToggleRecording)}
              active={props.recording}
            >
              <Radio className="h-4 w-4" />
            </MenuButton>
          )}
          {props.role === 'teacher' && (
            <>
              <MenuButton label={copy.muteAll} onClick={() => run(props.onMuteAll)}>
                <VolumeX className="h-4 w-4" />
              </MenuButton>
              {props.onUnmuteAll && (
                <MenuButton label={copy.unmuteAll} onClick={() => run(props.onUnmuteAll)}>
                  <Mic className="h-4 w-4" />
                </MenuButton>
              )}
              {props.onCameraOnAll && (
                <MenuButton label={copy.cameraOnAll} onClick={() => run(props.onCameraOnAll)}>
                  <Video className="h-4 w-4" />
                </MenuButton>
              )}
              {props.onToggleShareAudio && (
                <MenuButton
                  label={props.shareAudio === false ? copy.soundOff : copy.soundOn}
                  onClick={() => run(props.onToggleShareAudio)}
                  active={props.shareAudio !== false}
                >
                  {props.shareAudio === false ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </MenuButton>
              )}
              <MenuButton label={copy.manageParticipants} onClick={() => run(props.onModerate)}>
                <UserX className="h-4 w-4" />
              </MenuButton>
            </>
          )}
          <AudioOutputRow language={props.language} />
          <MenuButton label={copy.leaveMeeting} onClick={() => run(props.onLeave)} danger wide>
            <PhoneOff className="h-4 w-4" />
          </MenuButton>
        </div>
      )}

      <div className="flex items-center justify-center gap-1.5 px-2 py-2 sm:gap-2">
        <ToolButton
          label={props.cameraOn ? copy.camera : copy.cameraOff}
          onClick={props.onToggleCamera}
          active={!props.cameraOn}
        >
          {props.cameraOn ? <Video className="w-[18px] h-[18px]" /> : <VideoOff className="w-[18px] h-[18px]" />}
        </ToolButton>

        <ToolButton
          label={
            props.micBusy ? copy.micOpening : props.micOn ? copy.mic : copy.micOff
          }
          onClick={props.onToggleMic}
          active={!props.micOn}
          danger={!props.micOn}
          disabled={props.micBusy}
        >
          {props.micBusy ? (
            <Loader2 className="w-[18px] h-[18px] animate-spin" />
          ) : props.micOn ? (
            <Mic className="w-[18px] h-[18px]" />
          ) : (
            <MicOff className="w-[18px] h-[18px]" />
          )}
        </ToolButton>

        {props.canShare !== false && (
          <ToolButton label={shareLabel} onClick={props.onToggleShare} active={props.screenSharing}>
            <ShareIcon className="w-[18px] h-[18px]" />
          </ToolButton>
        )}

        {props.collaboration && props.canModerate && (
          <ToolButton
            label={props.boardOpen ? copy.closeBoard : copy.openBoard}
            onClick={() => props.onToggleBoard?.()}
            active={props.boardOpen}
          >
            <PenLine className="w-[18px] h-[18px]" />
          </ToolButton>
        )}

        <ToolButton
          label={props.handRaised ? copy.lowerHand : copy.raiseHand}
          onClick={props.onToggleHand}
          active={props.handRaised}
        >
          <Hand className="w-[18px] h-[18px]" />
        </ToolButton>

        {props.pipSupported && props.onTogglePip && (
          <ToolButton
            label={props.pipOpen ? copy.closeMiniWindow : copy.miniWindow}
            onClick={props.onTogglePip}
            active={Boolean(props.pipOpen)}
          >
            <PictureInPicture2 className="w-[18px] h-[18px]" />
          </ToolButton>
        )}

        <DownloadAppButton language={props.language} tone="meet" />

        <ToolButton
          label={copy.moreOptions}
          onClick={() => {
            setReactionsOpen(false);
            setMoreOpen((value) => !value);
          }}
          active={moreOpen}
        >
          <MoreHorizontal className="w-[18px] h-[18px]" />
        </ToolButton>
      </div>
    </div>
  );
}
