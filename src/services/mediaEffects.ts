/**
 * Optional camera/microphone effects for the live lesson.
 *
 * Everything runs locally in the browser: the camera frames are drawn to an
 * offscreen canvas and the resulting track is what gets published, while the
 * microphone constraints are applied to the existing track in place. Nothing
 * is uploaded to Firebase and no third-party media server is involved.
 */

import type { MediaEffectSettings } from './meetingPreferences';

export interface ProcessedVideo {
  track: MediaStreamTrack;
  stop: () => void;
  /** False when a real segmentation model could not be loaded. */
  blurAvailable: boolean;
}

type Segmenter = {
  segmentForVideo(video: HTMLVideoElement, time: number): {
    confidenceMasks?: Array<{ getAsCanvas(): HTMLCanvasElement; close?: () => void }>;
  };
  close?: () => void;
};

let segmenterPromise: Promise<Segmenter | null> | null = null;

/** MediaPipe is loaded on demand only when the student enables blur. */
function loadSegmenter(): Promise<Segmenter | null> {
  if (segmenterPromise) return segmenterPromise;
  const bundle = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/vision_bundle.mjs';
  const wasm = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm';
  const model =
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';
  segmenterPromise = (async () => {
    try {
      const url = bundle;
      const vision = (await import(/* @vite-ignore */ url)) as {
        FilesetResolver: {
          forVisionTasks(path: string): Promise<unknown>;
        };
        ImageSegmenter: {
          createFromOptions(fileset: unknown, options: Record<string, unknown>): Promise<Segmenter>;
        };
      };
      const fileset = await vision.FilesetResolver.forVisionTasks(wasm);
      const options = {
        baseOptions: { modelAssetPath: model, delegate: 'GPU' },
        runningMode: 'VIDEO',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      };
      try {
        return await vision.ImageSegmenter.createFromOptions(fileset, options);
      } catch {
        // Older WebViews have no WebGL for the GPU delegate.
        return await vision.ImageSegmenter.createFromOptions(fileset, {
          ...options,
          baseOptions: { modelAssetPath: model, delegate: 'CPU' },
        });
      }
    } catch {
      return null;
    }
  })();
  return segmenterPromise;
}

/**
 * Wrap a camera track with a canvas pipeline. A plain brightness change works
 * everywhere; background blur is added when the segmenter is available.
 */
export async function processVideoTrack(
  source: MediaStreamTrack,
  settings: MediaEffectSettings
): Promise<ProcessedVideo> {
  const video = document.createElement('video');
  video.srcObject = new MediaStream([source]);
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  await video.play().catch(() => undefined);
  await new Promise<void>((resolve) => {
    if (video.videoWidth || source.readyState === 'ended') return resolve();
    const done = () => resolve();
    video.addEventListener('loadedmetadata', done, { once: true });
    window.setTimeout(done, 900);
  });

  const width = Math.min(640, video.videoWidth || 640);
  const height = Math.min(480, video.videoHeight || 480);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return { track: source, stop: () => undefined, blurAvailable: false };

  let segmenter: Segmenter | null = null;
  let foreground: HTMLCanvasElement | null = null;
  let fgCtx: CanvasRenderingContext2D | null = null;
  if (settings.blurBackground) {
    segmenter = await loadSegmenter();
    if (segmenter) {
      foreground = document.createElement('canvas');
      foreground.width = width;
      foreground.height = height;
      fgCtx = foreground.getContext('2d');
    }
  }

  const stream = canvas.captureStream(24);
  const track = stream.getVideoTracks()[0];
  if (track && 'contentHint' in track) (track as CanvasCaptureMediaStreamTrack).contentHint = 'motion';

  let running = true;
  let frame = 0;
  const draw = () => {
    if (!running) return;
    try {
      ctx.filter = `brightness(${settings.brightness}) contrast(${1 + (settings.brightness - 1) * 0.3})`;
      let masked = false;
      if (segmenter && foreground && fgCtx) {
        const result = segmenter.segmentForVideo(video, performance.now());
        const mask = result?.confidenceMasks?.[0];
        if (mask) {
          const maskCanvas = mask.getAsCanvas();
          ctx.save();
          ctx.filter = `blur(14px) brightness(${settings.brightness})`;
          ctx.drawImage(video, 0, 0, width, height);
          ctx.restore();
          fgCtx.clearRect(0, 0, width, height);
          fgCtx.drawImage(video, 0, 0, width, height);
          fgCtx.globalCompositeOperation = 'destination-in';
          fgCtx.drawImage(maskCanvas, 0, 0, width, height);
          fgCtx.globalCompositeOperation = 'source-over';
          ctx.drawImage(foreground, 0, 0, width, height);
          masked = true;
          mask.close?.();
        }
      }
      if (!masked) ctx.drawImage(video, 0, 0, width, height);
      if (track && 'requestFrame' in track) (track as CanvasCaptureMediaStreamTrack).requestFrame();
    } catch {
      // A transient decoder error must not kill the lesson's video.
    }
    frame = window.requestAnimationFrame(draw);
  };
  draw();

  return {
    track,
    blurAvailable: Boolean(segmenter),
    stop: () => {
      running = false;
      window.cancelAnimationFrame(frame);
      video.srcObject = null;
      stream.getTracks().forEach((item) => item.stop());
      segmenter?.close?.();
    },
  };
}

/** Apply the noise-suppression choice to a live microphone track. */
export function applyNoiseCancel(track: MediaStreamTrack | null, enabled: boolean): void {
  if (!track || !track.applyConstraints) return;
  void track
    .applyConstraints({
      noiseSuppression: enabled,
      echoCancellation: enabled,
      // Automatic gain is a loudness control, not noise filtering: keep it on
      // even when the teacher turns noise cancellation off, otherwise a quiet
      // laptop mic reaches the student barely audible.
      autoGainControl: true,
    })
    .catch(() => undefined);
}
