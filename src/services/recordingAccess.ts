import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';

/** Recording permission lasts one teaching day, then must be renewed. */
export const RECORDING_GRANT_TTL_MS = 12 * 60 * 60 * 1000;

export interface RecordingGrant {
  uid: string;
  active: boolean;
  approvedBy: string;
  expiresAt: number;
}

function readGrant(data: Record<string, unknown>, uid: string): RecordingGrant {
  return {
    uid,
    active: Boolean(data.active),
    approvedBy: String(data.approvedBy || ''),
    expiresAt: Number(data.expiresAt || 0),
  };
}

/** Only the signed-in account can read its own grant; nobody can self-grant. */
export function watchMyRecordingAccess(
  uid: string,
  onChange: (granted: boolean) => void
): () => void {
  return onSnapshot(
    doc(db, 'recordingGrants', uid),
    (snapshot) => {
      const grant = snapshot.exists()
        ? readGrant(snapshot.data() as Record<string, unknown>, uid)
        : null;
      onChange(Boolean(grant?.active && grant.expiresAt > Date.now()));
    },
    () => onChange(false)
  );
}

/** Admin-only list of currently approved recorders. */
export function watchRecordingGrants(
  onChange: (grants: Record<string, boolean>) => void
): () => void {
  const q = query(
    collection(db, 'recordingGrants'),
    where('active', '==', true)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const next: Record<string, boolean> = {};
      snapshot.docs.forEach((item) => {
        const grant = readGrant(item.data() as Record<string, unknown>, item.id);
        next[item.id] = grant.active && grant.expiresAt > Date.now();
      });
      onChange(next);
    },
    () => onChange({})
  );
}

export async function approveRecording(uid: string): Promise<void> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid || !uid) throw new Error('FORBIDDEN');
  await setDoc(doc(db, 'recordingGrants', uid), {
    uid,
    active: true,
    approvedBy: adminUid,
    expiresAt: Date.now() + RECORDING_GRANT_TTL_MS,
  });
}

export async function revokeRecording(uid: string): Promise<void> {
  if (!auth.currentUser?.uid || !uid) throw new Error('FORBIDDEN');
  await deleteDoc(doc(db, 'recordingGrants', uid));
}

/** Used once when an admin opens the list, so stale grants are not shown. */
export async function listRecordingGrants(): Promise<Record<string, boolean>> {
  const snapshot = await getDocs(query(collection(db, 'recordingGrants'), where('active', '==', true)));
  const next: Record<string, boolean> = {};
  snapshot.docs.forEach((item) => {
    const grant = readGrant(item.data() as Record<string, unknown>, item.id);
    next[item.id] = grant.active && grant.expiresAt > Date.now();
  });
  return next;
}
