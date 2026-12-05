import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativeApp } from './appEnvironment';

/**
 * The Android APK has a real MediaProjection bridge. It sends JPEG frames to
 * the WebView, which turns them into a canvas-backed MediaStream track so the
 * existing presenter pipeline works unchanged. The same canvas builder serves
 * both the in-app toolbar and the floating share chip used from Android PiP.
 */

interface FrameEvent {
  data: string;
}

interface CaptureStartedEvent {
  width?: number;
  height?: number;
}

interface NativeScreenCapturePlugin {
  isAvailable(): Promise<{ available: boolean }>;
  start(): Promise<{ started: boolean; width?: number; height?: number }>;
  stop(): Promise<void>;
  addListener(
    eventName: 'frame' | 'externalStarted' | 'externalStopped' | 'externalCancelled',
    listener: (event: FrameEvent | CaptureStartedEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const ScreenCapture = registerPlugin<NativeScreenCapturePlugin>('ScreenCapture');

export function isNativeScreenCaptureAvailable(): boolean {
  return isNativeApp() && Capacitor.getPlatform() === 'android';
}

export interface NativeScreenSession {
  track: MediaStreamTrack;
  stop: () => Promise<void>;
}

export interface ExternalCaptureHandlers {
  /** Native consent was accepted and the capture service is already running. */
  onStarted: (session: NativeScreenSession) => void | Promise<void>;
  /** The widget or Android stopped the projection. */
  onStopped?: () => void | Promise<void>;
}

type CaptureSize = { width?: number; height?: number };

// A widget-approved session is handed to the presenter hook through this slot.
// The hook then calls the ordinary share action, which consumes the already
// granted capture instead of opening the system consent sheet a second time.
let queuedExternalSession: NativeScreenSession | null = null;

export function queueExternalCapture(session: NativeScreenSession): void {
  const previous = queuedExternalSession;
  queuedExternalSession = session;
  if (previous && previous !== session) void previous.stop().catch(() => undefined);
}

async function createCanvasSession(started: CaptureSize = {}): Promise<NativeScreenSession> {
  const canvas = document.createElement('canvas');
  canvas.width = started.width || 1280;
  canvas.height = started.height || 720;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable');
  context.fillStyle = '#121212';
  context.fillRect(0, 0, canvas.width, canvas.height);

  let listenerHandle: { remove: () => Promise<void> } | null = null;
  let stopped = false;
  let sized = Boolean(started.width && started.height);
  let decoding = false;
  let requestFrame: (() => void) | null = null;

  const onFrame = (event: FrameEvent | CaptureStartedEvent) => {
    const data = (event as FrameEvent).data;
    if (stopped || decoding || !data) return;
    decoding = true;
    const image = new Image();
    image.onload = () => {
      decoding = false;
      if (stopped) return;
      if (!sized && image.naturalWidth > 0 && image.naturalHeight > 0) {
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        sized = true;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      // Deliver this frame immediately instead of waiting for a timer sample.
      requestFrame?.();
    };
    image.onerror = () => {
      decoding = false;
    };
    image.src = `data:image/jpeg;base64,${data}`;
  };

  listenerHandle = await ScreenCapture.addListener('frame', onFrame);
  // Push only frames the native bridge actually delivered. A timer-based
  // capture queues stale copies of the canvas and the audience sees a lag.
  let stream = canvas.captureStream(0);
  let track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  if ('contentHint' in track) track.contentHint = 'motion';
  if (typeof track.requestFrame === 'function') {
    requestFrame = () => track.requestFrame();
  } else {
    // Older WebViews do not expose requestFrame — keep the timed fallback.
    track.stop();
    stream = canvas.captureStream(24);
    track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  }

  return {
    track,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      await listenerHandle?.remove().catch(() => undefined);
      await ScreenCapture.stop().catch(() => undefined);
      stream.getTracks().forEach((item) => item.stop());
    },
  };
}

/** Opens Android's screen-capture consent sheet and resolves with a video track. */
export async function startNativeScreenCapture(): Promise<NativeScreenSession> {
  if (queuedExternalSession) {
    const session = queuedExternalSession;
    queuedExternalSession = null;
    return session;
  }
  const started = await ScreenCapture.start();
  return createCanvasSession(started);
}

/**
 * Listen for a share started from the floating widget. The native side has
 * already opened the system consent sheet and started ScreenCaptureService;
 * this function only materialises the WebView track and hands it to the hook.
 */
export function watchExternalScreenCapture(handlers: ExternalCaptureHandlers): () => void {
  let disposed = false;
  let active: NativeScreenSession | null = null;
  const handles: Array<{ remove: () => Promise<void> }> = [];

  const register = async () => {
    const started = await ScreenCapture.addListener(
      'externalStarted',
      (event: CaptureStartedEvent | FrameEvent) => {
        if (disposed) return;
        const size = event as CaptureStartedEvent;
        void (async () => {
          const previous = active;
          active = null;
          await previous?.stop().catch(() => undefined);
          const session = await createCanvasSession({
            width: size.width,
            height: size.height,
          });
          if (disposed) {
            await session.stop().catch(() => undefined);
            return;
          }
          active = session;
          await handlers.onStarted(session);
        })().catch(() => undefined);
      }
    );
    const stopped = await ScreenCapture.addListener('externalStopped', () => {
      if (disposed) return;
      void (async () => {
        const current = active;
        active = null;
        await current?.stop().catch(() => undefined);
        await handlers.onStopped?.();
      })().catch(() => undefined);
    });
    if (disposed) {
      await Promise.all([
        started.remove().catch(() => undefined),
        stopped.remove().catch(() => undefined),
      ]);
      return;
    }
    handles.push(started, stopped);
  };
  void register();

  return () => {
    disposed = true;
    handles.forEach((handle) => void handle.remove().catch(() => undefined));
    const current = active;
    active = null;
    void current?.stop().catch(() => undefined);
  };
}
