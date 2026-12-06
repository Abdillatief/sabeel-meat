import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signInAnonymously } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { toLiveKitRoomName } from '../services/jitsi/config';
import {
  isAdminRole,
  isTeacherRole,
  MEETING_APPROVAL_TTL_MS,
} from '../services/roles';
import type { RoomDoc } from './useRooms';

export type AccessState = 'loading' | 'ready' | 'waiting' | 'rejected' | 'denied';
type Role = 'teacher' | 'student';

export interface WaitingEntry {
  uid: string;
  name: string;
  status: 'waiting' | 'approved' | 'rejected' | 'cancelled';
  requestedAt: number;
  expiresAt?: number;
}

interface AccessResult {
  state: AccessState;
  uid: string;
  role: Role;
  room: RoomDoc | null;
  me: WaitingEntry | null;
  queue: WaitingEntry[];
  error: string | null;
  canModerate: boolean;
  isAdmin: boolean;
  /** Room owner has closed entry; already-admitted students stay in class. */
  isLocked: boolean;
  approve: (uid: string) => Promise<void>;
  reject: (uid: string) => Promise<void>;
  admitAll: () => Promise<void>;
  setRoomLock: (locked: boolean) => Promise<void>;
  cancelRequest: () => Promise<void>;
  requestAgain: () => Promise<void>;
  /** Retries guest sign-in after an auth/network failure, or the request itself. */
  retryEntry: () => Promise<void>;
  sendBackToWaiting: () => Promise<void>;
}

/** Anonymous sign-in failures need their own message, not "room taken". */
function friendlyAuthError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: string } | null)?.code || '';
  const raw = `${code} ${message}`;
  if (/operation-not-allowed|admin-restricted-operation|anonymous/i.test(raw)) {
    return 'الدخول باسم مقفول من إعدادات Firebase (تسجيل الزوار/Anonymous غير مفعّل). اطلب من المعلم تفعيله ثم حاول تاني.';
  }
  if (/network|offline|unavailable|timeout|failed to fetch/i.test(raw)) {
    return 'مفيش اتصال سليم بالإنترنت. راجع الشبكة وحاول تاني.';
  }
  return message || 'تعذّر تجهيز الدخول. حاول تاني.';
}

function readWaiting(data: Record<string, unknown>, uid: string): WaitingEntry {
  return {
    uid,
    name: String(data.name || 'Sabeel Student'),
    status: (['waiting', 'approved', 'rejected', 'cancelled'].includes(String(data.status))
      ? data.status
      : 'waiting') as WaitingEntry['status'],
    requestedAt: Number(data.requestedAt || 0),
    expiresAt: data.expiresAt ? Number(data.expiresAt) : undefined,
  };
}

/**
 * Gate in front of the P2P media hook. Students can only create a participant
 * document after the room owner approves their waiting request. The same rule
 * is enforced in Firestore rules, so this is not merely a UI screen.
 */
