/**
 * Small, local-only choices made before or during a lesson. They are saved on
 * the device so a student does not repeat the same setup every class.
 */

export interface JoinPreferences {
  micOn: boolean;
  cameraOn: boolean;
}

const JOIN_KEY = 'sabeel:join-preferences';
const SHARE_CAMERA_KEY = 'sabeel:share-keep-camera';

const DEFAULT_JOIN: JoinPreferences = {
  // A student who joins should be heard without hunting for a control. The
  // gate shows a live microphone meter and a mute switch before entry, and
  // echo cancellation stays on, so an open mic is safe in a small class.
  micOn: true,
  cameraOn: true,
};

function readFlag(key: string): boolean | undefined {
  try {
    const value = localStorage.getItem(key);
    if (value === 'true') return true;
    if (value === 'false') return false;
  } catch {
    // Storage can be disabled in private mode; defaults still work.
  }
  return undefined;
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage failures — the choice still applies to this visit.
  }
}

export function loadJoinPreferences(): JoinPreferences {
  return {
    // The mic always starts from the default, never from a stale choice.
    micOn: DEFAULT_JOIN.micOn,
    cameraOn: readFlag(`${JOIN_KEY}:camera`) ?? DEFAULT_JOIN.cameraOn,
  };
}

export function saveJoinPreferences(preferences: JoinPreferences): void {
  // The mic choice is intentionally not persisted; only the camera is.
  writeFlag(`${JOIN_KEY}:camera`, preferences.cameraOn);
  try {
    localStorage.removeItem(`${JOIN_KEY}:mic`);
  } catch {
    // Ignore storage failures — the in-memory choice still applies this join.
  }
}

export function loadShareKeepCamera(): boolean {
  return readFlag(SHARE_CAMERA_KEY) ?? true;
}

export function saveShareKeepCamera(keepCamera: boolean): void {
  writeFlag(SHARE_CAMERA_KEY, keepCamera);
}

/** Camera/microphone effects chosen from the in-meeting AV sheet. */
export interface MediaEffectSettings {
  blurBackground: boolean;
  /** 1 = untouched, 1.2 = high, 1.4 = very high. */
  brightness: number;
  noiseCancel: boolean;
  /** Display every camera tile like a mirror. Does not touch the sent stream. */
  mirrorCamera: boolean;
}

const EFFECTS_KEY = 'sabeel:media-effects';

export const DEFAULT_EFFECTS: MediaEffectSettings = {
  blurBackground: false,
  brightness: 1,
  noiseCancel: true,
  mirrorCamera: true,
};

export function loadMediaEffects(): MediaEffectSettings {
  try {
    const raw = localStorage.getItem(EFFECTS_KEY);
    if (!raw) return DEFAULT_EFFECTS;
    const value = JSON.parse(raw) as Partial<MediaEffectSettings>;
    return {
      blurBackground: value.blurBackground === true,
      brightness:
        typeof value.brightness === 'number' && value.brightness >= 1 && value.brightness <= 1.6
          ? value.brightness
          : DEFAULT_EFFECTS.brightness,
      noiseCancel: value.noiseCancel !== false,
      mirrorCamera: value.mirrorCamera !== false,
    };
  } catch {
    return DEFAULT_EFFECTS;
  }
}

export function saveMediaEffects(settings: MediaEffectSettings): void {
  try {
    localStorage.setItem(EFFECTS_KEY, JSON.stringify(settings));
  } catch {
    // The effect still applies for this visit.
  }
}
