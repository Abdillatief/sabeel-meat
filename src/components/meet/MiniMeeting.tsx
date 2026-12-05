import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  GripVertical,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  LogOut,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import type { JitsiParticipant, LanguageCode } from '../../services/jitsi/types';
import type { SpeakerState } from '../../hooks/useSpeakerActivity';
import { MEET_COPY } from './copy';
import { SpeakerBars } from './SpeakingIndicator';

interface MiniMeetingProps {
  target: HTMLElement | null;
  language: LanguageCode;
  participants: JitsiParticipant[];
  micOn: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  speakerActivity: SpeakerState;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleShare: () => void;
  onToggleChat: () => void;
  onToggleParticipants: () => void;
  onLeave: () => void;
  onClose: () => void;
  showAwayStatus?: boolean;
  mirrorCamera?: boolean;
}

function MiniSurface({
  stream,
  fit = 'cover',
  mirror = false,
}: {
  stream: MediaStream;
  fit?: 'cover' | 'contain';
  mirror?: boolean;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (video.srcObject !== stream) video.srcObject = stream;
    video.autoplay = true;
    video.muted = true; // the main window owns the audio; never echo here
    void video.play().catch(() => undefined);
  }, [stream]);

  useEffect(() => {
    const video = ref.current;
    return () => {
      if (video) video.srcObject = null;
    };
  }, []);
  return (
    <video
      ref={ref}
      playsInline
      className={`absolute inset-0 h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${mirror ? 'sabeel-mirror' : ''}`}
    />
  );
}

function MiniButton({ label, onClick, children, danger }: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`sabeel-tap grid h-8 w-8 place-items-center rounded-[10px] border cursor-pointer ${
        danger
          ? 'border-red-400/40 bg-red-500/15 text-red-300 hover:bg-red-500/25'
          : 'border-[var(--meet-line)] bg-[var(--meet-hover)] text-[var(--meet-accent-text)] hover:bg-[var(--meet-accent-wash)]'
      }`}
    >
      {children}
    </button>
  );
}

