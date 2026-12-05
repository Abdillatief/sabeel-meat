import { useEffect, useRef } from 'react';
import type { Track } from 'livekit-client';
import { Hand, MicOff, MonitorUp, Radio, VideoOff } from 'lucide-react';
import type {
  JitsiParticipant,
  LanguageCode,
  MeetingIdentity,
} from '../../services/jitsi/types';
import { MEET_COPY } from './copy';

interface LiveKitStageProps {
  language: LanguageCode;
  identity: MeetingIdentity;
  localRole: 'teacher' | 'student';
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

/** Attaches a LiveKit track to a DOM node; no LiveKit chrome is rendered. */
function TrackSurface({
  track,
  muted,
  label,
  mirror = false,
}: {
  track: Track;
  muted: boolean;
  label: string;
  mirror?: boolean;
}) {
  const holderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    const element = track.attach();
    element.autoplay = true;
    element.muted = muted;
    element.setAttribute('playsinline', '');
    element.setAttribute('data-sabeel-video', 'true');
    element.className = `h-full w-full object-cover ${mirror ? 'sabeel-mirror' : ''}`;
    holder.appendChild(element);
    return () => {
      track.detach(element);
      element.remove();
    };
  }, [track, muted, mirror]);

  return <div ref={holderRef} className="absolute inset-0" aria-label={label} />;
}

interface TileProps {
  person: JitsiParticipant;
  isLocal: boolean;
  language: LanguageCode;
  localMicOn: boolean;
  localCameraOn: boolean;
  mirror: boolean;
}

function Tile({ person, isLocal, language, localMicOn, localCameraOn, mirror }: TileProps) {
  const copy = MEET_COPY[language];
  const cameraOn = isLocal ? localCameraOn : person.cameraOn !== false;
  const micOn = isLocal ? localMicOn : person.micOn !== false;
  const showVideo = cameraOn && Boolean(person.videoTrack);

  return (
    <div className="sabeel-tile-in relative aspect-video min-h-[110px] overflow-hidden rounded-[18px] border border-[var(--meet-line)] sabeel-tile-surface">
      {showVideo && person.videoTrack ? (
        <TrackSurface
          track={person.videoTrack}
          muted={isLocal}
          label={person.displayName}
          mirror={mirror}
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
          {!micOn && <MicOff className="h-3.5 w-3.5 text-red-300" aria-label={copy.micOff} />}
          {!isLocal && <span className="h-1.5 w-1.5 rounded-full bg-[var(--meet-accent-wash)]" />}
        </span>
      </div>
    </div>
  );
}

/** Sabeel-only video surface for LiveKit media. */
export function LiveKitStage({
  language,
  identity,
  localRole,
  participants,
  micOn,
  cameraOn,
  screenSharing,
  handRaised,
  recording,
  mirrorCamera = true,
}: LiveKitStageProps) {
  const copy = MEET_COPY[language];
  const local: JitsiParticipant = {
    id: 'local',
    displayName: identity.displayName,
    role: localRole === 'teacher' ? 'teacher' : 'student',
    isLocal: true,
    isModerator: localRole === 'teacher',
    raisedHand: handRaised,
    micOn,
    cameraOn,
  };
  const others = participants.filter((person) => !person.isLocal);
  const sharer = participants.find((person) => person.screenTrack);

  return (
    <div className="absolute inset-0 overflow-y-auto bg-[radial-gradient(circle_at_50%_0%,rgba(143,211,255,0.08),transparent_55%),#121212] p-3 sm:p-5">
      <div className="mx-auto max-w-5xl space-y-3">
        <div className="flex flex-wrap items-center justify-center gap-2 text-[10px]">
          <span className="rounded-full border border-[var(--meet-accent-line)] bg-[var(--meet-accent-wash)] px-2.5 py-1 font-bold text-[var(--meet-accent-text)]">
            {copy.live}
          </span>
          <span className="text-[var(--meet-faint)]">{identity.roomTitle}</span>
        </div>

        {sharer?.screenTrack && (
          <div className="sabeel-fade-in relative aspect-video min-h-[160px] overflow-hidden rounded-[18px] border border-[var(--meet-accent-line)] bg-black">
            <TrackSurface
              track={sharer.screenTrack}
              muted
              label={copy.screenShareTile}
            />
            <span className="absolute bottom-2 start-2 flex items-center gap-1.5 rounded-full bg-[var(--meet-float)] px-2.5 py-1 text-[10px] font-semibold text-[var(--meet-accent-text)]">
              <MonitorUp className="h-3 w-3" />
              {sharer.displayName}
            </span>
          </div>
        )}

        {!sharer?.screenTrack && screenSharing && (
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
          <Tile
            person={local}
            isLocal
            language={language}
            localMicOn={micOn}
            localCameraOn={cameraOn}
            mirror={mirrorCamera}
          />
          {others.map((person) => (
            <Tile
              key={person.id}
              person={person}
              isLocal={false}
              language={language}
              localMicOn={micOn}
              localCameraOn={cameraOn}
              mirror={mirrorCamera}
            />
          ))}
        </div>

        <div className="flex items-center justify-center gap-2 pt-1 text-[10px] text-[var(--meet-faint)]">
          {!cameraOn && <VideoOff className="h-3 w-3" />}
          <span>{identity.roomTitle}</span>
        </div>
      </div>
    </div>
  );
}
