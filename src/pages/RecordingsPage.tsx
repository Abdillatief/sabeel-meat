import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ExternalLink, ShieldAlert, Trash2, Video } from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { isAdminRole } from '../services/roles';
import {
  deleteLocalRecording,
  downloadRecordingUrl,
  listStoredLocalRecordings,
  recordingFilename,
  revokeRecordingUrls,
  type StoredLocalRecording,
} from '../services/localRecording';
import { Card } from '../components/ui/Card';

interface RecordingRow {
  id: string;
  recordingId: string;
  room: string;
  roomSlug: string;
  startedAt: number;
  endedAt: number;
  updatedAt: number;
  status: string;
  downloadUrl: string;
}

const UI = {
  ar: {
    title: 'تسجيلات الحصص',
    denied: 'هذه الصفحة للمسؤول فقط.',
    back: 'العودة للوحة التحكم',
    hint: 'التسجيلات المحلية محفوظة على هذا الجهاز. تسجيلات JaaS السحابية بتتخزن 24 ساعة عند 8x8.',
    error: 'تعذّر تحميل السجل. تأكد من نشر قواعد Firestore.',
    delete: 'حذف',
    download: 'تنزيل على الجهاز',
    open: 'فتح الرابط',
    room: 'الغرفة',
    date: 'التاريخ',
    duration: 'المدة',
    size: 'الحجم',
    status: 'الحالة',
    recording: 'جارٍ التسجيل',
    processing: 'جارٍ التجاهيز',
    ready: 'جاهز',
    local: 'على الجهاز',
    noLink: 'الرابط هيظهر بعد انتهاء الرفع',
    deleted: 'اتمسح السجل',
    localTitle: 'التسجيلات على هذا الجهاز',
    localHint: 'التسجيل بيحصل على جهاز الأدمن مباشرة من مصادر الفيديو والصوت، ومفيش وسائط بتترفع على Firebase.',
    localEmpty: 'مفيش تسجيلات محلية لسه. ابدأ التسجيل من شريط الاجتماع.',
    loading: 'جارٍ التحميل...',
    cloudTitle: 'تسجيلات JaaS السحابية',
    cloudEmpty: 'مفيش تسجيلات سحابية لسه.',
    attendance: 'تقرير الحضور',
  },
  en: {
    title: 'Lesson recordings',
    denied: 'Administrator access only.',
    back: 'Back to dashboard',
    hint: 'Local recordings are saved on this device. JaaS cloud recordings stay at 8x8 for 24 hours.',
    error: 'Could not load recordings. Check that Firestore rules are published.',
    delete: 'Delete',
    download: 'Download to device',
    open: 'Open link',
    room: 'Room',
    date: 'Date',
    duration: 'Duration',
    size: 'Size',
    status: 'Status',
    recording: 'Recording',
    processing: 'Processing',
    ready: 'Ready',
    local: 'On device',
    noLink: 'Link appears once upload finishes',
    deleted: 'Record removed',
    localTitle: 'Recordings on this device',
    localHint: 'The admin records the live media streams directly on this device. No media is uploaded to Firebase.',
    localEmpty: 'No local recordings yet. Start recording from the meeting toolbar.',
    loading: 'Loading...',
    cloudTitle: 'JaaS cloud recordings',
    cloudEmpty: 'No cloud recordings yet.',
    attendance: 'Attendance report',
  },
};

function readNumber(value: unknown): number {
  const direct = Number(value);
  if (Number.isFinite(direct) && direct > 0) return direct;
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

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const mins = Math.floor(seconds / 60);
  return `${mins}m ${String(Math.floor(seconds % 60)).padStart(2, '0')}s`;
}

