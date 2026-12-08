import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Hand,
  Loader2,
  LogOut,
  Maximize2,
  MicOff,
  MonitorUp,
  Presentation,
  Video,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  JitsiParticipant,
  LanguageCode,
  MeetingIdentity,
} from '../../services/jitsi/types';
import type { SpeakerState } from '../../hooks/useSpeakerActivity';
import { resumeMediaElements } from '../../services/mediaResilience';
import { MEET_COPY } from './copy';
import { SpeakerBars } from './SpeakingIndicator';

interface P2PStageProps {
  language: LanguageCode;
  identity: MeetingIdentity;
  participants: JitsiParticipant[];
  micOn: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  presentationSource?: 'screen' | 'camera' | null;
  presentationNotice?: string | null;
  handRaised: boolean;
  presenter: boolean;
  mediaError?: string | null;
  peerConnected?: boolean;
  /** A peer is in the room but ICE never found a route (usually a blocked network). */
  connectionTrouble?: boolean;
  /** True when the server issued a relay for this session. */
  turnConfigured?: boolean;
  /** The room owner gets the actionable relay prompt, not "ask the teacher". */
  isModerator?: boolean;
  speakerActivity?: SpeakerState;
  spotlightUid?: string | null;
  localUid?: string;
  onSpotlight?: (id: string | null) => void;
  onRetryMedia?: () => void;
  /** Moderators see a red away badge when a student leaves the app screen. */
  showAwayStatus?: boolean;
  /** Viewer preference from AV settings; default keeps the previous behaviour. */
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

/** Attaches a raw MediaStream — no third-party video surface or chrome. */
function StreamSurface({
  stream,
  muted,
  fit = 'contain',
  mirror = false,
}: {
  stream: MediaStream;
  muted: boolean;
  fit?: 'cover' | 'contain';
  mirror?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // Assign only when the stream really changes. Nulling srcObject on every
    // effect re-run blanks the tile for a frame — visible as a flicker.
    if (video.srcObject !== stream) video.srcObject = stream;
    video.autoplay = true;
    video.muted = muted;
    void video.play().catch(() => undefined);
  }, [stream, muted]);

  useEffect(() => {
    const video = videoRef.current;
    return () => {
      if (video) video.srcObject = null;
    };
  }, []);

  return (
    <video
      ref={videoRef}
      playsInline
      data-sabeel-video="true"
      className={`absolute inset-0 h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${mirror ? 'sabeel-mirror' : ''}`}
    />
  );
}

/** Audio-only participants still need an element attached to the DOM. */
function AudioSurface({ stream }: { stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // A remote Jitsi stream can carry both audio and video tracks. Feeding the
  // whole stream to an <audio> element makes some browsers treat it as a video
  // surface and keep it suspended, so publish only the audio tracks.
  const audioStream = useMemo(() => new MediaStream(stream.getAudioTracks()), [stream]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.srcObject !== audioStream) audio.srcObject = audioStream;
    audio.autoplay = true;
    audio.muted = false;
    audio.volume = 1;
    void audio.play().catch(() => undefined);
  }, [audioStream]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (audio) audio.srcObject = null;
    };
  }, []);

  return (
    <audio
      ref={audioRef}
      data-sabeel-audio="true"
      aria-hidden="true"
      style={{ display: 'none' }}
    />
  );
}