/** A compact, always-visible meeting surface for desktop and PiP windows. */
export function MiniMeeting({
  target,
  language,
  participants,
  micOn,
  cameraOn,
  screenSharing,
  speakerActivity,
  onToggleMic,
  onToggleCamera,
  onToggleShare,
  onToggleChat,
  onToggleParticipants,
  onLeave,
  onClose,
  showAwayStatus,
  mirrorCamera = true,
}: MiniMeetingProps) {
  const copy = MEET_COPY[language];
  const [position, setPosition] = useState(() => ({
    x: Math.max(8, (typeof window === 'undefined' ? 1200 : window.innerWidth) - 490),
    y: 96,
  }));
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!dragRef.current) return;
      setPosition({
        x: Math.max(0, dragRef.current.left + event.clientX - dragRef.current.x),
        y: Math.max(0, dragRef.current.top + event.clientY - dragRef.current.y),
      });
    };
    const up = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  const startDrag = (event: ReactPointerEvent) => {
    if (target) return;
    dragRef.current = { x: event.clientX, y: event.clientY, left: position.x, top: position.y };
  };

  const sharer = participants.find((person) => person.screenStream);

  const content = (
    <div
      className={`flex flex-col overflow-hidden bg-[var(--meet-canvas)] text-[var(--meet-text)] shadow-2xl ${
        target
          ? 'h-screen w-screen'
          : 'sabeel-badge-pop fixed z-[70] h-[350px] w-[470px] max-w-[calc(100vw-1rem)] rounded-[18px] border border-[var(--meet-accent-line)]'
      }`}
      style={target ? undefined : { left: position.x, top: position.y }}
    >
      <header
        onPointerDown={startDrag}
        className={`flex items-center gap-2 border-b border-[var(--meet-line)] bg-[var(--meet-surface-2)] px-2.5 py-1.5 ${
          target ? '' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        {!target && <GripVertical className="h-3.5 w-3.5 text-[var(--meet-faint)]" aria-hidden="true" />}
        <span className="rounded-full bg-[var(--meet-accent-wash)] px-2 py-0.5 text-[9px] font-bold text-[var(--meet-accent-text)]">
          {copy.live}
        </span>
        <span className="flex-1 truncate text-[10px] font-bold">{copy.joinTitle}</span>
        <button
          type="button"
          onClick={onClose}
          title={copy.exitFullscreen}
          aria-label={copy.leave}
          className="sabeel-tap rounded-lg p-1 text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </header>

      <div className="grid flex-1 grid-cols-2 gap-1.5 overflow-y-auto bg-[radial-gradient(circle_at_50%_0%,rgba(143,211,255,0.08),transparent_60%),#121212] p-1.5">
        {sharer?.screenStream && (
          <div className="relative col-span-2 aspect-[16/6] overflow-hidden rounded-[10px] border border-[var(--meet-accent-line)] bg-black">
            <MiniSurface
              stream={sharer.screenStream}
              fit="contain"
              mirror={mirrorCamera && sharer.presentationSource === 'camera'}
            />
            <span className="absolute bottom-1 start-1 rounded-full bg-[var(--meet-float)] px-1.5 py-0.5 text-[8px] text-[var(--meet-accent-text)]">
              {sharer.displayName} · {copy.share}
            </span>
          </div>
        )}
        {participants.map((person) => {
          const level = speakerActivity.levels[person.id] ?? 0;
          const camera = person.cameraOn !== false && Boolean(person.mediaStream?.getVideoTracks().length);
          return (
            <div
              key={person.id}
              className={`relative aspect-video overflow-hidden rounded-[10px] border sabeel-tile-surface ${
                showAwayStatus && !person.isLocal && person.appHidden
                  ? 'border-red-400 ring-2 ring-red-500/80'
                  : level > 0.035
                    ? 'sabeel-speaking-ring border-[var(--meet-accent-line)]'
                    : 'border-[var(--meet-line)]'
              }`}
            >
              <SpeakerBars level={person.micOn === false ? 0 : level} label={copy.speakingNow} compact />
              {showAwayStatus && !person.isLocal && person.appHidden && (
                <span className="absolute inset-x-0 top-1 z-20 mx-auto flex w-fit items-center gap-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[8px] font-bold text-white">
                  <LogOut className="h-2.5 w-2.5" aria-hidden="true" />
                  {copy.awayAlert}
                </span>
              )}
              {camera && person.mediaStream ? (
                <MiniSurface stream={person.mediaStream} mirror={mirrorCamera} />
              ) : (
                <span className="absolute inset-0 grid place-items-center text-[11px] font-bold text-[var(--meet-accent-text)]">
                  {person.displayName.slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/85 to-transparent px-1.5 py-1 text-[8px] font-semibold text-white">
                {person.isLocal ? `${person.displayName} (${copy.you})` : person.displayName}
              </span>
            </div>
          );
        })}
      </div>

      <footer className="flex items-center justify-center gap-1.5 border-t border-[var(--meet-line)] bg-[var(--meet-surface-2)] py-1.5">
        <MiniButton label={micOn ? copy.mic : copy.micOff} onClick={onToggleMic}>
          {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
        </MiniButton>
        <MiniButton label={cameraOn ? copy.camera : copy.cameraOff} onClick={onToggleCamera}>
          {cameraOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
        </MiniButton>
        <MiniButton label={screenSharing ? copy.stopShare : copy.share} onClick={onToggleShare}>
          <MonitorUp className="h-3.5 w-3.5" />
        </MiniButton>
        <MiniButton label={copy.chat} onClick={onToggleChat}>
          <MessageSquare className="h-3.5 w-3.5" />
        </MiniButton>
        <MiniButton label={copy.participantsPanel} onClick={onToggleParticipants}>
          <Users className="h-3.5 w-3.5" />
        </MiniButton>
        <MiniButton label={copy.leaveMeeting} onClick={onLeave} danger>
          <PhoneOff className="h-3.5 w-3.5" />
        </MiniButton>
      </footer>
    </div>
  );

  return target ? createPortal(content, target) : content;
}