export function useRoomAccess(roomSlug: string, displayName: string, enabled = true): AccessResult {
  const { firebaseUser, user, isDemo } = useApp();
  const roomName = useMemo(() => toLiveKitRoomName(roomSlug), [roomSlug]);
  const [uid, setUid] = useState('');
  const [role, setRole] = useState<Role>('student');
  const [room, setRoom] = useState<RoomDoc | null>(null);
  const [roomLoaded, setRoomLoaded] = useState(false);
  const [me, setMe] = useState<WaitingEntry | null>(null);
  const [queue, setQueue] = useState<WaitingEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [recreateTick, setRecreateTick] = useState(0);
  // A failed guest sign-in must be retryable without a full page reload.
  const [authAttempt, setAuthAttempt] = useState(0);
  const creatingRef = useRef(false);
  const recreateTimerRef = useRef(0);
  // A kicked student's approval is deleted; do not silently recreate it in the
  // split second before their redirect. A fresh page load starts at false.
  const requestedRef = useRef(false);
  const nameRef = useRef(displayName);
  nameRef.current = displayName;
  const appliedUidRef = useRef('');

  // One Firebase identity per browser tab. Anonymous students never need a
  // Google account; Google-signed-in teachers keep their permanent UID. The
  // auth UID is the single source of truth so an anonymous -> Google switch
  // cannot leave admissions bound to the old identity.
  const authUid = firebaseUser?.uid;
  useEffect(() => {
    if (isDemo || !enabled) return;
    let cancelled = false;
    const apply = async (nextUid: string) => {
      const profile = await getDoc(doc(db, 'users', nextUid)).catch(() => null);
      const roleValue =
        (profile?.data()?.role as string | undefined) ??
        (nextUid === authUid ? user?.role : undefined);
      if (cancelled) return;
      const uidChanged = appliedUidRef.current !== nextUid;
      appliedUidRef.current = nextUid;
      setUid(nextUid);
      // Only a real identity switch invalidates room/admission state. Re-running
      // this effect when the profile role arrives would otherwise reset a room
      // snapshot that already landed and leave the teacher stuck in "loading".
      if (uidChanged) {
        setRoom(null);
        setRoomLoaded(false);
        setMe(null);
        setQueue([]);
        setError(null);
        creatingRef.current = false;
      }
      setRole(isTeacherRole(roleValue, nextUid) ? 'teacher' : 'student');
    };
    void (async () => {
      try {
        const current = auth.currentUser;
        const nextUid =
          authUid || current?.uid || (await signInAnonymously(auth)).user?.uid;
        if (!nextUid) throw new Error('تعذّر إنشاء هوية الدخول');
        await apply(nextUid);
      } catch (err) {
        if (!cancelled) setError(friendlyAuthError(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isDemo, enabled, authUid, user?.role, authAttempt]);

  useEffect(() => {
    if (isDemo || !enabled || !uid) return;
    const unsubscribe = onSnapshot(
      doc(db, 'rooms', roomName),
      (snapshot) => {
        const data = snapshot.data();
        if (!data) {
          setRoom(null);
          setRoomLoaded(true);
          return;
        }
        setRoomLoaded(true);
        setRoom({
          id: snapshot.id,
          slug: String(data.slug || roomSlug),
          ownerId: String(data.ownerId || ''),
          title: String(data.title || ''),
          subject: String(data.subject || ''),
          settings: {
            waitingEnabled: data.settings?.waitingEnabled !== false,
            muteOnEntry: data.settings?.muteOnEntry !== false,
            allowStudentShare: false,
            locked: data.settings?.locked === true,
          },
          createdAt: Number(data.createdAt?.toMillis?.() || 0),
        });
      },
      () => {
        setRoom(null);
        setRoomLoaded(true);
      }
    );
    return unsubscribe;
  }, [isDemo, enabled, uid, roomName, roomSlug]);

  const waitingRef = useMemo(() => doc(db, 'meetRooms', roomName, 'waiting', uid || '__none__'), [roomName, uid]);

  useEffect(() => {
    if (isDemo || !enabled || !uid) return;
    const unsubscribe = onSnapshot(waitingRef, (snapshot) => {
      if (snapshot.exists()) {
        window.clearTimeout(recreateTimerRef.current);
        requestedRef.current = true;
        setMe(readWaiting(snapshot.data(), uid));
        return;
      }
      // A deleted approval without a delivered kick used to leave the student
      // on an endless spinner. Re-request after a short delay so a genuine
      // kick's redirect can still unmount this hook first.
      if (requestedRef.current) {
        requestedRef.current = false;
        window.clearTimeout(recreateTimerRef.current);
        recreateTimerRef.current = window.setTimeout(() => setRecreateTick((value) => value + 1), 2500);
      }
      setMe(null);
    }, () => setMe(null));
    return () => {
      window.clearTimeout(recreateTimerRef.current);
      unsubscribe();
    };
  }, [isDemo, enabled, uid, waitingRef]);

  const waitingEnabled = Boolean(room?.settings.waitingEnabled);
  const isLocked = Boolean(room?.settings.locked);
  const isOwner = Boolean(room && room.ownerId === uid);
  const admin = isAdminRole(user?.role, firebaseUser?.uid);
  // Only the link owner and the main account are responsible in a room. A
  // signed-in teacher who is not the owner still joins through the gate.
  const canModerate = admin || isOwner;

  useEffect(() => {
    if (!enabled || isDemo || !uid || !waitingEnabled || isLocked || admin || isOwner || me) return;
    if (creatingRef.current || requestedRef.current) return;
    creatingRef.current = true;
    void (async () => {
      try {
        // Never overwrite an existing approval on mount. The snapshot below
        // will load it; only a genuinely new request becomes "waiting".
        const existing = await getDoc(waitingRef);
        if (existing.exists()) return;
        await setDoc(waitingRef, {
          uid,
          name: nameRef.current || 'Sabeel Student',
          status: 'waiting',
          requestedAt: Date.now(),
          expiresAt: Date.now() + 10 * 60 * 1000,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        creatingRef.current = false;
      }
    })();
  }, [enabled, isDemo, uid, waitingEnabled, isLocked, admin, isOwner, me, waitingRef, recreateTick]);

  useEffect(() => {
    if (!enabled || isDemo || !uid || !canModerate) {
      setQueue([]);
      return;
    }
    const q = query(
      collection(db, 'meetRooms', roomName, 'waiting'),
      where('status', '==', 'waiting')
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setQueue(
          snapshot.docs
            .map((item) => readWaiting(item.data(), item.id))
            .sort((a, b) => a.requestedAt - b.requestedAt)
        );
      },
      () => setQueue([])
    );
    return unsubscribe;
  }, [enabled, isDemo, uid, roomName, canModerate]);

  const review = useCallback(
    async (targetUid: string, status: 'approved' | 'rejected') => {
      if (!canModerate) throw new Error('FORBIDDEN');
      await setDoc(
        doc(db, 'meetRooms', roomName, 'waiting', targetUid),
        {
          status,
          reviewedBy: uid,
          reviewedAt: serverTimestamp(),
          ...(status === 'approved' ? { expiresAt: Date.now() + MEETING_APPROVAL_TTL_MS } : {}),
        },
        { merge: true }
      );
    },
    [canModerate, roomName, uid]
  );

  /** Approve everyone waiting in one action — no per-student clicking. */
  const admitAll = useCallback(async () => {
    if (!canModerate || queue.length === 0) return;
    await Promise.all(queue.map((item) => review(item.uid, 'approved')));
  }, [canModerate, queue, review]);

  /** Close or reopen entry for the room. Existing admissions are untouched. */
  const setRoomLock = useCallback(
    async (locked: boolean) => {
      if (!canModerate) throw new Error('FORBIDDEN');
      // Dot notation preserves waitingEnabled / muteOnEntry / epoch fields.
      await setDoc(doc(db, 'rooms', roomName), { 'settings.locked': locked }, { merge: true });
      await addDoc(collection(db, 'auditLogs'), {
        type: locked ? 'room-locked' : 'room-unlocked',
        actor: uid,
        room: roomName,
        at: serverTimestamp(),
      }).catch(() => undefined);
    },
    [canModerate, roomName, uid]
  );

  const cancelRequest = useCallback(async () => {
    if (!uid) return;
    await deleteDoc(waitingRef).catch(() => undefined);
    setMe(null);
  }, [uid, waitingRef]);

  const requestAgain = useCallback(async () => {
    if (!uid) return;
    await setDoc(waitingRef, {
      uid,
      name: nameRef.current || 'Sabeel Student',
      status: 'waiting',
      requestedAt: Date.now(),
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    setMe(readWaiting({ name: nameRef.current, status: 'waiting', requestedAt: Date.now() }, uid));
  }, [uid, waitingRef]);

  // An approval older than its TTL must not keep a student admitted forever.
  useEffect(() => {
    if (me?.status === 'approved' && me.expiresAt && me.expiresAt <= Date.now()) {
      void requestAgain();
    }
  }, [me, requestAgain]);

  const retryEntry = useCallback(async () => {
    // No identity yet: the guest sign-in failed, so retry that first instead
    // of writing a waiting request that needs a uid.
    if (!uid) {
      setError(null);
      setAuthAttempt((value) => value + 1);
      return;
    }
    await requestAgain();
  }, [requestAgain, uid]);

  const sendBackToWaiting = useCallback(async () => {
    if (!uid) return;
    await setDoc(
      waitingRef,
      { uid, name: nameRef.current || 'Sabeel Student', status: 'waiting', requestedAt: Date.now() },
      { merge: true }
    );
    setMe(readWaiting({ name: nameRef.current, status: 'waiting', requestedAt: Date.now() }, uid));
  }, [uid, waitingRef]);

  const approvalValid = Boolean(
    me?.status === 'approved' && (!me.expiresAt || me.expiresAt > Date.now())
  );
  let state: AccessState = 'loading';
  if (!enabled || isDemo) state = 'ready';
  else if (!uid) state = error ? 'denied' : 'loading';
  else if (!roomLoaded) state = 'loading';
  else if (!waitingEnabled || admin || isOwner) state = 'ready';
  else if (approvalValid) {
    // A lock closes the door, it does not eject students already in class.
    state = 'ready';
  } else if (isLocked) {
    state = 'denied';
  } else if (!me) {
    state = 'loading';
  } else if (me.status === 'approved') {
    state = 'loading';
  } else if (me.status === 'rejected') {
    state = 'rejected';
  } else {
    state = 'waiting';
  }

  return {
    state,
    uid,
    role,
    room,
    me,
    queue,
    error,
    canModerate,
    isAdmin: admin,
    isLocked,
    approve: (target) => review(target, 'approved'),
    reject: (target) => review(target, 'rejected'),
    admitAll,
    setRoomLock,
    cancelRequest,
    requestAgain,
    retryEntry,
    sendBackToWaiting,
  };
}