function Tile({
  person,
  isLocal,
  language,
  level,
  speakingLabel,
  onClick,
  selected,
  hint,
  compact,
  fill,
  showAwayStatus,
  mirror = true,
}: {
  person: JitsiParticipant;
  isLocal: boolean;
  language: LanguageCode;
  level: number;
  speakingLabel: string;
  onClick?: () => void;
  selected?: boolean;
  hint?: string;
  compact?: boolean;
  /** Desktop: fill the allotted grid cell instead of keeping 16:9. */
  fill?: boolean;
  showAwayStatus?: boolean;
  mirror?: boolean;
}) {
  const copy = MEET_COPY[language];
  const cameraOn = person.cameraOn !== false;
  const micOn = person.micOn !== false;
  const showVideo = cameraOn && Boolean(person.mediaStream?.getVideoTracks().length);
  const speaking = level > 0.035 && micOn;
  const away = Boolean(showAwayStatus && !isLocal && person.appHidden);

  const tile = (
    <div
      className={`relative ${fill ? 'h-full w-full min-h-0' : `aspect-video ${compact ? 'w-40 shrink-0' : 'w-full'} min-h-[110px]`} overflow-hidden rounded-[var(--meet-radius)] border sabeel-tile-surface ${
        away
          ? 'border-red-400 ring-2 ring-red-500/80'
          : selected
            ? 'border-[var(--meet-accent-text)] ring-1 ring-[var(--meet-accent-line)]'
            : speaking
              ? 'sabeel-speaking-ring border-[var(--meet-accent-line)]'
              : 'border-[var(--meet-line)]'
      }`}
    >
      <SpeakerBars level={micOn ? level : 0} label={speakingLabel} />
      {away && (
        <span
          className="absolute inset-x-0 top-2 z-20 mx-auto flex w-fit items-center gap-1 rounded-full border border-red-300/60 bg-red-600 px-2.5 py-1 text-[10px] font-bold text-white shadow-lg"
          title={copy.awayHint}
        >
          <LogOut className="h-3 w-3" aria-hidden="true" />
          {copy.awayAlert}
        </span>
      )}
      {showVideo && person.mediaStream ? (
        // contain keeps the whole camera frame visible on every aspect ratio
        // instead of cropping the person to fill a 16:9 rectangle.
        <StreamSurface stream={person.mediaStream} muted fit="contain" mirror={mirror} />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--meet-surface-2)] text-sm font-semibold text-[var(--meet-muted)] ring-1 ring-[var(--meet-line)]">
            {initials(person.displayName)}
          </span>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/65 to-transparent px-2.5 py-1.5">
        {/* Overlays sit on top of video, so they stay light in either theme. */}
        <span className="truncate text-[11px] font-semibold text-white">
          {isLocal ? `${person.displayName} (${copy.you})` : person.displayName}
        </span>
        <span className="flex items-center gap-1.5">
          {person.presenter && (
            <span className="rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-medium text-white">
              <Presentation className="me-1 inline h-3 w-3" />
              {copy.presenterBadge}
            </span>
          )}
          {person.raisedHand && (
            <Hand className="h-3.5 w-3.5 text-white" aria-label={copy.handRaised} />
          )}
          {!micOn && <MicOff className="h-3.5 w-3.5 text-red-300" aria-label={copy.micOff} />}
          {!isLocal && <span className="h-1.5 w-1.5 rounded-full bg-[#8FD3FF]/70" />}
        </span>
      </div>
    </div>
  );

  if (!onClick) return tile;
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      aria-label={`${person.displayName} — ${hint || ''}`}
      className={`block cursor-pointer rounded-[var(--meet-radius)] text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] ${fill ? 'h-full w-full min-h-0' : ''}`}
    >
      {tile}
    </button>
  );
}

