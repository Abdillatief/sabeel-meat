import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileSpreadsheet, ShieldAlert } from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { isAdminRole } from '../services/roles';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

type AttendanceStatus = 'inRoom' | 'left' | 'disconnected';

interface AttendanceRow {
  id: string;
  uid: string;
  name: string;
  role: string;
  roomSlug: string;
  roomTitle: string;
  joinedAt: number;
  lastSeen: number;
  leftAt: number | null;
  awayPeriods: number;
  awayMs: number;
}

const UI = {
  ar: {
    title: 'تقرير الحضور',
    denied: 'هذه الصفحة للمسؤول فقط.',
    back: 'العودة للوحة الموافقة',
    hint: 'بيانات الحضور بتاعة كل الحصص. ممكن تصدّعها CSV وتفتحها في Excel.',
    export: 'تصدير CSV',
    search: 'ابحث بالاسم أو رقم الغرفة',
    all: 'كل الفترات',
    week: 'آخر 7 أيام',
    month: 'آخر 30 يوم',
    empty: 'مفيش حضور مسجّل لسه.',
    loading: 'جارٍ تحميل التقرير...',
    error: 'تعذّر تحميل التقرير. تأكد من نشر قواعد Firestore.',
    student: 'طالب',
    teacher: 'معلم',
    joined: 'الدخول',
    left: 'الخروج',
    duration: 'المدة',
    away: 'فترات الخروج',
    name: 'الاسم',
    roleColumn: 'الدور',
    room: 'الغرفة',
    status: 'الحالة',
    inRoom: 'في الحصة',
    leftStatus: 'خرج',
    disconnected: 'انقطع',
  },
  en: {
    title: 'Attendance report',
    denied: 'Administrator access only.',
    back: 'Back to approvals',
    hint: 'Attendance for every lesson. Export it as CSV and open it in Excel.',
    export: 'Export CSV',
    search: 'Search by name or room code',
    all: 'All time',
    week: 'Last 7 days',
    month: 'Last 30 days',
    empty: 'No attendance recorded yet.',
    loading: 'Loading report...',
    error: 'Could not load the report. Check that Firestore rules are published.',
    student: 'Student',
    teacher: 'Teacher',
    joined: 'Joined',
    left: 'Left',
    duration: 'Duration',
    away: 'Away periods',
    name: 'Name',
    roleColumn: 'Role',
    room: 'Room',
    status: 'Status',
    inRoom: 'In class',
    leftStatus: 'Left',
    disconnected: 'Disconnected',
  },
};

/** A participant keeps a live presence heartbeat while the room is open. */
const LIVE_WINDOW_MS = 90 * 1000;

function readNumber(value: unknown): number {
  const direct = Number(value);
  if (Number.isFinite(direct)) return direct;
  const stamp = value as { toMillis?: () => number } | undefined;
  return Number(stamp?.toMillis?.() || 0);
}

