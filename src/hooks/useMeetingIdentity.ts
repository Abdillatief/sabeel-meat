import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { isTeacherRole } from '../services/roles';
import type { MeetingIdentity, MeetingRole } from '../services/jitsi/types';

const NAME_STORAGE_KEY = 'sabeel_display_name';
const AUTH_STORAGE_KEY = 'sabeel_meet_auth';
const DEFAULT_NAME = 'Sabeel Student';

interface UrlIdentity {
  displayName?: string;
  email?: string;
  avatar?: string;
  role?: MeetingRole;
  roleLocked: boolean;
  title?: string;
  jwt?: string;
}

const IDENTITY_PARAMS = [
  'name',
  'displayName',
  'role',
  'email',
  'avatar',
  'title',
  'jwt',
];

// The query string is stripped immediately, so a remount (HMR, router
// transition) must reuse the identity already read from the original URL.
const identityCache = new Map<string, UrlIdentity>();

function cleanIdentityUrl(): string {
  const url = new URL(window.location.href);
  IDENTITY_PARAMS.forEach((key) => url.searchParams.delete(key));
  return url.pathname + url.search + url.hash;
}

/** Reads identity from URL / host app, then removes it from history/referrers. */
function readIdentitySources(): UrlIdentity {
  const params = new URLSearchParams(window.location.search);
  const hasIdentityParams = IDENTITY_PARAMS.some((key) => params.has(key));
  if (!hasIdentityParams) {
    const cached = identityCache.get(cleanIdentityUrl());
    if (cached) return cached;
  }
  const payload = {
    ...(window.__SABEEL_MEET_AUTH__ ?? {}),
    ...readStoredPayload(),
  };

  const displayName =
    params.get('name')?.trim() ||
    params.get('displayName')?.trim() ||
    payload.displayName?.trim();

  const rawRole = params.get('role') || payload.role || '';
  const role = toMeetingRole(rawRole);
  const jwt = payload.jwt?.trim();

  const result: UrlIdentity = {
    displayName,
    email: params.get('email')?.trim() || payload.email,
    avatar: params.get('avatar')?.trim() || payload.avatar,
    role: role ?? undefined,
    roleLocked: Boolean(rawRole),
    title: params.get('title')?.trim(),
    jwt,
  };
  identityCache.set(cleanIdentityUrl(), result);

  const clean = new URL(window.location.href);
  let changed = false;
  IDENTITY_PARAMS.forEach((key) => {
    if (clean.searchParams.has(key)) {
      clean.searchParams.delete(key);
      changed = true;
    }
  });
  if (changed) {
    window.history.replaceState(null, '', clean.pathname + clean.search + clean.hash);
  }

  return result;
}

function readStoredPayload(): Partial<MeetingIdentity> {
  try {
    const raw = sessionStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<MeetingIdentity>) : {};
  } catch {
    return {};
  }
}

function toMeetingRole(value: string | undefined): MeetingRole | null {
  if (!value) return null;
  const normalized = value.toLowerCase();
  return ['teacher', 'instructor', 'faculty', 'moderator', 'مدرس', 'معلم'].some(
    (token) => normalized.includes(token)
  )
    ? 'teacher'
    : 'student';
}

function storedName(): string {
  try {
    return localStorage.getItem(NAME_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

/**
 * Resolves who is joining: URL query > host payload > saved localStorage name
 * > anonymous default. A missing name shows the one-field join gate.
 */
export function useMeetingIdentity(roomSlug: string) {
  const { user, firebaseUser } = useApp();
  const sourcesRef = useRef<UrlIdentity | null>(null);
  if (!sourcesRef.current) sourcesRef.current = readIdentitySources();
  const sources = sourcesRef.current;

  // A signed-in teacher always joins as themselves — no name gate, no stale
  // student name from a previous session on the same device.
  const staff = isTeacherRole(user?.role, firebaseUser?.uid);
  const staffName = staff
    ? user?.name?.trim() || firebaseUser?.displayName?.trim() || ''
    : '';

  const [displayName, setDisplayName] = useState(
    () => sources.displayName || staffName || storedName()
  );
  const [nameRequired, setNameRequired] = useState(
    () => !sources.displayName && !staffName && !storedName()
  );
  const [role, setRole] = useState<MeetingRole>(
    () => sources.role ?? (staff ? 'teacher' : 'student')
  );
  const roleLockedRef = useRef(sources.roleLocked);

  // Firebase profile may arrive after the first render; adopt it as soon as it
  // is available. A URL name still wins.
  useEffect(() => {
    if (sources.displayName) return;
    if (staffName) {
      setDisplayName(staffName);
      setNameRequired(false);
    }
  }, [staffName, sources.displayName]);

  // Firebase role is used only when the host did not explicitly provide one.
  useEffect(() => {
    if (roleLockedRef.current) return;
    setRole(isTeacherRole(user?.role, firebaseUser?.uid) ? 'teacher' : 'student');
  }, [user?.role, firebaseUser?.uid]);

  const submitName = useCallback((raw: string) => {
    const name = raw.trim().slice(0, 100) || DEFAULT_NAME;
    setDisplayName(name);
    try {
      localStorage.setItem(NAME_STORAGE_KEY, name);
    } catch {
      // Storage can be disabled; joining still works.
    }
    setNameRequired(false);
  }, []);

  const identity = useMemo<MeetingIdentity>(
    () => ({
      displayName: displayName || DEFAULT_NAME,
      email: sources.email,
      avatar: sources.avatar,
      jwt: sources.jwt,
      role,
      roomTitle: sources.title || roomSlug,
    }),
    [displayName, sources, role, roomSlug]
  );

  return { identity, nameRequired, submitName };
}
