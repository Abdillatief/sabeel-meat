import { useCallback, useEffect, useMemo, useState } from 'react';
import { deleteDoc, doc, onSnapshot, collection, addDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toLiveKitRoomName } from '../services/jitsi/config';

export const ALLOWED_EMOJIS = ['👏', '❤️', '😂', '😮', '🎉', '👍', '🤔', '✋'] as const;
export type ReactionEmoji = (typeof ALLOWED_EMOJIS)[number];

export interface Reaction {
  id: string;
  from: string;
  emoji: string;
  at: number;
}

const VISIBLE_MS = 2600;

/** Lightweight animated emoji: one tiny Firestore document per reaction. */
export function useReactions(roomSlug: string, enabled: boolean, uid: string) {
  const roomName = useMemo(() => toLiveKitRoomName(roomSlug), [roomSlug]);
  const ref = useMemo(() => collection(db, 'meetRooms', roomName, 'reactions'), [roomName]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [tick, setTick] = useState(0);
  const lastSentRef = useRefNumber(0);

  useEffect(() => {
    if (!enabled) {
      setReactions([]);
      return;
    }
    const unsubscribe = onSnapshot(ref, (snapshot) => {
      setReactions(
        snapshot.docs
          .map((item) => {
            const data = item.data();
            return {
              id: item.id,
              from: String(data.from || ''),
              emoji: String(data.emoji || ''),
              at: Number(data.at || 0),
            };
          })
          .sort((a, b) => a.at - b.at)
      );
    }, () => setReactions([]));
    return unsubscribe;
  }, [enabled, ref]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 400);
    return () => window.clearInterval(timer);
  }, [enabled]);

  const visible = reactions
    .filter((reaction) => Date.now() - reaction.at < VISIBLE_MS)
    .slice(-14);

  useEffect(() => {
    if (!enabled || tick === 0) return;
    const stale = reactions.filter((reaction) => Date.now() - reaction.at > VISIBLE_MS);
    stale.forEach((reaction) => {
      void deleteDoc(doc(ref, reaction.id)).catch(() => undefined);
    });
  }, [enabled, tick, reactions, ref]);

  const send = useCallback(
    async (emoji: string) => {
      if (!enabled || !ALLOWED_EMOJIS.includes(emoji as ReactionEmoji)) return;
      const now = Date.now();
      if (now - lastSentRef.current < 500) return;
      lastSentRef.current = now;
      // expiresAt lets any client safely remove an old emoji even if the
      // sender has already left. Firestore rules check server time against it.
      await addDoc(ref, { from: uid, emoji, at: now, expiresAt: now + VISIBLE_MS });
    },
    [enabled, ref, uid]
  );

  return { reactions: visible, send };
}

/** Tiny helper to keep the ref declaration readable. */
function useRefNumber(initial: number) {
  const [ref] = useState(() => ({ current: initial }));
  return ref;
}
