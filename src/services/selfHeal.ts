/**
 * Automatic recovery for a meeting page that cannot connect.
 *
 * A live lesson registers a `beforeunload` guard, so a plain reload would sit
 * behind a "leave site?" prompt that nobody answers — the student stays stuck
 * and the teacher sees a silent participant. This flag lets the recovery reload
 * through while every other navigation keeps its confirmation.
 */
let healing = false;

export function selfHealInProgress(): boolean {
  return healing;
}

export function reloadForSelfHeal(): void {
  healing = true;
  window.setTimeout(() => window.location.reload(), 0);
}
