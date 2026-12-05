import { Capacitor } from '@capacitor/core';

type AppNavigator = Navigator & { standalone?: boolean };

/**
 * True when Sabeel is running inside its own app shell — the Android APK or a
 * home-screen PWA — rather than in a normal browser tab. Download/install
 * calls to action must be hidden in those cases.
 */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function isRunningInApp(): boolean {
  if (typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return true;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as AppNavigator).standalone === true
  );
}
