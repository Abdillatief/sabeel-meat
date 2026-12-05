import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, DoorOpen, Plus, Video } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useRooms } from '../hooks/useRooms';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageTransition } from '../components/ui/PageTransition';
import { getInviteUrl, toMeetPath } from '../services/jitsi/config';

const UI = {
  ar: {
    title: 'غرفي الثابتة',
    subtitle: 'كل غرفة ليها رابط خاص ثابت. ابعت الرابط مرة للطلاب واستخدمه في كل حصة.',
    create: 'أنشئ غرفة جديدة',
    roomTitle: 'اسم الغرفة',
    subject: 'المادة (اختياري)',
    namePlaceholder: 'مثلاً: رياضيات - الصف التالت',
    subjectPlaceholder: 'رياضيات',
    waiting: 'غرفة انتظار (الطالب يدخل بعد موافقتك)',
    createBtn: 'إنشاء الغرفة',
    noRooms: 'لسه مفيش غرف. أنشئ أول غرفة وابدأ.',
    open: 'افتح الغرفة',
    copy: 'نسخ الرابط الثابت',
    copied: 'تم نسخ الرابط',
    fixed: 'رابط ثابت',
    needTeacher: 'صلاحية المعلم مطلوبة. قدّم من صفحة طلب المعلم.',
    error: 'تعذّر إنشاء الغرفة. جرّب تاني.',
  },
  en: {
    title: 'My fixed rooms',
    subtitle: 'Every room has one permanent private link. Send it once and reuse it every class.',
    create: 'Create a new room',
    roomTitle: 'Room title',
    subject: 'Subject (optional)',
    namePlaceholder: 'e.g. Maths — Year 3',
    subjectPlaceholder: 'Maths',
    waiting: 'Waiting room (students enter after you approve)',
    createBtn: 'Create room',
    noRooms: 'No rooms yet. Create your first room to get started.',
    open: 'Open room',
    copy: 'Copy permanent link',
    copied: 'Link copied',
    fixed: 'Permanent link',
    needTeacher: 'Teacher access required. Apply from the teacher request page.',
    error: 'Could not create the room. Please try again.',
  },
};

/** One room = one permanent slug = one link reused for every lesson. */
export function RoomsPage() {
  const { language } = useApp();
  const copy = UI[language];
  const navigate = useNavigate();
  const { rooms, loading, canCreate, createRoom } = useRooms();
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [waitingEnabled, setWaitingEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');

  const copyInvite = async (slug: string) => {
    const url = getInviteUrl(slug);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement('textarea');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      input.remove();
    }
    setCopied(slug);
    window.setTimeout(() => setCopied(''), 2000);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError(copy.error);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await createRoom({ title, subject, waitingEnabled });
      setTitle('');
      setSubject('');
    } catch {
      setError(copy.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageTransition className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#0B0F15] dark:text-white">
          {copy.title}
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{copy.subtitle}</p>
      </div>

      {canCreate && (
        <Card padding="md">
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {copy.roomTitle}
              </label>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={copy.namePlaceholder}
                maxLength={120}
                className="w-full rounded-[12px] border border-[#E3EAF2] bg-[#F7FAFC] px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#8FD3FF] dark:border-white/10 dark:bg-[#121212] dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {copy.subject}
              </label>
              <input
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder={copy.subjectPlaceholder}
                maxLength={120}
                className="w-full rounded-[12px] border border-[#E3EAF2] bg-[#F7FAFC] px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#8FD3FF] dark:border-white/10 dark:bg-[#121212] dark:text-white"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 sm:col-span-2">
              <input
                type="checkbox"
                checked={waitingEnabled}
                onChange={(event) => setWaitingEnabled(event.target.checked)}
                className="accent-[#8FD3FF]"
              />
              {copy.waiting}
            </label>
            <div className="flex items-center gap-3 sm:col-span-2">
              <Button type="submit" variant="primary" icon={<Plus className="h-4 w-4" />} disabled={busy}>
                {copy.createBtn}
              </Button>
              {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
            </div>
          </form>
        </Card>
      )}

      {!canCreate && (
        <Card padding="md" className="text-xs text-amber-700 dark:text-amber-300">
          {copy.needTeacher}
        </Card>
      )}

      {loading ? (
        <p className="text-xs text-slate-500">…</p>
      ) : rooms.length === 0 ? (
        <Card padding="lg" className="text-center text-xs text-slate-500">
          {copy.noRooms}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rooms.map((room) => (
            <Card key={room.id} padding="md" className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-[#0B0F15] dark:text-white">
                    {room.title}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {room.subject || copy.fixed}
                  </p>
                </div>
                <span className="rounded-full bg-[#8FD3FF]/20 px-2 py-1 text-[10px] font-bold text-[#1D74CE] dark:text-[#8FD3FF]">
                  {copy.fixed}
                </span>
              </div>
              <p dir="ltr" className="rounded-[10px] bg-[#F7FAFC] px-3 py-2 text-[11px] font-mono text-slate-600 dark:bg-[#121212] dark:text-slate-300">
                {getInviteUrl(room.slug)}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Video className="h-3.5 w-3.5" />}
                  onClick={() => navigate(toMeetPath(room.slug))}
                >
                  {copy.open}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={copied === room.slug ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  onClick={() => void copyInvite(room.slug)}
                >
                  {copied === room.slug ? copy.copied : copy.copy}
                </Button>
              </div>
              <p className="flex items-center gap-1 text-[10px] text-slate-400">
                <DoorOpen className="h-3 w-3" />
                {room.settings.waitingEnabled ? copy.waiting : copy.fixed}
              </p>
            </Card>
          ))}
        </div>
      )}
    </PageTransition>
  );
}