/** Desktop has room to show everybody at once; phones keep scroll + zoom. */
function useWideScreen(): boolean {
  const [wide, setWide] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches
  );
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const update = () => setWide(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

/** Sabeel-only video surface for direct browser-to-browser media. */
export function P2PStage({
  language,
  identity,
  participants,
  micOn,
  cameraOn,
  screenSharing,
  presentationSource,
  presentationNotice,
  handRaised,
  presenter,
  mediaError,
  peerConnected,
  connectionTrouble = false,
  turnConfigured,
  isModerator = false,
  speakerActivity,
  spotlightUid,
  localUid,
  onSpotlight,
  onRetryMedia,
  showAwayStatus,
  mirrorCamera = true,
}: P2PStageProps) {
  const copy = MEET_COPY[language];

  // Browsers may suspend a newly attached remote <audio> until the first user
  // gesture. The join click usually satisfies that, but a late-arriving track
  // or a backgrounded tab does not. Retry on interaction and show a visible
  // button when the browser still refuses, instead of leaving the class silent.
  const [soundBlocked, setSoundBlocked] = useState(false);
  useEffect(() => {
    let disposed = false;
    const resume = () => {
      void resumeMediaElements().then((ok) => {
        if (!disposed) setSoundBlocked(!ok);
      });
    };
    const events: Array<keyof DocumentEventMap> = ['pointerdown', 'keydown', 'touchend'];
    events.forEach((event) => document.addEventListener(event, resume, { passive: true }));
    // Android can suspend media when the app is backgrounded even with a
    // foreground service. Resume as soon as the lesson becomes visible again.
    const onVisible = () => {
      if (document.visibilityState === 'visible') resume();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', resume);
    return () => {
      disposed = true;
      events.forEach((event) => document.removeEventListener(event, resume));
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', resume);
    };
  }, []);

  // STUN alone cannot connect symmetric NAT / filtered mobile networks. When a
  // peer is present but never connects, explain the network instead of just
  // spinning forever.
  const [slowConnect, setSlowConnect] = useState(false);
  useEffect(() => {
    if (participants.length <= 1 || peerConnected !== false) {
      setSlowConnect(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowConnect(true), 12000);
    return () => window.clearTimeout(timer);
  }, [participants.length, peerConnected]);

  const sharer = participants.find((person) => person.screenStream);
  const cameraPresentation = sharer
    ? sharer.presentationSource === 'camera'
    : presentationSource === 'camera';
  const sharingLabel = cameraPresentation ? copy.cameraShareTile : copy.screenShareTile;
  const ShareIcon = cameraPresentation ? Video : MonitorUp;

  // Phone tiles can be tiny in a full class. Zoom uses CSS zoom so the scroll
  // container grows with the content; pinch and buttons share one clamped value.
  const [zoom, setZoom] = useState(1);
  const wideScreen = useWideScreen();
  const fitAll = wideScreen && zoom === 1;
  const zoomRef = useRef(1);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const applyZoom = useCallback((value: number) => {
    const clamped = Math.min(3, Math.max(1, Math.round(value * 100) / 100));
    zoomRef.current = clamped;
    setZoom(clamped);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const distance = (touches: TouchList) =>
      Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY
      );
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      pinchRef.current = { distance: distance(event.touches), zoom: zoomRef.current };
      viewport.style.touchAction = 'none';
    };
    const onMove = (event: TouchEvent) => {
      if (!pinchRef.current || event.touches.length !== 2) return;
      event.preventDefault();
      applyZoom((distance(event.touches) / pinchRef.current.distance) * pinchRef.current.zoom);
    };
    const onEnd = (event: TouchEvent) => {
      if (event.touches.length >= 2) return;
      pinchRef.current = null;
      viewport.style.touchAction = '';
    };
    viewport.addEventListener('touchstart', onStart, { passive: true });
    viewport.addEventListener('touchmove', onMove, { passive: false });
    viewport.addEventListener('touchend', onEnd);
    viewport.addEventListener('touchcancel', onEnd);
    return () => {
      viewport.removeEventListener('touchstart', onStart);
      viewport.removeEventListener('touchmove', onMove);
      viewport.removeEventListener('touchend', onEnd);
      viewport.removeEventListener('touchcancel', onEnd);
      viewport.style.touchAction = '';
    };
  }, [applyZoom]);

  const decorate = (person: JitsiParticipant): JitsiParticipant =>
    person.isLocal
      ? { ...person, presenter, micOn, cameraOn, raisedHand: handRaised }
      : person;
  const roster = participants.map(decorate);
  // A near-square grid keeps every laptop tile visible without a scrollbar.
  const columns = Math.max(1, Math.ceil(Math.sqrt(roster.length || 1)));
  const rows = Math.max(1, Math.ceil((roster.length || 1) / columns));
  const focused = roster.find(
    (person) =>
      person.id === spotlightUid ||
      (person.isLocal && (spotlightUid === localUid || spotlightUid === 'local'))
  );

  const tileFor = (person: JitsiParticipant, compact = false, fill = false) => (
    <Tile
      key={person.id}
      person={person}
      isLocal={person.isLocal}
      language={language}
      level={speakerActivity?.levels[person.id] ?? 0}
      speakingLabel={copy.speakingNow}
      compact={compact}
      fill={fill}
      showAwayStatus={showAwayStatus}
      mirror={mirrorCamera}
      selected={Boolean(focused && focused.id === person.id)}
      onClick={
        onSpotlight
          ? () => onSpotlight(focused?.id === person.id ? null : person.isLocal ? 'local' : person.id)
          : undefined
      }
      hint={focused?.id === person.id ? copy.clearSpotlight : copy.spotlightHint}
    />
  );

  return (
    <div
      ref={viewportRef}
      className={`absolute inset-0 bg-[var(--meet-canvas)] p-3 sm:p-5 ${fitAll ? 'overflow-hidden' : 'overflow-auto'}`}
    >
      <div
        className="absolute end-3 top-3 z-20 flex items-center gap-0.5 rounded-[10px] border border-[var(--meet-line)] bg-[var(--meet-float)] p-0.5"
        title={copy.zoomHint}
      >
        <button
          type="button"
          aria-label={copy.zoomOut}
          onClick={() => applyZoom(zoomRef.current - 0.25)}
          className="sabeel-tap grid h-9 w-9 place-items-center rounded-full sm:h-8 sm:w-8 text-[var(--meet-accent-text)] hover:bg-[var(--meet-accent-wash)] cursor-pointer"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <span className="min-w-[2.7rem] text-center text-[10px] font-bold tabular-nums text-[var(--meet-muted)]">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label={copy.zoomIn}
          onClick={() => applyZoom(zoomRef.current + 0.25)}
          className="sabeel-tap grid h-9 w-9 place-items-center rounded-full sm:h-8 sm:w-8 text-[var(--meet-accent-text)] hover:bg-[var(--meet-accent-wash)] cursor-pointer"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={copy.resetView}
          onClick={() => applyZoom(1)}
          className="sabeel-tap grid h-9 w-9 place-items-center rounded-full sm:h-8 sm:w-8 text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] cursor-pointer"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div
        className={`relative z-10 mx-auto w-full max-w-6xl ${fitAll ? 'flex h-full min-h-0 flex-col gap-2' : 'space-y-3'}`}
        style={{ zoom }}
      >
        <div className={`flex shrink-0 flex-wrap items-center justify-center gap-2 text-[11px]`}>
          <span className="rounded-md border border-[var(--meet-line)] bg-[var(--meet-surface)] px-2 py-0.5 font-medium text-[var(--meet-muted)]">
            {copy.live}
          </span>
          {soundBlocked && (
            <button
              type="button"
              onClick={() => void resumeMediaElements().then((ok) => setSoundBlocked(!ok))}
              className="sabeel-tap flex items-center justify-center gap-1.5 rounded-md border border-[var(--meet-line-strong)] bg-[var(--meet-surface)] px-3 py-1.5 font-medium text-[var(--meet-text)] hover:bg-[var(--meet-surface-2)] cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              {copy.tapForSound}
            </button>
          )}
        </div>

        {participants.length > 1 && peerConnected === false && (
          <div className="flex items-center justify-center gap-2 text-[11px] font-medium text-[var(--meet-muted)]">
            <Loader2 className="h-3 w-3 animate-spin" />
            {copy.connecting}
          </div>
        )}

        {(slowConnect || connectionTrouble) && (
          <div className="mx-auto w-full max-w-md rounded-[10px] border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-center text-[11px] font-medium leading-relaxed text-amber-700 dark:text-amber-300">
            <p>{isModerator ? copy.networkBlockedTeacher : copy.networkSlow}</p>
            {!isModerator && turnConfigured === false && (
              <p className="mt-1 opacity-90">{copy.networkSlowHint}</p>
            )}
            {isModerator && turnConfigured === false && (
              <Link
                to="/admin"
                className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2.5 py-1 text-[10px] font-bold text-amber-800 hover:bg-amber-500/30 dark:text-amber-200"
              >
                {copy.setupTurn}
              </Link>
            )}
          </div>
        )}

        {participants.length > 8 && (
          <div className="mx-auto max-w-md rounded-[10px] border border-[var(--meet-line-strong)] bg-[var(--meet-surface)] px-3 py-2 text-center text-[11px] font-medium leading-relaxed text-[var(--meet-muted)]">
            {copy.tooManyParticipants}
          </div>
        )}

        {mediaError && (
          <div className="flex flex-wrap items-center justify-center gap-2 rounded-[10px] border border-[var(--meet-line-strong)] bg-[var(--meet-surface)] px-4 py-2.5 text-center text-[11px] font-medium text-[var(--meet-text)]">
            <span>{mediaError}</span>
            <button
              type="button"
              onClick={onRetryMedia}
              className="rounded-md bg-[var(--meet-text)] px-2.5 py-1 text-[10px] font-semibold text-[var(--meet-surface)] hover:opacity-90 cursor-pointer"
            >
              {copy.retryMedia}
            </button>
          </div>
        )}

        {presentationNotice && (
          <div className="rounded-[10px] border border-[var(--meet-line)] bg-[var(--meet-surface)] px-4 py-2.5 text-center text-[11px] font-medium leading-relaxed text-[var(--meet-muted)]">
            {presentationNotice}
          </div>
        )}

        {sharer?.screenStream && (
          <div
            className={`relative overflow-hidden rounded-[var(--meet-radius)] border border-[var(--meet-line)] bg-black ${
              fitAll ? 'h-[56%] min-h-0 w-full shrink-0' : 'aspect-video min-h-[160px]'
            }`}
          >
            <StreamSurface
              stream={sharer.screenStream}
              muted
              fit="contain"
              mirror={mirrorCamera && cameraPresentation}
            />
            <span className="absolute bottom-2 start-2 flex items-center gap-1.5 rounded-md bg-black/65 px-2 py-1 text-[10px] font-medium text-white">
              <ShareIcon className="h-3 w-3" />
              {sharer.screenAudioStream && <Volume2 className="h-3 w-3" aria-hidden="true" />}
              {sharer.displayName}
              <span className="text-white/60">· {sharingLabel}</span>
            </span>
          </div>
        )}

        {!sharer?.screenStream && screenSharing && (
          <div className="flex items-center justify-center gap-2 rounded-[10px] border border-[var(--meet-line)] bg-[var(--meet-surface)] px-4 py-3 text-xs font-medium text-[var(--meet-muted)]">
            <ShareIcon className="h-4 w-4" />
            {sharingLabel}
          </div>
        )}

        {roster.some((person) => !person.isLocal && person.screenAudioStream?.getAudioTracks().length) && (
          <div aria-hidden="true" className="hidden">
            {roster
              .filter((person) => !person.isLocal && person.screenAudioStream?.getAudioTracks().length)
              .map((person) => (
                <AudioSurface key={`screen-audio-${person.id}`} stream={person.screenAudioStream!} />
              ))}
          </div>
        )}

        {roster.some((person) => !person.isLocal && person.mediaStream?.getAudioTracks().length) && (
          <div aria-hidden="true" className="hidden">
            {roster
              .filter((person) => !person.isLocal && person.mediaStream?.getAudioTracks().length)
              .map((person) => (
                <AudioSurface key={`audio-${person.id}`} stream={person.mediaStream!} />
              ))}
          </div>
        )}

        {focused ? (
          <div className={`sabeel-fade-in ${fitAll ? 'flex min-h-0 flex-1 flex-col gap-2' : 'space-y-3'}`}>
            <div className={fitAll ? 'mx-auto min-h-0 w-full flex-1' : 'mx-auto w-full max-w-4xl'}>
              {tileFor(focused, false, fitAll)}
            </div>
            <div className={`flex gap-2 overflow-x-auto ${fitAll ? 'h-[112px] shrink-0' : 'pb-1'}`}>
              {roster.filter((person) => person.id !== focused.id).map((person) => tileFor(person, true))}
            </div>
          </div>
        ) : (
          <div
            className={fitAll ? 'grid min-h-0 flex-1 gap-2' : 'grid gap-3'}
            style={{
              gridTemplateColumns: fitAll
                ? `repeat(${columns}, minmax(0, 1fr))`
                : 'repeat(auto-fit, minmax(min(100%, 168px), 1fr))',
              ...(fitAll ? { gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` } : {}),
            }}
          >
            {roster.map((person) => tileFor(person, false, fitAll))}
          </div>
        )}

        {roster.length === 0 && (
          <Tile
            person={{
              id: 'local',
              displayName: identity.displayName,
              role: 'student',
              isLocal: true,
              isModerator: false,
              presenter,
              raisedHand: handRaised,
              micOn,
              cameraOn,
            }}
            isLocal
            language={language}
            level={0}
            speakingLabel={copy.speakingNow}
            mirror={mirrorCamera}
          />
        )}
      </div>
    </div>
  );
}