function formatBytes(bytes: number) {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function RecordingsPage() {
  const { language, firebaseUser, user } = useApp();
  const copy = UI[language];
  const isAdmin = isAdminRole(user?.role, firebaseUser?.uid);
  const [rows, setRows] = useState<RecordingRow[]>([]);
  const [localRows, setLocalRows] = useState<StoredLocalRecording[]>([]);
  const [loading, setLoading] = useState(true);
  const [localLoading, setLocalLoading] = useState(true);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    const unsubscribe = onSnapshot(
      query(collection(db, 'recordingLogs'), orderBy('updatedAt', 'desc')),
      (snapshot) => {
        setRows(
          snapshot.docs.map((item) => {
            const data = item.data();
            return {
              id: item.id,
              recordingId: String(data.recordingId || item.id),
              room: String(data.room || ''),
              roomSlug: String(data.roomSlug || ''),
              startedAt: readNumber(data.startedAt),
              endedAt: readNumber(data.endedAt),
              updatedAt: readNumber(data.updatedAt),
              status: String(data.status || 'processing'),
              downloadUrl: String(data.downloadUrl || ''),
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

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    listStoredLocalRecordings()
      .then((items) => {
        if (cancelled) {
          revokeRecordingUrls(items);
          return;
        }
        setLocalRows((previous) => {
          revokeRecordingUrls(previous);
          return items;
        });
        setLocalLoading(false);
      })
      .catch(() => setLocalLoading(false));
    return () => {
      cancelled = true;
      setLocalRows((previous) => {
        revokeRecordingUrls(previous);
        return [];
      });
    };
  }, [isAdmin]);

  const sorted = useMemo(() => [...rows].sort((a, b) => b.updatedAt - a.updatedAt), [rows]);

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 2000);
  };

  const remove = async (row: RecordingRow) => {
    try {
      await deleteDoc(doc(db, 'recordingLogs', row.id));
      flash(copy.deleted);
    } catch {
      setError(true);
    }
  };

  const removeLocal = async (row: StoredLocalRecording) => {
    try {
      await deleteLocalRecording(row.id);
      setLocalRows((previous) => {
        revokeRecordingUrls([row]);
        return previous.filter((item) => item.id !== row.id);
      });
      flash(copy.deleted);
    } catch {
      flash(copy.error);
    }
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
      <h1 className="font-display text-2xl font-bold text-[#0B0F15] dark:text-white">
        {copy.title}
      </h1>
      <p className="text-xs text-slate-500 dark:text-slate-400">{copy.hint}</p>
      {notice && <p className="text-xs font-semibold text-emerald-600">{notice}</p>}
      {error && <p className="text-xs text-red-600 dark:text-red-400">{copy.error}</p>}

      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-[#0B0F15] dark:text-white">{copy.localTitle}</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{copy.localHint}</p>
        </div>
        {localLoading ? (
          <Card padding="lg" className="text-center text-xs text-slate-500">{copy.loading}</Card>
        ) : localRows.length === 0 ? (
          <Card padding="lg" className="text-center text-xs text-slate-500">{copy.localEmpty}</Card>
        ) : (
          <Card padding="md" className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-start text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-2 py-2 text-start">{copy.room}</th>
                  <th className="px-2 py-2 text-start">{copy.date}</th>
                  <th className="px-2 py-2 text-start">{copy.duration}</th>
                  <th className="px-2 py-2 text-start">{copy.size}</th>
                  <th className="px-2 py-2 text-start">{copy.status}</th>
                  <th className="px-2 py-2 text-start">—</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {localRows.map((row) => (
                  <tr key={row.id} className="text-[#0B0F15] dark:text-slate-200">
                    <td className="px-2 py-2 font-semibold" dir="ltr">{row.room}</td>
                    <td className="px-2 py-2">{formatTime(row.startedAt, language)}</td>
                    <td className="px-2 py-2">{formatDuration(row.durationMs / 1000)}</td>
                    <td className="px-2 py-2">{formatBytes(row.size)}</td>
                    <td className="px-2 py-2">
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
                        {copy.local}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => downloadRecordingUrl(row.url, recordingFilename(row))}
                          title={copy.download}
                          aria-label={`${copy.download} — ${row.room}`}
                          className="grid h-8 w-8 place-items-center rounded-lg bg-[#8FD3FF]/20 text-[#0B6FA8] hover:bg-[#8FD3FF]/35 dark:text-[#8FD3FF]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeLocal(row)}
                          title={copy.delete}
                          aria-label={`${copy.delete} — ${row.room}`}
                          className="grid h-8 w-8 place-items-center rounded-lg bg-red-500/15 text-red-500 hover:bg-red-500/25"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-bold text-[#0B0F15] dark:text-white">{copy.cloudTitle}</h2>
        {loading ? (
          <Card padding="lg" className="text-center text-xs text-slate-500">{copy.loading}</Card>
        ) : sorted.length === 0 ? (
          <Card padding="lg" className="text-center text-xs text-slate-500">{copy.cloudEmpty}</Card>
        ) : (
          <Card padding="md" className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-start text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-2 py-2 text-start">{copy.room}</th>
                  <th className="px-2 py-2 text-start">{copy.date}</th>
                  <th className="px-2 py-2 text-start">{copy.duration}</th>
                  <th className="px-2 py-2 text-start">{copy.status}</th>
                  <th className="px-2 py-2 text-start">—</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sorted.map((row) => {
                  const end = row.endedAt || row.updatedAt;
                  const statusLabel =
                    row.status === 'ready'
                      ? copy.ready
                      : row.status === 'recording'
                        ? copy.recording
                        : copy.processing;
                  return (
                    <tr key={row.id} className="text-[#0B0F15] dark:text-slate-200">
                      <td className="px-2 py-2 font-semibold" dir="ltr">
                        {row.roomSlug || row.room || row.recordingId}
                      </td>
                      <td className="px-2 py-2">{formatTime(row.startedAt || row.updatedAt, language)}</td>
                      <td className="px-2 py-2">
                        {formatDuration(row.startedAt ? (end - row.startedAt) / 1000 : 0)}
                      </td>
                      <td className="px-2 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            row.status === 'ready'
                              ? 'bg-emerald-500/15 text-emerald-600'
                              : 'bg-amber-500/15 text-amber-600'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center justify-end gap-1.5">
                          {row.downloadUrl ? (
                            <>
                              <a
                                href={row.downloadUrl}
                                download
                                target="_blank"
                                rel="noreferrer"
                                title={copy.download}
                                aria-label={copy.download}
                                className="grid h-8 w-8 place-items-center rounded-lg bg-[#8FD3FF]/20 text-[#0B6FA8] hover:bg-[#8FD3FF]/35 dark:text-[#8FD3FF]"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                              <a
                                href={row.downloadUrl}
                                target="_blank"
                                rel="noreferrer"
                                title={copy.open}
                                aria-label={copy.open}
                                className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </>
                          ) : (
                            <span className="text-[10px] text-slate-400">{copy.noLink}</span>
                          )}
                          <button
                            type="button"
                            onClick={() => void remove(row)}
                            title={copy.delete}
                            aria-label={copy.delete}
                            className="grid h-8 w-8 place-items-center rounded-lg bg-red-500/15 text-red-500 hover:bg-red-500/25"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
      </section>

      <div className="flex flex-wrap gap-3">
        <Link to="/admin" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:underline">
          <Video className="h-3.5 w-3.5" />
          {copy.back}
        </Link>
        <Link to="/admin/attendance" className="text-xs text-slate-500 hover:underline">
          {copy.attendance}
        </Link>
      </div>
    </div>
  );
}
