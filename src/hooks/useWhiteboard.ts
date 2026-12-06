import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toLiveKitRoomName } from '../services/jitsi/config';

export interface BoardPoint {
  x: number;
  y: number;
}

export type BoardTool = 'pen' | 'eraser' | 'line' | 'rect' | 'text';

export interface BoardStroke {
  id: string;
  author: string;
  color: string;
  width: number;
  points: BoardPoint[];
  /** Older rows have no tool and render as a freehand pen. */
  tool?: BoardTool;
  /** Label for a text item; empty for every other tool. */
  text?: string;
  at: number;
}

/**
 * A long stroke can hold thousands of points after a slow drag. Keeping every
 * point costs upload size and redraw time on every screen, so evenly sample
 * down to a bounded path before it is written.
 */
function limitPoints(points: BoardPoint[], max = 300): BoardPoint[] {
  if (points.length <= max) return points;
  const step = points.length / max;
  const sampled: BoardPoint[] = [];
  for (let i = 0; i < max; i += 1) sampled.push(points[Math.floor(i * step)]);
  sampled.push(points[points.length - 1]);
  return sampled;
}

function readTool(value: unknown): BoardTool | undefined {
  return value === 'eraser' || value === 'line' || value === 'rect' || value === 'text'
    || value === 'pen'
    ? value
    : undefined;
}

/**
 * Shared whiteboard. Strokes are normalised (0..1) so the same drawing renders
 * identically on a phone and on a projector. The teacher owns the open/close
 * state; everyone sees the board as soon as it opens, but only the teacher or
 * a student explicitly granted presenter/control may draw.
 */
export function useWhiteboard(
  roomSlug: string,
  active: boolean,
  canEdit: boolean,
  canModerate: boolean,
  uid: string
) {
  const roomName = useMemo(() => toLiveKitRoomName(roomSlug), [roomSlug]);
  const strokesRef = useMemo(() => collection(db, 'meetRooms', roomName, 'board'), [roomName]);
  const stateRef = useMemo(
    () => doc(db, 'meetRooms', roomName, 'boardMeta', 'state'),
    [roomName]
  );
  const [strokes, setStrokes] = useState<BoardStroke[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!active) {
      setStrokes([]);
      setOpen(false);
      return;
    }
    const unsubscribeStrokes = onSnapshot(
      strokesRef,
      (snapshot) => {
        setStrokes(
          snapshot.docs
            .map((item) => {
              const data = item.data();
              const raw = Array.isArray(data.points) ? data.points : [];
              return {
                id: item.id,
                author: String(data.author || ''),
                color: String(data.color || '#8FD3FF'),
                width: Number(data.width || 4),
                points: limitPoints(
                  raw
                    .filter((p: BoardPoint) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
                    .map((p: BoardPoint) => ({ x: Number(p.x), y: Number(p.y) })),
                  400
                ),
                tool: readTool(data.tool),
                text: String(data.text || ''),
                at: Number(data.at || 0),
              };
            })
            .filter((stroke) => stroke.points.length > 0)
            .sort((a, b) => a.at - b.at)
        );
      },
      () => setStrokes([])
    );
    const unsubscribeState = onSnapshot(
      stateRef,
      (snapshot) => setOpen(snapshot.exists() && snapshot.data()?.open === true),
      () => setOpen(false)
    );
    return () => {
      unsubscribeStrokes();
      unsubscribeState();
    };
  }, [active, stateRef, strokesRef]);

  const addStroke = useCallback(
    async (stroke: Omit<BoardStroke, 'id' | 'at' | 'author'>) => {
      if (!active || !canEdit || !uid || stroke.points.length === 0) return;
      await addDoc(strokesRef, {
        ...stroke,
        points: limitPoints(stroke.points),
        text: stroke.tool === 'text' ? String(stroke.text || '').slice(0, 300) : '',
        author: uid,
        at: Date.now(),
      });
    },
    [active, canEdit, strokesRef, uid]
  );

  const undo = useCallback(async () => {
    if (!canEdit || !uid) return;
    const mine = strokes.filter((stroke) => stroke.author === uid);
    const last = mine[mine.length - 1];
    if (last) await deleteDoc(doc(strokesRef, last.id)).catch(() => undefined);
  }, [canEdit, strokes, strokesRef, uid]);

  const clear = useCallback(async () => {
    if (!canModerate) return;
    const snapshot = await getDocs(strokesRef);
    const batch = writeBatch(db);
    snapshot.docs.forEach((item) => batch.delete(item.ref));
    batch.set(
      stateRef,
      { clearedAt: serverTimestamp(), clearedBy: uid },
      { merge: true }
    );
    await batch.commit();
    setStrokes([]);
  }, [canModerate, stateRef, strokesRef, uid]);

  const toggleOpen = useCallback(async () => {
    if (!canModerate) return;
    const next = !open;
    setOpen(next);
    try {
      await setDoc(stateRef, { open: next, updatedAt: serverTimestamp() }, { merge: true });
    } catch (err) {
      setOpen(!next);
      throw err;
    }
  }, [canModerate, open, stateRef]);

  return { strokes, addStroke, undo, clear, open, toggleOpen };
}
