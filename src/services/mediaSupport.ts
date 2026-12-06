import { isNativeScreenCaptureAvailable } from './nativeScreenCapture';

/**
 * Capability checks for presentation sharing.
 *
 * The Android APK uses a real MediaProjection bridge; desktop browsers use
 * getDisplayMedia(). Only platforms with neither (ordinary Android browsers,
 * older iOS) fall back to sharing the camera at the board/book.
 */

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    ((navigator as Navigator & { platform?: string }).platform === 'MacIntel' &&
      navigator.maxTouchPoints > 1)
  );
}

/**
 * Many students open the invite link from WhatsApp/Instagram/Facebook. Those
 * in-app webviews often block getUserMedia entirely, so the join screen warns
 * and asks them to open a real browser.
 */
export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /(FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|Snapchat|MicroMessenger|TikTok|musical_ly|Twitter\/)/i.test(
    ua
  );
}

/** getDisplayMedia/getUserMedia only exist on HTTPS or localhost. */
export function isSecureMediaContext(): boolean {
  if (typeof window === 'undefined') return true;
  return Boolean(window.isSecureContext);
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } })
    .userAgentData;
  if (typeof uaData?.mobile === 'boolean') return uaData.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function canCaptureDisplay(): boolean {
  if (isNativeScreenCaptureAvailable()) return true;
  if (typeof navigator === 'undefined' || !navigator.mediaDevices) return false;
  return typeof navigator.mediaDevices.getDisplayMedia === 'function';
}

/** True when this device needs the camera-presentation fallback. */
export function needsCameraPresentation(): boolean {
  return !canCaptureDisplay();
}
