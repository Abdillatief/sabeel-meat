/**
 * Playback for the other side's microphone.
 *
 * A laptop mic two metres from the teacher arrives far too quiet on a student's
 * phone, and `<audio>.volume` stops at 1, so the only lever left is a gain
 * stage. The stream is routed through WebAudio with a fixed boost followed by a
 * limiter, which lifts quiet speech without clipping loud bursts. If the audio
 * graph cannot start (autoplay policy, old WebView), the plain element keeps
 * playing exactly as before — this must never make a lesson silent.
 */

const BOOST = 2.4;

let sharedContext: AudioContext | null = null;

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

/**
 * Attach `stream` to `element` and play it as loud as the browser allows.
 * Returns a cleanup function for the effect that called it.
 */
export function playRemoteAudio(element: HTMLAudioElement, stream: MediaStream): () => void {
  const tracks = stream.getAudioTracks();
  const audioStream = new MediaStream(tracks);
  let detached = false;

  // The plain element is the safety net: it plays from the start and stays
  // audible whenever the boosted graph is not running.
  element.srcObject = audioStream;
  element.autoplay = true;
  element.muted = false;
  element.volume = 1;
  void element.play().catch(() => undefined);

  const context = getContext();
  if (!context || tracks.length === 0) {
    return () => {
      detached = true;
      element.srcObject = null;
    };
  }

  let source: MediaStreamAudioSourceNode | null = null;
  let gain: GainNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;

  const onStateChange = () => {
    if (!context || detached) return;
    // When the tab is backgrounded some browsers suspend the graph; fall back
    // to the element so the student keeps hearing the lesson.
    element.muted = context.state === 'running';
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
    // A resume without a user gesture may be refused; the element is then the
    // one that is heard, which is the previous behaviour.
    void context
      .resume()
      .then(onStateChange)
      .catch(() => undefined);
  } catch {
    // Keep the plain element path.
  }

  return () => {
    detached = true;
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
