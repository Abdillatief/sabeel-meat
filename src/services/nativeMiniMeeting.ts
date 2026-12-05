import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativeApp } from './appEnvironment';

/** Android picture-in-picture: the actual meeting, outside the app. */

interface NativeMiniMeetingPlugin {
  setActive(options: { active: boolean }): Promise<{ active: boolean }>;
  enter(): Promise<{ active: boolean }>;
  exit(): Promise<{ active: boolean }>;
}

const NativeMiniMeeting = registerPlugin<NativeMiniMeetingPlugin>('NativeMiniMeeting');

export function isNativeMiniSupported(): boolean {
  return isNativeApp() && Capacitor.getPlatform() === 'android';
}

export async function setNativeMeetingActive(active: boolean): Promise<void> {
  if (!isNativeMiniSupported()) return;
  await NativeMiniMeeting.setActive({ active }).catch(() => undefined);
}

export async function enterNativeMini(): Promise<boolean> {
  if (!isNativeMiniSupported()) return false;
  try {
    await NativeMiniMeeting.enter();
    return true;
  } catch {
    return false;
  }
}

export async function exitNativeMini(): Promise<void> {
  if (!isNativeMiniSupported()) return;
  await NativeMiniMeeting.exit().catch(() => undefined);
}
