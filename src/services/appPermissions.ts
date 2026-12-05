import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativeApp } from './appEnvironment';

/** One-time startup permission request for the Android app. */

export interface AppPermissionStatus {
  camera: boolean;
  microphone: boolean;
  notifications: boolean;
  overlay: boolean;
}

interface AppPermissionsPlugin {
  status(): Promise<AppPermissionStatus>;
  requestAll(): Promise<AppPermissionStatus>;
  requestOverlay(): Promise<AppPermissionStatus>;
}

const AppPermissions = registerPlugin<AppPermissionsPlugin>('AppPermissions');

export function canRequestAppPermissions(): boolean {
  return isNativeApp() && Capacitor.getPlatform() === 'android';
}

export async function requestAllAppPermissions(): Promise<AppPermissionStatus | null> {
  if (!canRequestAppPermissions()) return null;
  try {
    return await AppPermissions.requestAll();
  } catch {
    return null;
  }
}

export async function getAppPermissionStatus(): Promise<AppPermissionStatus | null> {
  if (!canRequestAppPermissions()) return null;
  try {
    return await AppPermissions.status();
  } catch {
    return null;
  }
}

export async function requestOverlayPermission(): Promise<AppPermissionStatus | null> {
  if (!canRequestAppPermissions()) return null;
  try {
    return await AppPermissions.requestOverlay();
  } catch {
    return null;
  }
}
