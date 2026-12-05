/**
 * Sabeel role helpers. The server-side source of truth is Firestore rules:
 * `users/{uid}.role` plus the permanent owner UID below. Never trust a role
 * coming from the URL or from a participant document.
 */
export const SABEEL_OWNER_UID = 'M9voBtHHMDWIPCa7Ws1mrJvtuBb2';

/** An approval lasts one teaching day, not just the request that created it. */
export const MEETING_APPROVAL_TTL_MS = 12 * 60 * 60 * 1000;

export function isAdminUid(uid?: string | null): boolean {
  return Boolean(uid && uid === SABEEL_OWNER_UID);
}

export function isAdminRole(role?: string | null, uid?: string | null): boolean {
  return role === 'admin' || isAdminUid(uid);
}

export function isTeacherRole(role?: string | null, uid?: string | null): boolean {
  return role === 'teacher' || isAdminRole(role, uid);
}
