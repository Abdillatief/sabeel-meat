/**
 * Small browser-only helpers for the mobile cases WebRTC cannot solve alone:
 * autoplay suspension after a tab is backgrounded, screen sleep and the
 * Android media notification. They never change what is sent to peers.
 */

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

interface WakeLockLike {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
}

let wakeLock: WakeLockSentinelLike | null = null;

/**
 * Chrome/Android and Safari/iOS suspend <audio>/<video> when the page goes
 * away. Replaying them on the first tap and on every return is the only way a
 * normal browser tab can recover without a user-visible "reload" step.
 */
export async function resumeMediaElements(): Promise<boolean> {
  const elements = Array.from(
    document.querySelectorAll<HTMLMediaElement>(
      'audio[data-sabeel-audio="true"], video[data-sabeel-video="true"]'
    )
  );
  const results = await Promise.all(
    elements.map(async (element) => {
      if (!element.paused) return true;
      try {
        await element.play();
        return true;
      } catch {
        // A muted video tile failing to decode must not trigger the sound
        // button — only blocked audio needs a user gesture.
        return element.tagName !== 'AUDIO';
      }
    })
  );
  return results.every(Boolean);
}

/** Watch the events that bring a backgrounded lesson back to life. */
export function watchMediaResume(onResume: () => void): () => void {
  const run = () => {
    void resumeMediaElements();
    onResume();
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') run();
  };
  const events: Array<keyof WindowEventMap> = ['pageshow', 'focus'];
  document.addEventListener('visibilitychange', onVisible);
  events.forEach((event) => window.addEventListener(event, run));
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    events.forEach((event) => window.removeEventListener(event, run));
  };
}

/** Watch only a real user gesture — iOS needs it to unlock audio output. */
export function watchMediaGesture(onGesture: () => void): () => void {
  const run = () => onGesture();
  const events: Array<keyof DocumentEventMap> = ['pointerdown', 'keydown', 'touchend'];
  events.forEach((event) => document.addEventListener(event, run, { passive: true }));
  return () => events.forEach((event) => document.removeEventListener(event, run));
}

/** Keep the screen on during a lesson; wake locks are released when hidden. */
export async function acquireScreenWakeLock(): Promise<void> {
  const api = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
  if (!api || wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await api.request('screen');
  } catch {
    // Permission, low battery or an unsupported browser — media still works.
  }
}

export async function refreshScreenWakeLock(): Promise<void> {
  if (document.visibilityState !== 'visible') return;
  if (!wakeLock || wakeLock.released) await acquireScreenWakeLock();
}

export function releaseScreenWakeLock(): void {
  const current = wakeLock;
  wakeLock = null;
  if (current && !current.released) void current.release().catch(() => undefined);
}

/**
 * Android Chrome shows a media notification for an active MediaSession, which
 * lets students return to the lesson from the lock screen or another app.
 */
export function installMediaSession(title: string, onPlay: () => void): () => void {
  const session = navigator.mediaSession;
  if (!session) return () => undefined;
  try {
    if (typeof MediaMetadata !== 'undefined') {
      session.metadata = new MediaMetadata({ title, artist: 'Sabeel Meet' });
    }
    session.setActionHandler('play', onPlay);
    session.setActionHandler('pause', () => undefined);
    session.playbackState = 'playing';
  } catch {
    // Some browsers expose the object but reject the action handlers.
  }
  return () => {
    try {
      session.setActionHandler('play', null);
      session.setActionHandler('pause', null);
      session.metadata = null;
      session.playbackState = 'none';
    } catch {
      // Nothing to clean up when installation failed halfway.
    }
  };
}