function formatTime(millis: number, language: 'ar' | 'en') {
  if (!millis) return '—';
  return new Date(millis).toLocaleString(language === 'ar' ? 'ar-EG' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatDuration(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '—';
  const whole = Math.floor(minutes);
  const secs = Math.round((minutes - whole) * 60);
  return `${whole}m ${String(secs).padStart(2, '0')}s`;
}

function escapeCsv(value: string | number) {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

export function AttendancePage() {
  const { language, firebaseUser, user } = useApp();
  const copy = UI[language];
  const isAdmin = isAdminRole(user?.role, firebaseUser?.uid);
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [range, setRange] = useState<'all' | 'week' | 'month'>('month');
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    const uid = firebaseUser?.uid;
    if (!uid) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    // Attendance lives under meetRooms/{room}/attendance. A collection-group
    // query needs a wildcard rule, so we listen to each owned room instead:
    // the room list comes from `rooms` and stays live with it.
    const roomUnsubs = new Map<string, () => void>();
    const rowsByRoom = new Map<string, AttendanceRow[]>();

    const publish = () => {
      if (cancelled) return;
      setRows(Array.from(rowsByRoom.values()).flat());
      setLoading(false);
      setError(false);
    };

    const unsubRooms = onSnapshot(
      query(collection(db, 'rooms'), where('ownerId', '==', uid)),
      (snapshot) => {
        if (cancelled) return;
        const liveRooms = new Set(snapshot.docs.map((item) => item.id));
        roomUnsubs.forEach((unsubscribe, roomId) => {
          if (liveRooms.has(roomId)) return;
          unsubscribe();
          roomUnsubs.delete(roomId);
          rowsByRoom.delete(roomId);
        });

        snapshot.docs.forEach((roomDoc) => {
          if (roomUnsubs.has(roomDoc.id)) return;
          const roomData = roomDoc.data();
          const roomTitle = String(
            roomData.title || roomData.subject || roomDoc.id.replace(/^sabeel_/, '')
          );
          const roomSlug = String(roomData.slug || roomDoc.id.replace(/^sabeel_/, ''));

          const unsubscribe = onSnapshot(
            collection(db, 'meetRooms', roomDoc.id, 'attendance'),
            (rowsSnapshot) => {
              if (cancelled) return;
              rowsByRoom.set(
                roomDoc.id,
                rowsSnapshot.docs.map((item) => {
                  const data = item.data();
                  const joinedAt = readNumber(data.joinedAt);
                  const lastSeen = readNumber(data.lastSeen);
                  return {
                    id: `${roomDoc.id}/${item.id}/${joinedAt}`,
                    uid: String(data.uid || item.id),
                    name: String(data.name || 'Sabeel Student'),
                    role: String(data.role || 'student'),
                    roomSlug: String(data.roomSlug || roomSlug),
                    roomTitle,
                    joinedAt,
                    lastSeen,
                    leftAt: data.leftAt == null ? null : readNumber(data.leftAt),
                    awayPeriods: Number(data.awayPeriods || 0),
                    awayMs: Number(data.awayMs || 0),
                  };
                })
              );
              publish();
            },
            () => {
              if (cancelled) return;
              setLoading(false);
              setError(true);
            }
          );
          roomUnsubs.set(roomDoc.id, unsubscribe);
        });

        publish();
      },
      () => {
        if (cancelled) return;
        setLoading(false);
        setError(true);
      }
    );

    return () => {
      cancelled = true;
      unsubRooms();
      roomUnsubs.forEach((unsubscribe) => unsubscribe());
    };
  }, [isAdmin, firebaseUser?.uid]);

  const statusOf = (row: AttendanceRow): AttendanceStatus => {
    if (row.leftAt != null) return 'left';
    if (now - (row.lastSeen || row.joinedAt) <= LIVE_WINDOW_MS) return 'inRoom';
    return 'disconnected';
  };

  const statusLabel = (status: AttendanceStatus) =>
    status === 'inRoom' ? copy.inRoom : status === 'left' ? copy.leftStatus : copy.disconnected;

  const filtered = useMemo(() => {
    const cutoff =
      range === 'week' ? now - 7 * 86400000 : range === 'month' ? now - 30 * 86400000 : 0;
    const term = search.trim().toLowerCase();
    return rows
      .filter((row) => row.joinedAt >= cutoff)
      .filter(
        (row) =>
          !term ||
          row.name.toLowerCase().includes(term) ||
          row.roomSlug.toLowerCase().includes(term) ||
          row.roomTitle.toLowerCase().includes(term)
      )
      .sort((a, b) => b.joinedAt - a.joinedAt);
  }, [rows, range, search, now]);

  const exportCsv = () => {
    const header = [
      copy.name,
      copy.roleColumn,
      copy.room,
      copy.status,
      'UID',
      copy.joined,
      copy.left,
      copy.duration,
      copy.away,
      'Away minutes',
    ];
    const body = filtered.map((row) => {
      const end = row.leftAt || row.lastSeen;
      return [
        row.name,
        row.role === 'teacher' ? copy.teacher : copy.student,
        row.roomSlug,
        statusLabel(statusOf(row)),
        row.uid,
        formatTime(row.joinedAt, language),
        formatTime(end, language),
        formatDuration((end - row.joinedAt) / 60000),
        row.awayPeriods,
        formatDuration(row.awayMs / 60000),
      ];
    });
    const csv =
      '\ufeff' + [header, ...body].map((line) => line.map(escapeCsv).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sabeel-attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  if (!isAdmin) {
    return (
      <div className="min-h-dvh bg-[#F7FAFC] px-4 py-16 text-center dark:bg-[#0B0F15]">
        <ShieldAlert className="mx-auto h-8 w-8 text-amber-500" />
        <p className="mt-4 text-sm font-semibold text-[#0B0F15] dark:text-white">{copy.denied}</p>
        <Link to="/dashboard" className="mt-4 inline-block text-xs text-slate-500 hover:underline">
          {copy.back}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B0F15] dark:text-white">
            {copy.title}
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{copy.hint}</p>
        </div>
        <Button
          size="sm"
          variant="primary"
          icon={<Download className="h-3.5 w-3.5" />}
          onClick={exportCsv}
          disabled={filtered.length === 0}
        >
          {copy.export}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={copy.search}
          className="min-w-[14rem] flex-1 rounded-[10px] border border-slate-200 bg-white px-3 py-2 text-xs text-[#0B0F15] outline-none focus:border-[#8FD3FF] dark:border-slate-700 dark:bg-[#121822] dark:text-white"
        />
        {(['month', 'week', 'all'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setRange(key)}
            className={`rounded-[10px] border px-3 py-2 text-xs font-bold cursor-pointer ${
              range === key
                ? 'border-[#8FD3FF] bg-[#8FD3FF]/20 text-[#0B0F15] dark:text-white'
                : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            {copy[key]}
          </button>
        ))}
      </div>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{copy.error}</p>}
      {loading ? (
        <Card padding="lg" className="text-center text-xs text-slate-500">
          {copy.loading}
        </Card>
      ) : filtered.length === 0 ? (
        <Card padding="lg" className="text-center text-xs text-slate-500">
          {copy.empty}
        </Card>
      ) : (
        <Card padding="md" className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-start text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-2 py-2 text-start">{copy.name}</th>
                <th className="px-2 py-2 text-start">{copy.room}</th>
                <th className="px-2 py-2 text-start">{copy.status}</th>
                <th className="px-2 py-2 text-start">{copy.joined}</th>
                <th className="px-2 py-2 text-start">{copy.left}</th>
                <th className="px-2 py-2 text-start">{copy.duration}</th>
                <th className="px-2 py-2 text-start">{copy.away}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((row) => {
                const end = row.leftAt || row.lastSeen;
                const status = statusOf(row);
                return (
                  <tr key={row.id} className="text-[#0B0F15] dark:text-slate-200">
                    <td className="px-2 py-2 font-semibold">
                      {row.name}{' '}
                      <span className="font-normal text-slate-400">
                        ({row.role === 'teacher' ? copy.teacher : copy.student})
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <span className="font-medium">{row.roomTitle}</span>
                      <span className="ms-1.5 text-[10px] text-slate-400" dir="ltr">
                        {row.roomSlug}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          status === 'inRoom'
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : status === 'left'
                            ? 'bg-slate-500/10 text-slate-500 dark:text-slate-400'
                            : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            status === 'inRoom'
                              ? 'bg-emerald-500'
                              : status === 'left'
                              ? 'bg-slate-400'
                              : 'bg-amber-500'
                          }`}
                        />
                        {statusLabel(status)}
                      </span>
                    </td>
                    <td className="px-2 py-2">{formatTime(row.joinedAt, language)}</td>
                    <td className="px-2 py-2">{formatTime(end, language)}</td>
                    <td className="px-2 py-2">{formatDuration((end - row.joinedAt) / 60000)}</td>
                    <td className="px-2 py-2">
                      {row.awayPeriods} · {formatDuration(row.awayMs / 60000)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <Link to="/admin" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:underline">
        <FileSpreadsheet className="h-3.5 w-3.5" />
        {copy.back}
      </Link>
    </div>
  );
}
