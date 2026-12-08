/**
 * Playback for the other side's microphone.
 *
 * A laptop mic two metres from the teacher arrives far too quiet on a student's
 * phone, and `<audio>.volume` stops at 1, so the only lever left is a gain
 * stage. The stream is routed through WebAudio with a fixed boost followed by a
 * limiter, which lifts quiet speech without clipping loud bursts. If the audio
 * graph cannot start (autoplay policy, old WebView), the plain element keeps
 * playing exactly as before — this must never make a lesson silent.
 *
 * The same graph also owns output routing: the lesson starts on the device's
 * loudspeaker and the student can move it to the earpiece or a paired Bluetooth
 * headset. `AudioContext.setSinkId` covers the boosted path; browsers without it
 * fall back to the element, which still routes by `setSinkId`.
 */

const BOOST = 2.4;

type SinkCapableContext = AudioContext & { setSinkId?: (deviceId: string) => Promise<void> };
type SinkCapableElement = HTMLMediaElement & { setSinkId?: (deviceId: string) => Promise<void> };

interface Player {
  element: HTMLMediaElement;
  context: AudioContext | null;
}

let sharedContext: AudioContext | null = null;
let sinkId = 'default';
const players = new Set<Player>();

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedContext) sharedContext = new Ctor();
    return sharedContext;
  } catch {
    return null;
  }
}

function elementSupportsSink(element: HTMLMediaElement): boolean {
  return typeof (element as SinkCapableElement).setSinkId === 'function';
}

function contextSupportsSink(context: AudioContext | null): boolean {
  return Boolean(context && typeof (context as SinkCapableContext).setSinkId === 'function');
}

/** True when the plain element has to be the one that is heard. */
function useElement(player: Player): boolean {
  if (!player.context) return true;
  // A chosen device the graph cannot follow must be routed by the element.
  if (sinkId !== 'default' && !contextSupportsSink(player.context)) return true;
  return player.context.state !== 'running';
}

function sync(player: Player) {
  player.element.muted = !useElement(player);
}

function sendSinkEverywhere(deviceId: string) {
  const context = sharedContext as SinkCapableContext | null;
  if (context && contextSupportsSink(context)) {
    void context.setSinkId?.(deviceId).catch(() => undefined);
  }
  players.forEach((player) => {
    if (!elementSupportsSink(player.element)) return;
    void (player.element as SinkCapableElement).setSinkId?.(deviceId).catch(() => undefined);
  });
}

/**
 * Route every lesson audio surface to `deviceId` ('default' = the device's own
 * loudspeaker). Safe to call before any speaker exists.
 */
export function setRemoteAudioSink(deviceId: string): void {
  sinkId = deviceId || 'default';
  sendSinkEverywhere(sinkId);
  players.forEach(sync);
}

export function getRemoteAudioSink(): string {
  return sinkId;
}

/**
 * Attach `stream` to `element` and play it as loud as the browser allows.
 * Returns a cleanup function for the effect that called it.
 */
export function playRemoteAudio(element: HTMLAudioElement, stream: MediaStream): () => void {
  const tracks = stream.getAudioTracks();
  const audioStream = new MediaStream(tracks);

  // The plain element is the safety net: it plays from the start and stays
  // audible whenever the boosted graph is not running.
  element.srcObject = audioStream;
  element.autoplay = true;
  element.muted = false;
  element.volume = 1;
  void element.play().catch(() => undefined);
  if (elementSupportsSink(element)) {
    void (element as SinkCapableElement).setSinkId?.(sinkId).catch(() => undefined);
  }

  const context = tracks.length > 0 ? getContext() : null;
  const player: Player = { element, context };

  if (!context) {
    return () => {
      element.srcObject = null;
    };
  }

  let source: MediaStreamAudioSourceNode | null = null;
  let gain: GainNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;

  const onStateChange = () => {
    if (!players.has(player)) return;
    // When the tab is backgrounded some browsers suspend the graph; fall back
    // to the element so the student keeps hearing the lesson.
    sync(player);
  };

  try {
    source = context.createMediaStreamSource(audioStream);
    gain = context.createGain();
    gain.gain.value = BOOST;
    limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    source.connect(gain);
    gain.connect(limiter);
    limiter.connect(context.destination);
    context.addEventListener('statechange', onStateChange);
    players.add(player);
    // A resume without a user gesture may be refused; the element is then the
    // one that is heard, which is the previous behaviour.
    void context
      .resume()
      .then(onStateChange)
      .catch(() => undefined);
    sendSinkEverywhere(sinkId);
  } catch {
    // Keep the plain element path.
    context.removeEventListener('statechange', onStateChange);
    return () => {
      element.srcObject = null;
    };
  }

  return () => {
    players.delete(player);
    context.removeEventListener('statechange', onStateChange);
    try {
      source?.disconnect();
      gain?.disconnect();
      limiter?.disconnect();
    } catch {
      // Already torn down.
    }
    element.srcObject = null;
  };
}
