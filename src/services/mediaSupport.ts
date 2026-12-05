import { isNativeScreenCaptureAvailable } from './nativeScreenCapture';

/**
 * Capability checks for presentation sharing.
 *
 * The Android APK uses a real MediaProjection bridge; desktop browsers use
 * getDisplayMedia(). Only platforms with neither (ordinary Android browsers,
 * older iOS) fall back to sharing the camera at the board/book.
 */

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
