/** Local presence hint shared by every meeting engine. */

/**
 * True when the student's lesson screen is not actually in front of them.
 * A hidden tab, a blurred window, system PiP and the Android bubble all count:
 * the moderator needs to see that the student left the app screen while the
 * lesson is still running.
 */
export function isAppAway(): boolean {
  if (typeof document === 'undefined') return false;
  return document.visibilityState === 'hidden' || !document.hasFocus();
}
