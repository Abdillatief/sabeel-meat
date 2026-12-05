import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { isTeacherRole, MEETING_APPROVAL_TTL_MS } from '../services/roles';
import { normalizeRoomSlug } from '../services/jitsi/config';
import {
  isSoundEnabled,
  playSound,
  setSoundEnabled as setGlobalSoundEnabled,
} from '../services/sound';

export interface WaitingAlert {
  key: string;
  roomName: string;
  roomSlug: string;
  roomTitle: string;
  uid: string;
  name: string;
  requestedAt: number;
}

interface AlertsContextValue {
  alerts: WaitingAlert[];
  unseen: number;
  lastAlert: WaitingAlert | null;
  soundEnabled: boolean;
  setSoundEnabled: (value: boolean) => void;
  notificationPermission: NotificationPermission | 'unsupported';
  visible: boolean;
  enableDesktopNotifications: () => Promise<void>;
  approve: (alert: WaitingAlert) => Promise<void>;
  clearUnseen: () => void;
  dismiss: () => void;
}

const AlertsContext = createContext<AlertsContextValue | null>(null);

export function WaitingAlertsProvider({ children }: { children: React.ReactNode }) {
  const { firebaseUser, user, isDemo } = useApp();
  const uid = firebaseUser?.uid;
  const teacher = isTeacherRole(user?.role ?? undefined, uid ?? undefined);

  const [alerts, setAlerts] = useState<WaitingAlert[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [lastAlert, setLastAlert] = useState<WaitingAlert | null>(null);
  const [soundEnabled, setSoundEnabledState] = useState(isSoundEnabled);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const [visible, setVisible] = useState(true);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const roomAlertsRef = useRef<Map<string, WaitingAlert[]>>(new Map());

  const setSoundEnabled = useCallback((value: boolean) => {
    setGlobalSoundEnabled(value);
    setSoundEnabledState(value);
  }, []);

  useEffect(() => {
    if (isDemo || !uid || !teacher) {
      setAlerts([]);
      setUnseen(0);
      setLastAlert(null);
      return;
    }

    let cancelled = false;
    const roomUnsubs: Array<() => void> = [];
    const initialized = new Map<string, boolean>();
    const known = new Set<string>();
    roomAlertsRef.current.clear();

    const stopRooms = onSnapshot(
      query(collection(db, 'rooms'), where('ownerId', '==', uid)),
      (roomsSnapshot) => {
        roomUnsubs.forEach((unsubscribe) => unsubscribe());
        roomUnsubs.length = 0;
        const activeRooms = new Set(roomsSnapshot.docs.map((item) => item.id));
        roomAlertsRef.current.forEach((_, key) => {
          if (!activeRooms.has(key)) roomAlertsRef.current.delete(key);
        });
        setAlerts(Array.from(roomAlertsRef.current.values()).flat());
        setUnseen(Array.from(roomAlertsRef.current.values()).reduce((n, list) => n + list.length, 0));

        roomsSnapshot.docs.forEach((roomDoc) => {
          const roomName = roomDoc.id;
          const data = roomDoc.data();
          const roomTitle = String(data.title || data.subject || roomName);
          const roomSlug = normalizeRoomSlug(
            String(data.slug || roomName.replace(/^sabeel_/, ''))
          );

          const q = query(
            collection(db, 'meetRooms', roomName, 'waiting'),
            where('status', '==', 'waiting')
          );
          roomUnsubs.push(
            onSnapshot(
              q,
              (snapshot) => {
                if (cancelled) return;
                const current: WaitingAlert[] = snapshot.docs.map((item) => {
                  const value = item.data();
                  return {
                    key: `${roomName}/${item.id}`,
                    roomName,
                    roomSlug,
                    roomTitle,
                    uid: item.id,
                    name: String(value.name || 'Sabeel Student'),
                    requestedAt: Number(value.requestedAt || 0),
                  };
                });
                const liveKeys = new Set(current.map((item) => item.key));
                roomAlertsRef.current.set(roomName, current);
                const allAlerts = Array.from(roomAlertsRef.current.values()).flat();
                const allKeys = new Set(allAlerts.map((item) => item.key));
                setAlerts(allAlerts);
                // An approved/rejected request must not leave a stale toast.
                setLastAlert((prev) => (prev && allKeys.has(prev.key) ? prev : null));
                setUnseen(allAlerts.length);
                // Allow a re-request from the same student to alert again.
                Array.from(known).forEach((key) => {
                  if (key.startsWith(`${roomName}/`) && !liveKeys.has(key)) known.delete(key);
                });

                if (!initialized.get(roomName)) {
                  current.forEach((item) => known.add(item.key));
                  initialized.set(roomName, true);
                  return;
                }

                const fresh = current.filter((item) => !known.has(item.key));
                fresh.forEach((item) => known.add(item.key));
                if (!fresh.length) return;

                setLastAlert(fresh[fresh.length - 1]);
                setVisible(true);
                if (soundRef.current) playSound('request');
                if (
                  typeof Notification !== 'undefined' &&
                  Notification.permission === 'granted'
                ) {
                  try {
                    new Notification('سبيل ميت — طلب انضمام جديد', {
                      body: `${fresh[0].name} يطلب الانضمام إلى ${fresh[0].roomTitle}`,
                      tag: 'sabeel-waiting',
                    });
                  } catch {
                    // Some browsers require a service worker for notifications.
                  }
                }
              },
              () => undefined
            )
          );
        });
      },
      () => undefined
    );

    return () => {
      cancelled = true;
      stopRooms();
      roomUnsubs.forEach((unsubscribe) => unsubscribe());
    };
  }, [isDemo, uid, teacher]);

  const enableDesktopNotifications = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
    } catch {
      setNotificationPermission('denied');
    }
  }, []);

  /** Approve straight from the alert — the button must actually admit the student. */
  const approve = useCallback(
    async (alert: WaitingAlert) => {
      if (!uid) return;
      await setDoc(
        doc(db, 'meetRooms', alert.roomName, 'waiting', alert.uid),
        {
          status: 'approved',
          reviewedBy: uid,
          reviewedAt: serverTimestamp(),
          expiresAt: Date.now() + MEETING_APPROVAL_TTL_MS,
        },
        { merge: true }
      );
      const list = roomAlertsRef.current.get(alert.roomName) || [];
      roomAlertsRef.current.set(
        alert.roomName,
        list.filter((item) => item.key !== alert.key)
      );
      const remaining = Array.from(roomAlertsRef.current.values()).flat();
      setAlerts(remaining);
      setUnseen(remaining.length);
      setLastAlert(null);
      setVisible(false);
    },
    [uid]
  );

  const clearUnseen = useCallback(() => setUnseen(0), []);
  const dismiss = useCallback(() => {
    setVisible(false);
    setUnseen(0);
    setLastAlert(null);
  }, []);

  const value = React.useMemo<AlertsContextValue>(
    () => ({
      alerts,
      unseen,
      lastAlert,
      soundEnabled,
      setSoundEnabled,
      notificationPermission,
      visible,
      enableDesktopNotifications,
      approve,
      clearUnseen,
      dismiss,
    }),
    [alerts, unseen, lastAlert, soundEnabled, notificationPermission,
      visible, enableDesktopNotifications, approve, clearUnseen, dismiss]
  );

  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>;
}

export function useWaitingAlerts(): AlertsContextValue {
  const context = useContext(AlertsContext);
  if (!context) throw new Error('useWaitingAlerts must be used inside WaitingAlertsProvider');
  return context;
}
