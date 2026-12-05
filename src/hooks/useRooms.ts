import { useCallback, useEffect, useState } from 'react';
import { collection, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { toLiveKitRoomName } from '../services/jitsi/config';
import { isTeacherRole } from '../services/roles';

export interface RoomSettings {
  waitingEnabled: boolean;
  muteOnEntry: boolean;
  allowStudentShare: false;
  /** When locked, no new student may enter; existing admissions stay valid. */
  locked: boolean;
}

export interface RoomDoc {
  /** Internal Firestore room name, e.g. `sabeel_m-7K2Q`. */
  id: string;
  /** Fixed public slug used in `/meet/:slug`. Never regenerated. */
  slug: string;
  ownerId: string;
  title: string;
  subject: string;
  settings: RoomSettings;
  createdAt: number;
}

const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  waitingEnabled: true,
  muteOnEntry: true,
  allowStudentShare: false,
  locked: false,
};

/** Short, readable, collision-resistant fixed code for one classroom. */
export function generateRoomSlug(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(5);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `m-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')}`;
}

function readCreatedAt(value: unknown): number {
  if (typeof value === 'number') return value;
  const timestamp = value as { toMillis?: () => number } | undefined;
  return Number(timestamp?.toMillis?.() || 0);
}

function readRoom(data: Record<string, unknown>, id: string): RoomDoc {
  const settings = (data.settings || {}) as Partial<RoomSettings>;
  return {
    id,
    slug: String(data.slug || id.replace(/^sabeel_/, '')),
    ownerId: String(data.ownerId || ''),
    title: String(data.title || ''),
    subject: String(data.subject || ''),
    settings: {
      waitingEnabled: settings.waitingEnabled !== false,
      muteOnEntry: settings.muteOnEntry !== false,
      allowStudentShare: false,
      locked: settings.locked === true,
    },
    createdAt: readCreatedAt(data.createdAt),
  };
}

/**
 * Fixed links for one teacher: each room is created exactly once, its slug is
 * stored forever, and the dashboard copies `getInviteUrl(room.slug)` each time.
 */
export function useRooms() {
  const { firebaseUser, user, isDemo } = useApp();
  const [rooms, setRooms] = useState<RoomDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canCreate = isTeacherRole(user?.role, firebaseUser?.uid) || isDemo;

  useEffect(() => {
    if (!firebaseUser || isDemo) {
      setRooms([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const ref = collection(db, 'rooms');
    // One-field query: no composite index needed for a fresh Firebase project.
    const q = query(ref, where('ownerId', '==', firebaseUser.uid));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setRooms(
          snapshot.docs
            .map((item) => readRoom(item.data(), item.id))
            .sort((a, b) => b.createdAt - a.createdAt)
        );
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      }
    );
    return unsubscribe;
  }, [firebaseUser?.uid, isDemo]);

  const createRoom = useCallback(
    async (input: { title: string; subject: string; waitingEnabled?: boolean }) => {
      if (!firebaseUser) throw new Error('AUTH_REQUIRED');
      if (!canCreate) throw new Error('TEACHER_REQUIRED');
      const title = input.title.trim().slice(0, 120);
      if (!title) throw new Error('VALIDATION_ERROR');

      const existingSlugs = new Set(rooms.map((room) => room.slug));
      let slug = generateRoomSlug();
      let id = toLiveKitRoomName(slug);
      while (existingSlugs.has(slug) || (await getDoc(doc(db, 'rooms', id))).exists()) {
        slug = generateRoomSlug();
        id = toLiveKitRoomName(slug);
      }

      await setDoc(doc(db, 'rooms', id), {
        id,
        slug,
        ownerId: firebaseUser.uid,
        title,
        subject: input.subject.trim().slice(0, 120),
        settings: {
          ...DEFAULT_ROOM_SETTINGS,
          waitingEnabled: input.waitingEnabled !== false,
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return slug;
    },
    [canCreate, firebaseUser, rooms]
  );

  return { rooms, loading, error, canCreate, createRoom };
}
