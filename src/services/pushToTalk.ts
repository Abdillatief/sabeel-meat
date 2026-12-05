/**
 * Admin-only push-to-talk preference. It lives only on the moderator's device:
 * the room never stores who is holding which key.
 */

import type { LanguageCode } from './jitsi/types';

const ENABLED_KEY = 'sabeel:ptt-enabled';
const HOTKEY_KEY = 'sabeel:ptt-key';

export const DEFAULT_PTT_KEY = 'Space';

export interface PushToTalkSettings {
  enabled: boolean;
  key: string;
}

export function normalizePttKey(key: string): string {
  if (key === ' ') return DEFAULT_PTT_KEY;
  if (key.length === 1) return key.toUpperCase();
  return key;
}

/** Escape and Tab belong to navigation, so they cannot be used as a hotkey. */
export function isAssignablePttKey(key: string): boolean {
  return Boolean(key) && !['Escape', 'Tab', 'Dead', 'Unidentified', 'Process'].includes(key);
}

export function loadPushToTalk(): PushToTalkSettings {
  let enabled = false;
  let key = DEFAULT_PTT_KEY;
  try {
    enabled = localStorage.getItem(ENABLED_KEY) === 'true';
    key = normalizePttKey(localStorage.getItem(HOTKEY_KEY) || DEFAULT_PTT_KEY);
  } catch {
    // Private mode: the feature still works for this visit.
  }
  return { enabled, key: isAssignablePttKey(key) ? key : DEFAULT_PTT_KEY };
}

export function savePushToTalk(settings: PushToTalkSettings): void {
  try {
    localStorage.setItem(ENABLED_KEY, String(settings.enabled));
    localStorage.setItem(HOTKEY_KEY, settings.key);
  } catch {
    // Ignore storage failures; the in-memory state still applies right now.
  }
}

export function formatPttKey(key: string, language: LanguageCode): string {
  const labels: Record<LanguageCode, Record<string, string>> = {
    ar: {
      Space: 'مسافة',
      Control: 'Ctrl',
      ArrowUp: 'سهم لأعلى',
      ArrowDown: 'سهم لأسفل',
      ArrowLeft: 'سهم لليسار',
      ArrowRight: 'سهم لليمين',
    },
    en: {
      Space: 'Space',
      Control: 'Ctrl',
    },
  };
  return labels[language][key] || key;
}
