import { useEffect, useRef, type ReactNode } from 'react';
import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { JitsiParticipant, LanguageCode } from '../../services/jitsi/types';
import { MEET_COPY } from './copy';

interface PhonePipMeetingProps {
  language: LanguageCode;
  participants: JitsiParticipant[];
  speaker: JitsiParticipant | null;
  micOn: boolean;
  cameraOn: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onEnd: () => void;
  mirrorCamera?: boolean;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || '')
    .join('')
    .toUpperCase();
}

function PipSurface({ stream, mirror = true }: { stream: MediaStream; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (video.srcObject !== stream) video.srcObject = stream;
    video.autoplay = true;
    video.muted = true; // audio stays in the app; the PiP only shows the speaker
    void video.play().catch(() => undefined);
  }, [stream]);
  useEffect(
    () => () => {
      const video = ref.current;
      if (video) video.srcObject = null;
    },
    []
  );
  return (
    <video
      ref={ref}
      playsInline
      data-sabeel-video="true"
      className={`absolute inset-0 h-full w-full object-contain ${mirror ? 'sabeel-mirror' : ''}`}
    />
  );
}

/** Keeping remote audio attached is essential when the full stage unmounts. */
function PipAudio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    if (audio.srcObject !== stream) audio.srcObject = stream;
    void audio.play().catch(() => undefined);
  }, [stream]);
  useEffect(
    () => () => {
      const audio = ref.current;
      if (audio) audio.srcObject = null;
    },
    []
  );
  return <audio ref={ref} aria-hidden="true" style={{ display: 'none' }} />;
}

function PipButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`sabeel-tap grid h-12 w-12 place-items-center rounded-full border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] ${
        danger
          ? 'border-red-400/50 bg-red-500/25 text-red-200'
          : 'border-[var(--meet-line)] bg-[var(--meet-hover)] text-[var(--meet-text)]'
      }`}
    >
      {children}
    </button>
  );
}

/** The phone's floating window: just the person talking and three controls. */
export function PhonePipMeeting({
  language,
  participants,
  speaker,
  micOn,
  cameraOn,
  onToggleMic,
  onToggleCamera,
  onEnd,
  mirrorCamera = true,
}: PhonePipMeetingProps) {
  const copy = MEET_COPY[language];
  const showVideo = Boolean(
    speaker?.cameraOn !== false && speaker?.mediaStream?.getVideoTracks().length
  );
  const name = speaker?.displayName || copy.speakerOnly;

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-black text-[var(--meet-text)]">
      <div aria-hidden="true" className="hidden">
        {participants
          .filter((person) => !person.isLocal && person.mediaStream?.getAudioTracks().length)
          .map((person) => (
            <PipAudio key={`pip-audio-${person.id}`} stream={person.mediaStream!} />
          ))}
      </div>

      <div className="flex items-center gap-2 px-3 py-2">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#8FD3FF]" />
        <span className="truncate text-[11px] font-bold">{name}</span>
        <span className="ms-auto text-[9px] font-semibold text-[var(--meet-accent-text)]">{copy.live}</span>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-[radial-gradient(circle_at_50%_30%,rgba(143,211,255,0.07),transparent_60%),#000]">
        {showVideo && speaker?.mediaStream ? (
          <PipSurface stream={speaker.mediaStream} mirror={mirrorCamera} />
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            <span className="sabeel-float-soft grid h-16 w-16 place-items-center rounded-full bg-[var(--meet-accent-wash)] text-lg font-extrabold text-[var(--meet-accent-text)] ring-1 ring-[var(--meet-accent-line)]">
              {initials(name)}
            </span>
          </div>
        )}
      </div>

      <div className="sabeel-safe-bottom flex items-center justify-around gap-2 border-t border-[var(--meet-line)] bg-[var(--meet-surface-2)] px-3 py-2">
        <PipButton label={micOn ? copy.mic : copy.micOff} onClick={onToggleMic}>
          {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5 text-red-300" />}
        </PipButton>
        <PipButton label={cameraOn ? copy.camera : copy.cameraOff} onClick={onToggleCamera}>
          {cameraOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5 text-red-300" />}
        </PipButton>
        <PipButton label={copy.leaveMeeting} onClick={onEnd} danger>
          <PhoneOff className="h-5 w-5" />
        </PipButton>
      </div>
    </div>
  );
}
