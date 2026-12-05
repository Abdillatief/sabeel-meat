import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileSpreadsheet, ShieldAlert } from 'lucide-react';
import { collectionGroup, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { isAdminRole } from '../services/roles';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

interface AttendanceRow {
  id: string;
  uid: string;
  name: string;
  role: string;
  roomSlug: string;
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
    room: 'الغرفة',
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
    room: 'Room',
  },
};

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

  useEffect(() => {
    if (!isAdmin) return;
    // No orderBy so a brand-new Firebase project needs no composite index;
    // sorting happens in memory for the small number of lessons involved.
    const unsubscribe = onSnapshot(
      collectionGroup(db, 'attendance'),
      (snapshot) => {
        setRows(
          snapshot.docs.map((item) => {
            const data = item.data();
            const joinedAt = readNumber(data.joinedAt);
            const lastSeen = readNumber(data.lastSeen);
            return {
              id: item.id,
              uid: String(data.uid || ''),
              name: String(data.name || 'Sabeel Student'),
              role: String(data.role || 'student'),
              roomSlug: String(data.roomSlug || ''),
              joinedAt,
              lastSeen,
              leftAt: data.leftAt == null ? null : readNumber(data.leftAt),
              awayPeriods: Number(data.awayPeriods || 0),
              awayMs: Number(data.awayMs || 0),
            };
          })
        );
        setLoading(false);
        setError(false);
      },
      () => {
        setLoading(false);
        setError(true);
      }
    );
    return unsubscribe;
  }, [isAdmin]);

  const filtered = useMemo(() => {
    const now = Date.now();
    const cutoff = range === 'week' ? now - 7 * 86400000 : range === 'month' ? now - 30 * 86400000 : 0;
    const term = search.trim().toLowerCase();
    return rows
      .filter((row) => row.joinedAt >= cutoff)
      .filter(
        (row) =>
          !term ||
          row.name.toLowerCase().includes(term) ||
          row.roomSlug.toLowerCase().includes(term)
      )
      .sort((a, b) => b.joinedAt - a.joinedAt);
  }, [rows, range, search]);

  const exportCsv = () => {
    const header = [
      copy.name,
      copy.room,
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
        row.roomSlug,
        row.uid,
        formatTime(row.joinedAt, language),
        formatTime(end, language),
        formatDuration((end - row.joinedAt) / 60000),
        row.awayPeriods,
        formatDuration(row.awayMs / 60000),
      ];
    });
    const csv = '\ufeff' + [header, ...body].map((line) => line.map(escapeCsv).join(',')).join('\r\n');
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
          <table className="w-full min-w-[46rem] text-start text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-2 py-2 text-start">{copy.name}</th>
                <th className="px-2 py-2 text-start">{copy.room}</th>
                <th className="px-2 py-2 text-start">{copy.joined}</th>
                <th className="px-2 py-2 text-start">{copy.left}</th>
                <th className="px-2 py-2 text-start">{copy.duration}</th>
                <th className="px-2 py-2 text-start">{copy.away}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((row) => {
                const end = row.leftAt || row.lastSeen;
                return (
                  <tr key={`${row.id}-${row.joinedAt}`} className="text-[#0B0F15] dark:text-slate-200">
                    <td className="px-2 py-2 font-semibold">
                      {row.name}{' '}
                      <span className="font-normal text-slate-400">
                        ({row.role === 'teacher' ? copy.teacher : copy.student})
                      </span>
                    </td>
                    <td className="px-2 py-2" dir="ltr">{row.roomSlug}</td>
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
