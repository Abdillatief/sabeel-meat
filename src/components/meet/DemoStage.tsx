import { useEffect, useRef } from 'react';
import { Hand, MicOff, MonitorUp, Radio, VideoOff } from 'lucide-react';
import type {
  JitsiParticipant,
  LanguageCode,
  MeetingIdentity,
} from '../../services/jitsi/types';
import { MEET_COPY } from './copy';

interface DemoStageProps {
  language: LanguageCode;
  identity: MeetingIdentity;
  participants: JitsiParticipant[];
  micOn: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  recording: boolean;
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

/** Sabeel-only video surface for the local demo backend. */
export function DemoStage({
  language,
  identity,
  participants,
  micOn,
  cameraOn,
  screenSharing,
  handRaised,
  recording,
  mirrorCamera = true,
}: DemoStageProps) {
  const copy = MEET_COPY[language];
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Real self-view when the browser allows it, branded placeholder otherwise.
  useEffect(() => {
    if (!cameraOn) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
      return;
    }
    let cancelled = false;
    void navigator.mediaDevices
      ?.getUserMedia({ video: true, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      })
      .catch(() => {
        // Permission denied: the gradient tile below stays visible.
      });
    return () => {
      cancelled = true;
    };
  }, [cameraOn]);

  useEffect(
    () => () => streamRef.current?.getTracks().forEach((track) => track.stop()),
    []
  );

  const tiles = participants.filter((person) => !person.isLocal);
  const local: JitsiParticipant = {
    id: 'local',
    displayName: identity.displayName,
    role: identity.role === 'teacher' ? 'teacher' : 'student',
    isLocal: true,
    isModerator: identity.role === 'teacher',
    raisedHand: handRaised,
  };

  const renderTile = (person: JitsiParticipant, isLocal = false) => (
    <div
      key={person.id}
      className="sabeel-tile-in relative aspect-video min-h-[110px] overflow-hidden rounded-[18px] border border-[var(--meet-line)] sabeel-tile-surface"
    >
      {isLocal && cameraOn ? (
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className={`h-full w-full object-cover ${mirrorCamera ? 'sabeel-mirror' : ''}`}
          aria-label={identity.displayName}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-[var(--meet-accent-wash)] text-base font-extrabold text-[var(--meet-accent-text)] ring-1 ring-[var(--meet-accent-line)]">
            {initials(person.displayName)}
          </span>
        </div>
      )}

      {isLocal && !cameraOn && (
        <span className="absolute inset-x-0 bottom-10 text-center text-[10px] text-[var(--meet-faint)]">
          {copy.cameraOffTile}
        </span>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 to-transparent px-3 py-2">
        <span className="truncate text-[11px] font-semibold text-[var(--meet-text)]">
          {isLocal ? `${person.displayName} (${copy.you})` : person.displayName}
        </span>
        <span className="flex items-center gap-1.5">
          {person.isModerator && (
            <span className="rounded-full bg-[var(--meet-accent-wash)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--meet-accent-text)]">
              {copy.moderator}
            </span>
          )}
          {person.raisedHand && (
            <Hand className="h-3.5 w-3.5 text-[var(--meet-accent-text)]" aria-label={copy.handRaised} />
          )}
          {isLocal && !micOn && (
            <MicOff className="h-3.5 w-3.5 text-red-300" aria-label={copy.micOff} />
          )}
          {!isLocal && <span className="h-1.5 w-1.5 rounded-full bg-[var(--meet-accent-wash)]" />}
        </span>
      </div>
    </div>
  );

  return (
    <div className="absolute inset-0 overflow-y-auto bg-[radial-gradient(circle_at_50%_0%,rgba(143,211,255,0.08),transparent_55%),#121212] p-3 sm:p-5">
      <div className="mx-auto max-w-5xl space-y-3">
        <div className="flex flex-wrap items-center justify-center gap-2 text-[10px]">
          <span className="rounded-full border border-[var(--meet-accent-line)] bg-[var(--meet-accent-wash)] px-2.5 py-1 font-bold text-[var(--meet-accent-text)]">
            {copy.demoMode}
          </span>
          <span className="text-[var(--meet-faint)]">{copy.demoHint}</span>
        </div>

        {screenSharing && (
          <div className="flex items-center justify-center gap-2 rounded-[14px] border border-[var(--meet-accent-line)] bg-[var(--meet-accent-wash)] px-4 py-3 text-xs font-semibold text-[var(--meet-accent-text)]">
            <MonitorUp className="h-4 w-4" />
            {copy.screenShareTile}
          </div>
        )}

        {recording && (
          <div className="flex items-center justify-center gap-2 rounded-[14px] border border-red-400/30 bg-red-500/10 px-4 py-2 text-[11px] font-semibold text-red-300">
            <Radio className="h-3.5 w-3.5 animate-pulse" />
            {copy.stopRecording}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {renderTile(local, true)}
          {tiles.map((person) => renderTile(person))}
        </div>

        <div className="flex items-center justify-center gap-2 pt-1 text-[10px] text-[var(--meet-faint)]">
          {!cameraOn && <VideoOff className="h-3 w-3" />}
          <span>{identity.roomTitle}</span>
        </div>
      </div>
    </div>
  );
}
