import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Send } from 'lucide-react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

const UI = {
  ar: {
    title: 'طلب صلاحية معلم',
    intro: 'قدّم طلبك وهيتم مراجعته من المسؤول. لو تمت الموافقة هتقدر تنشئ غرف ثابتة وتدير الحصص.',
    signIn: 'سجّل بحساب Google أولاً',
    login: 'تسجيل الدخول',
    name: 'الاسم',
    email: 'الإيميل',
    subject: 'المادة اللي هتدرّسها',
    message: 'رسالة قصيرة عنك',
    send: 'إرسال الطلب',
    pending: 'طلبك قيد المراجعة',
    approved: 'تمت الموافقة على طلبك — أنت معلم دلوقتي',
    rejected: 'تم رفض الطلب. تقدر تقدّم طلب جديد.',
    error: 'تعذّر إرسال الطلب. حاول تاني.',
    back: 'العودة للرئيسية',
  },
  en: {
    title: 'Apply to become a teacher',
    intro: 'Send a request and an administrator will review it. Once approved you can create fixed rooms and manage classes.',
    signIn: 'Sign in with Google first',
    login: 'Sign in',
    name: 'Name',
    email: 'Email',
    subject: 'Subject you teach',
    message: 'A short note about you',
    send: 'Send request',
    pending: 'Your request is under review',
    approved: 'Approved — you are a teacher now',
    rejected: 'Request rejected. You can apply again.',
    error: 'Could not send the request. Please try again.',
    back: 'Back to home',
  },
};

export function ApplyTeacherPage() {
  const { language, firebaseUser, user, login } = useApp();
  const copy = UI[language];
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const uid = firebaseUser?.uid || '';
  const anonymous = Boolean(firebaseUser?.isAnonymous);

  useEffect(() => {
    if (!uid || anonymous) return;
    const unsubscribe = onSnapshot(
      doc(db, 'teacherRequests', uid),
      (snapshot) => setStatus(snapshot.exists() ? String(snapshot.data().status || '') : ''),
      () => setStatus('')
    );
    return unsubscribe;
  }, [uid, anonymous]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!uid || anonymous || !subject.trim()) return;
    setBusy(true);
    setError('');
    try {
      await setDoc(doc(db, 'teacherRequests', uid), {
        uid,
        name: String(user?.name || firebaseUser?.displayName || ''),
        email: String(user?.email || firebaseUser?.email || ''),
        subject: subject.trim().slice(0, 120),
        message: message.trim().slice(0, 600),
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      setStatus('pending');
    } catch {
      setError(copy.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F7FAFC] px-4 py-10 dark:bg-[#0B0F15]">
      <div className="mx-auto max-w-xl space-y-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B0F15] dark:text-white">
            {copy.title}
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{copy.intro}</p>
        </div>

        {!firebaseUser || anonymous ? (
          <Card padding="lg" className="space-y-4 text-center">
            <p className="text-sm font-semibold text-[#0B0F15] dark:text-white">{copy.signIn}</p>
            <Button variant="primary" onClick={() => void login()}>
              {copy.login}
            </Button>
          </Card>
        ) : (
          <Card padding="lg">
            {status === 'approved' ? (
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5" />
                {copy.approved}
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {copy.name}
                  </label>
                  <input
                    value={user?.name || firebaseUser.displayName || ''}
                    readOnly
                    className="w-full rounded-[12px] border border-[#E3EAF2] bg-[#EEF4F9] px-3.5 py-2.5 text-sm dark:border-white/10 dark:bg-[#121212] dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {copy.email}
                  </label>
                  <input
                    value={user?.email || firebaseUser.email || ''}
                    readOnly
                    dir="ltr"
                    className="w-full rounded-[12px] border border-[#E3EAF2] bg-[#EEF4F9] px-3.5 py-2.5 text-sm dark:border-white/10 dark:bg-[#121212] dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {copy.subject}
                  </label>
                  <input
                    required
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    maxLength={120}
                    className="w-full rounded-[12px] border border-[#E3EAF2] bg-[#F7FAFC] px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#8FD3FF] dark:border-white/10 dark:bg-[#121212] dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {copy.message}
                  </label>
                  <textarea
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    rows={3}
                    maxLength={600}
                    className="w-full rounded-[12px] border border-[#E3EAF2] bg-[#F7FAFC] px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#8FD3FF] dark:border-white/10 dark:bg-[#121212] dark:text-white"
                  />
                </div>
                {status === 'pending' && (
                  <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">{copy.pending}</p>
                )}
                {status === 'rejected' && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400">{copy.rejected}</p>
                )}
                {error && <p className="text-xs text-red-600">{error}</p>}
                <Button type="submit" variant="primary" icon={<Send className="h-4 w-4" />} disabled={busy || status === 'pending'}>
                  {copy.send}
                </Button>
              </form>
            )}
          </Card>
        )}

        <Link to="/" className="text-xs text-slate-500 hover:underline">
          {copy.back}
        </Link>
      </div>
    </div>
  );
}
