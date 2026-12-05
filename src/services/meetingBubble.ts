import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativeApp } from './appEnvironment';

/**
 * Android-only meeting keep-alive. The foreground service starts as soon as a
 * lesson joins (Android 14+ requires that), while the draggable badge and the
 * screen-share chip are opt-in overlays layered on top of it.
 */

interface MeetingBubblePlugin {
  start(options: { label: string }): Promise<{ started: boolean }>;
  showBubble(options: { label: string }): Promise<{ shown: boolean }>;
  hideBubble(): Promise<void>;
  showShareChip(): Promise<{ shown: boolean }>;
  hideShareChip(): Promise<void>;
  setSharing(options: { sharing: boolean }): Promise<void>;
  syncTypes(): Promise<void>;
  update(options: { label: string; speaking: boolean }): Promise<void>;
  stop(): Promise<void>;
}

const MeetingBubble = registerPlugin<MeetingBubblePlugin>('MeetingBubble');

const ENABLED_KEY = 'sabeel:bubble-enabled';

export function isMeetingBubbleSupported(): boolean {
  return isNativeApp() && Capacitor.getPlatform() === 'android';
}

export function isMeetingBubbleEnabled(): boolean {
  if (!isMeetingBubbleSupported()) return false;
  try {
    // The bubble is part of the normal lesson experience: it is on by
    // default and only an explicit opt-out stores 'false'.
    return localStorage.getItem(ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setMeetingBubbleEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Storage can be disabled; the bubble then only lasts for this visit.
  }
}

/** Start the foreground service while the app is still in the foreground. */
export async function startMeetingBubble(label: string): Promise<boolean> {
  if (!isMeetingBubbleSupported()) return false;
  try {
    await MeetingBubble.start({ label });
    return true;
  } catch {
    return false;
  }
}

/** Show the off-screen badge. Requires SYSTEM_ALERT_WINDOW on Android 10+. */
export async function showMeetingBubble(label: string): Promise<boolean> {
  if (!isMeetingBubbleSupported()) return false;
  try {
    await MeetingBubble.showBubble({ label });
    return true;
  } catch {
    return false;
  }
}

export async function hideMeetingBubble(): Promise<void> {
  if (!isMeetingBubbleSupported()) return;
  await MeetingBubble.hideBubble().catch(() => undefined);
}

/** Floating share control used from Android PiP. */
export async function showMeetingShareChip(): Promise<boolean> {
  if (!isMeetingBubbleSupported()) return false;
  try {
    await MeetingBubble.showShareChip();
    return true;
  } catch {
    return false;
  }
}

export async function hideMeetingShareChip(): Promise<void> {
  if (!isMeetingBubbleSupported()) return;
  await MeetingBubble.hideShareChip().catch(() => undefined);
}

export async function setMeetingShareChipState(sharing: boolean): Promise<void> {
  if (!isMeetingBubbleSupported()) return;
  await MeetingBubble.setSharing({ sharing }).catch(() => undefined);
}

/** Re-declare FGS types after mic/camera state changes. */
export async function syncMeetingBubbleTypes(): Promise<void> {
  if (!isMeetingBubbleSupported()) return;
  await MeetingBubble.syncTypes().catch(() => undefined);
}

export async function updateMeetingBubble(label: string, speaking: boolean): Promise<void> {
  if (!isMeetingBubbleSupported()) return;
  await MeetingBubble.update({ label, speaking }).catch(() => undefined);
}

export async function stopMeetingBubble(): Promise<void> {
  if (!isMeetingBubbleSupported()) return;
  await MeetingBubble.stop().catch(() => undefined);
}
