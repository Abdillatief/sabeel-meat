import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativeApp } from './appEnvironment';

/** Installed APK version, used to stop showing an update after it is installed. */

interface AppInfoPlugin {
  version(): Promise<{ code: number; name: string }>;
}

const AppInfo = registerPlugin<AppInfoPlugin>('AppInfo');

export interface InstalledAppVersion {
  code: number;
  name: string;
}

export async function getInstalledAppVersion(): Promise<InstalledAppVersion | null> {
  if (!isNativeApp() || Capacitor.getPlatform() !== 'android') return null;
  try {
    return await AppInfo.version();
  } catch {
    return null;
  }
}
