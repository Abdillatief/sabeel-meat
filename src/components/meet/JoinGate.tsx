import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Mic, MicOff, MoveRight, TriangleAlert, Video, VideoOff } from 'lucide-react';
import type { LanguageCode } from '../../services/jitsi/types';
import type { JoinPreferences } from '../../services/meetingPreferences';
import { isIOS, isInAppBrowser, isSecureMediaContext } from '../../services/mediaSupport';
import { MEET_COPY } from './copy';
import { MeetBrand } from './MeetBrand';
import { DownloadAppButton } from '../ui/DownloadAppButton';
import { playSound } from '../../services/sound';

interface JoinGateProps {
  language: LanguageCode;
  roomSlug: string;
  initialPrefs: JoinPreferences;
  /** Viewer-only mirror preference from AV settings. */
  mirror?: boolean;
  onSubmit: (name: string, preferences: JoinPreferences) => void;
}

/** The only screen shown before the media room is created. */
export function JoinGate({ language, roomSlug, initialPrefs, mirror = true, onSubmit }: JoinGateProps) {
  const copy = MEET_COPY[language];
  const insecureContext = !isSecureMediaContext();
  const inAppBrowser = isInAppBrowser();
  const ios = isIOS();

  const [name, setName] = useState('');
  const [preferences, setPreferences] = useState(initialPrefs);
  // iOS refuses getUserMedia before a real tap, so there the student starts the
  // preview explicitly instead of seeing a failed permission prompt on load.
  const [previewRequested, setPreviewRequested] = useState(!ios);
  // Incrementing this re-runs the request even when previewRequested is already
  // true — the old retry button only toggled a preference and never re-asked.
  const [previewTick, setPreviewTick] = useState(0);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState(false);
  const [micError, setMicError] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const previewRef = useRef<HTMLVideoElement | null>(null);

  const retryPreview = () => {
    setPreviewRequested(true);
    setPreviewTick((value) => value + 1);
  };

  // Camera first, then microphone. Phones refuse two simultaneous
  // getUserMedia calls, which is why the two requests used to fail together.
  useEffect(() => {
    if (!previewRequested) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(preferences.cameraOn);
      setMicError(preferences.micOn);
      return;
    }

    let cancelled = false;
    let camera: MediaStream | null = null;
    let mic: MediaStream | null = null;

    void (async () => {
      if (preferences.cameraOn) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          camera = stream;
          setCameraError(false);
          setCameraStream(stream);
        } catch {
          if (!cancelled) {
            setCameraError(true);
            setCameraStream(null);
          }
        }
      } else {
        setCameraError(false);
        setCameraStream(null);
      }

      if (cancelled) return;

      if (preferences.micOn) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          mic = stream;
          setMicError(false);
          setMicStream(stream);
        } catch {
          if (!cancelled) {
            setMicError(true);
            setMicStream(null);
          }
        }
      } else {
        setMicError(false);
        setMicStream(null);
      }
    })();

    return () => {
      cancelled = true;
      camera?.getTracks().forEach((track) => track.stop());
      mic?.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
      setMicStream(null);
      setCameraError(false);
      setMicError(false);
    };
  }, [previewRequested, previewTick, preferences.micOn, preferences.cameraOn]);

  useEffect(() => {
    const video = previewRef.current;
    if (!video) return;
    if (video.srcObject !== cameraStream) video.srcObject = cameraStream;
    void video.play().catch(() => undefined);
    return () => {
      if (video) video.srcObject = null;
    };
  }, [cameraStream]);

  // A live meter is the fastest way for a student to know the mic works.
  useEffect(() => {
    const track = micStream?.getAudioTracks()[0];
    if (!track || typeof AudioContext === 'undefined') {
      setMicLevel(0);
      return;
    }
    const context = new AudioContext();
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const buffer = new Uint8Array(analyser.frequencyBinCount);
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(buffer);
      let peak = 0;
      for (let index = 0; index < buffer.length; index += 1) {
        peak = Math.max(peak, Math.abs(buffer[index] - 128) / 128);
      }
      setMicLevel(Math.min(1, peak * 2.2));
    }, 120);
    return () => {
      window.clearInterval(timer);
      source.disconnect();
      void context.close().catch(() => undefined);
      setMicLevel(0);
    };
  }, [micStream]);

  const togglePreference = (key: keyof JoinPreferences) => {
    playSound('click');
    setPreviewRequested(true);
    setPreviewTick((value) => value + 1);
    setPreferences((current) => ({ ...current, [key]: !current[key] }));
  };

  const toggleClass = (on: boolean) =>
    `sabeel-tap flex min-h-[52px] flex-1 items-center gap-2 rounded-[10px] border px-3 text-[12px] font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] ${
      on
        ? 'border-[var(--meet-line-strong)] bg-[var(--meet-surface)] text-[var(--meet-text)]'
        : 'border-[var(--meet-line)] bg-[var(--meet-surface-2)] text-[var(--meet-muted)]'
    }`;

  return (
    <div className="min-h-dvh bg-[var(--meet-canvas)] text-[var(--meet-text)] grid place-items-center p-4">
      <main className="w-full max-w-[440px]">
        <div className="rounded-[16px] border border-[var(--meet-line)] bg-[var(--meet-surface)] p-6 shadow-[var(--meet-shadow)] sm:p-8">
          <div className="flex items-start justify-between gap-3">
            <MeetBrand />
            <DownloadAppButton language={language} tone="meet" compact />
          </div>

          <h1 className="mt-6 text-[26px] font-semibold leading-tight text-[var(--meet-text)]">
            {copy.joinTitle}
          </h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--meet-muted)]">
            {copy.brandSubtitle}
          </p>

          <p
            dir="ltr"
            className="mt-4 inline-block rounded-md border border-[var(--meet-line)] bg-[var(--meet-surface-2)] px-2.5 py-1 text-[11px] text-[var(--meet-muted)]"
          >
            {`/meet/${roomSlug}`}
          </p>

          {(insecureContext || inAppBrowser) && (
            <div className="mt-4 space-y-2">
              {insecureContext && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-[10px] border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300"
                >
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {copy.insecureWarning}
                </p>
              )}
              {inAppBrowser && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-[10px] border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300"
                >
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {copy.inAppWarning}
                </p>
              )}
            </div>
          )}

          <p className="mt-4 flex items-start gap-2 rounded-[10px] border border-[var(--meet-line)] bg-[var(--meet-surface-2)] px-3 py-2 text-[11px] leading-relaxed text-[var(--meet-muted)]">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {copy.backgroundMediaWarning}
          </p>

          <form
            className="mt-6 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              playSound('click');
              // Release both devices before the room opens the same ones.
              cameraStream?.getTracks().forEach((track) => track.stop());
              micStream?.getTracks().forEach((track) => track.stop());
              setCameraStream(null);
              setMicStream(null);
              onSubmit(name, preferences);
            }}
          >
            <div>
              <label htmlFor="sabeel-name" className="mb-2 block text-[12px] font-medium">
                {copy.nameLabel}
              </label>
              <input
                id="sabeel-name"
                autoFocus
                dir="auto"
                value={name}
                maxLength={100}
                onChange={(event) => setName(event.target.value)}
                placeholder={copy.namePlaceholder}
                className="w-full rounded-[10px] border border-[var(--meet-line-strong)] bg-[var(--meet-surface)] px-3 py-3 text-[13px] text-[var(--meet-text)] placeholder:text-[var(--meet-faint)] outline-none transition focus:border-[var(--meet-accent-text)] focus:ring-2 focus:ring-[var(--meet-accent-line)]"
              />
              <p className="mt-1.5 text-[11px] text-[var(--meet-faint)]">{copy.defaultHint}</p>
            </div>

            <div className="rounded-[12px] border border-[var(--meet-line)] bg-[var(--meet-surface-2)] p-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[12px] font-medium text-[var(--meet-text)]">{copy.deviceSetup}</h2>
                <span className="text-[10px] text-[var(--meet-faint)]">{copy.previewTitle}</span>
              </div>

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  aria-pressed={preferences.micOn}
                  onClick={() => togglePreference('micOn')}
                  className={toggleClass(preferences.micOn)}
                >
                  {preferences.micOn ? <Mic className="h-4 w-4 shrink-0" /> : <MicOff className="h-4 w-4 shrink-0" />}
                  <span className="flex-1 text-start">
                    {preferences.micOn ? copy.mic : copy.micOff}
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={preferences.cameraOn}
                  onClick={() => togglePreference('cameraOn')}
                  className={toggleClass(preferences.cameraOn)}
                >
                  {preferences.cameraOn ? <Video className="h-4 w-4 shrink-0" /> : <VideoOff className="h-4 w-4 shrink-0" />}
                  <span className="flex-1 text-start">
                    {preferences.cameraOn ? copy.cameraOnLabel : copy.cameraOffLabel}
                  </span>
                </button>
              </div>

              {preferences.micOn && (
                <div className="mt-2.5">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--meet-line)]">
                      <div
                        className="h-full rounded-full bg-[var(--meet-accent-text)] transition-[width] duration-100"
                        style={{ width: `${Math.round(micLevel * 100)}%` }}
                      />
                    </div>
                    <span className="w-16 text-end text-[10px] text-[var(--meet-faint)]">
                      {micError
                        ? copy.previewBlocked
                        : !micStream
                          ? copy.micOpening
                          : micLevel > 0.05
                            ? copy.speakingNow
                            : copy.mic}
                    </span>
                  </div>
                  {micError && (
                    <button
                      type="button"
                      onClick={retryPreview}
                      className="mt-1.5 text-[10px] font-semibold text-[var(--meet-accent-text)] underline cursor-pointer"
                    >
                      {copy.previewRetryAll}
                    </button>
                  )}
                  <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--meet-faint)]">
                    {copy.micEchoHint}
                  </p>
                </div>
              )}

              {preferences.cameraOn && (
                <div className="mt-2.5 overflow-hidden rounded-[10px] border border-[var(--meet-line)] bg-black">
                  <div className="relative aspect-video w-full">
                    {cameraStream ? (
                      <video
                        ref={previewRef}
                        playsInline
                        muted
                        className={`absolute inset-0 h-full w-full object-cover ${mirror ? 'sabeel-mirror' : ''}`}
                      />
                    ) : (
                      <div className="absolute inset-0 grid place-items-center gap-2 px-4 text-center">
                        {cameraError ? (
                          <>
                            <p className="text-[10px] leading-relaxed text-white/70">{copy.previewBlocked}</p>
                            <button
                              type="button"
                              onClick={retryPreview}
                              className="rounded-md bg-white px-2.5 py-1.5 text-[10px] font-semibold text-black cursor-pointer"
                            >
                              {copy.previewRetry}
                            </button>
                          </>
                        ) : !previewRequested ? (
                          <button
                            type="button"
                            onClick={retryPreview}
                            className="flex items-center gap-1.5 rounded-md bg-white px-3 py-2 text-[10px] font-semibold text-black cursor-pointer"
                          >
                            <MoveRight className="h-3.5 w-3.5" aria-hidden="true" />
                            {copy.previewTap}
                          </button>
                        ) : (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin text-white/60" />
                            <p className="text-[10px] text-white/60">{copy.previewTap}</p>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="sabeel-tap flex w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--meet-text)] px-4 py-3.5 text-[13px] font-semibold text-[var(--meet-surface)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] cursor-pointer"
            >
              {copy.enter}
              <ArrowRight className="h-4 w-4 rtl:-scale-x-100" />
            </button>
            <p className="text-center text-[10px] leading-relaxed text-[var(--meet-faint)]">
              {copy.deviceHint}
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
