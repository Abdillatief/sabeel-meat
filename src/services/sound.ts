/**
 * Sabeel Meet sound effects.
 *
 * Everything is synthesised with the Web Audio API — no files, no third-party
 * assets, no network requests. Audio is unlocked on the first real user gesture
 * so mobile browsers never block it. All sounds are short and quiet by design.
 */

export type SoundName =
  | 'click'
  | 'join'
  | 'leave'
  | 'request'
  | 'approve'
  | 'message'
  | 'reaction'
  | 'hand'
  | 'kick'
  | 'board'
  | 'error';

const STORAGE_KEY = 'sabeel_sound_enabled';
const VOLUME = 0.055;

let context: AudioContext | null = null;
let enabled = true;
let unlocked = false;

try {
  enabled = localStorage.getItem(STORAGE_KEY) !== 'off';
} catch {
  enabled = true;
}

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!context) {
    const Ctor = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      context = new Ctor();
    } catch {
      return null;
    }
  }
  if (context.state === 'suspended') void context.resume().catch(() => undefined);
  return context;
}

/** Call once from a user gesture to satisfy mobile autoplay policies. */
export function unlockSound(): void {
  if (unlocked) return;
  unlocked = true;
  getContext();
}

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(value: boolean): void {
  enabled = value;
  try {
    localStorage.setItem(STORAGE_KEY, value ? 'on' : 'off');
  } catch {
    // Storage may be disabled in private mode; the in-memory flag still works.
  }
  if (value) unlockSound();
}

interface Tone {
  frequency: number;
  start: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
}

const PATTERNS: Record<SoundName, Tone[]> = {
  click: [{ frequency: 620, start: 0, duration: 0.045, type: 'sine', gain: 0.5 }],
  join: [
    { frequency: 520, start: 0, duration: 0.09, type: 'sine' },
    { frequency: 780, start: 0.09, duration: 0.13, type: 'sine' },
  ],
  leave: [
    { frequency: 660, start: 0, duration: 0.09, type: 'sine' },
    { frequency: 420, start: 0.09, duration: 0.14, type: 'sine' },
  ],
  request: [
    { frequency: 740, start: 0, duration: 0.11, type: 'sine' },
    { frequency: 990, start: 0.13, duration: 0.16, type: 'sine' },
  ],
  approve: [
    { frequency: 523, start: 0, duration: 0.1, type: 'sine' },
    { frequency: 659, start: 0.09, duration: 0.1, type: 'sine' },
    { frequency: 880, start: 0.18, duration: 0.19, type: 'sine' },
  ],
  message: [{ frequency: 880, start: 0, duration: 0.09, type: 'triangle', gain: 0.7 }],
  reaction: [
    { frequency: 700, start: 0, duration: 0.06, type: 'triangle', gain: 0.8 },
    { frequency: 1050, start: 0.05, duration: 0.09, type: 'sine', gain: 0.6 },
  ],
  hand: [
    { frequency: 480, start: 0, duration: 0.07, type: 'triangle', gain: 0.7 },
    { frequency: 720, start: 0.07, duration: 0.1, type: 'triangle', gain: 0.6 },
  ],
  kick: [
    { frequency: 380, start: 0, duration: 0.1, type: 'sawtooth', gain: 0.5 },
    { frequency: 240, start: 0.1, duration: 0.16, type: 'sawtooth', gain: 0.45 },
  ],
  board: [
    { frequency: 900, start: 0, duration: 0.06, type: 'sine', gain: 0.6 },
    { frequency: 620, start: 0.06, duration: 0.12, type: 'sine', gain: 0.5 },
  ],
  error: [
    { frequency: 300, start: 0, duration: 0.1, type: 'square', gain: 0.35 },
    { frequency: 220, start: 0.11, duration: 0.13, type: 'square', gain: 0.3 },
  ],
};

/** Play a named effect. Silently no-ops before audio is unlocked or when muted. */
export function playSound(name: SoundName): void {
  if (!enabled || !unlocked) return;
  const ctx = getContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  PATTERNS[name].forEach((tone) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = tone.type || 'sine';
    oscillator.frequency.setValueAtTime(tone.frequency, now + tone.start);
    const peak = VOLUME * (tone.gain ?? 1);
    gain.gain.setValueAtTime(0.0001, now + tone.start);
    gain.gain.exponentialRampToValueAtTime(peak, now + tone.start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(now + tone.start);
    oscillator.stop(now + tone.start + tone.duration + 0.02);
  });
}
