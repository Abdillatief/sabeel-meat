import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ShieldAlert, X } from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { isAdminRole } from '../services/roles';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import {
  fetchTurnSettings,
  probeRelay,
  type TurnSettings,
} from '../services/turnRelay';

interface RequestDoc {
  uid: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  requestedAt: number;
}

const UI = {
  ar: {
    title: 'لوحة الموافقة على المعلمين',
    denied: 'هذه الصفحة للمسؤول فقط.',
    empty: 'لا توجد طلبات معلّقة.',
    approve: 'موافقة',
    reject: 'رفض',
    error: 'تعذّر تحديث الطلب. تأكد من نشر قواعد Firestore.',
    back: 'العودة للوحة التحكم',
    attendance: 'تقرير الحضور',
    recordings: 'سجل التسجيلات',
    turnTitle: 'ريلاي TURN لصوت الطلاب على الشبكات المفلترة',
    turnHint:
      'بيانات الريلاي متخزنة كأسرار على السيرفر (Cloudflare Worker) — مش في قاعدة البيانات ولا في كود المتصفح. السيرفر بيدي كل مشارك بيانات مؤقتة بعد التحقق من جلسته، فأي حد بره الحصة مش يقدر يقرأها.',
    turnStatusConfigured: 'مضبوط على السيرفر',
    turnStatusMissing: 'مش مضبوط — اتصال مباشر بس',
    turnChecking: 'جارٍ التحقق...',
    turnTest: 'اختبار الريلاي',
    turnTesting: 'جارٍ الاختبار...',
    turnRelayOk: 'الريلاي شغال — اتلقى مسار relay.',
    turnRelayMissing: 'ملقيناش مسار relay. راجع مفاتيح TURN أو بيانات الريلاي.',
    turnSetupHint:
      'لتفعيله: اعمل مفتاح TURN من Cloudflare (Realtime ← TURN) وبعدها شغّل الأوامر دي مرة واحدة من مجلد المشروع:',
    turnSetupStatic: 'أو سجّل ريلاي جاهز (coturn / Metered):',
  },
  en: {
    title: 'Teacher approvals',
    denied: 'Administrator access only.',
    empty: 'No pending requests.',
    approve: 'Approve',
    reject: 'Reject',
    error: 'Could not update the request. Check that Firestore rules are published.',
    back: 'Back to dashboard',
    attendance: 'Attendance report',
    recordings: 'Recordings',
    turnTitle: 'TURN relay for audio on filtered networks',
    turnHint:
      'Relay credentials live only as server secrets on the Cloudflare Worker — never in the database or the browser bundle. Each participant receives a short-lived credential after their session is verified, so nobody outside the lesson can read it.',
    turnStatusConfigured: 'Configured on the server',
    turnStatusMissing: 'Not configured — direct connections only',
    turnChecking: 'Checking...',
    turnTest: 'Test relay',
    turnTesting: 'Testing...',
    turnRelayOk: 'Relay works — a relay candidate was received.',
    turnRelayMissing: 'No relay candidate. Check the TURN key or relay credentials.',
    turnSetupHint:
      'To enable it: create a TURN key in Cloudflare (Realtime → TURN) and run these once from the project folder:',
    turnSetupStatic: 'Or register a ready relay (coturn / Metered):',
  },
};

export function AdminPage() {
  const { language, firebaseUser, user } = useApp();
  const copy = UI[language];
  const [requests, setRequests] = useState<RequestDoc[]>([]);
  const [error, setError] = useState('');
  const isAdmin = isAdminRole(user?.role, firebaseUser?.uid);
  // Server-issued relay. This screen only shows whether it is configured and
  // tests it; the credentials themselves never pass through Firestore.
  const [turn, setTurn] = useState<TurnSettings | null>(null);
  const [turnLoaded, setTurnLoaded] = useState(false);
  const [turnProbe, setTurnProbe] = useState<'idle' | 'running' | 'relay' | 'missing'>('idle');

  useEffect(() => {
    if (!isAdmin) return;
    const unsubscribe = onSnapshot(
      query(collection(db, 'teacherRequests'), where('status', '==', 'pending')),
      (snapshot) => {
        setRequests(
          snapshot.docs.map((item) => {
            const data = item.data();
            return {
              uid: item.id,
              name: String(data.name || ''),
              email: String(data.email || ''),
              subject: String(data.subject || ''),
              message: String(data.message || ''),
              requestedAt: Number(data.requestedAt?.toMillis?.() || 0),
            };
          })
        );
      },
      () => setError(copy.error)
    );
    return unsubscribe;
  }, [isAdmin, copy.error]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    void fetchTurnSettings({ force: true, timeoutMs: 6000 }).then((saved) => {
      if (cancelled) return;
      setTurn(saved);
      setTurnLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const testTurn = async () => {
    setTurnProbe('running');
    const saved = await fetchTurnSettings({ force: true, timeoutMs: 8000 });
    setTurn(saved);
    setTurnLoaded(true);
    if (!saved) {
      setTurnProbe('missing');
      return;
    }
    const result = await probeRelay(saved);
    setTurnProbe(result.relay ? 'relay' : 'missing');
  };

  const turnStatus =
    turnProbe === 'running'
      ? copy.turnTesting
      : turnProbe === 'relay'
        ? copy.turnRelayOk
        : turnProbe === 'missing'
          ? copy.turnRelayMissing
          : '';

  const decide = async (target: RequestDoc, approved: boolean) => {
    setError('');
    try {
      if (approved && firebaseUser) {
        await updateDoc(doc(db, 'users', target.uid), {
          role: 'teacher',
          roleApprovedBy: firebaseUser.uid,
          roleApprovedAt: serverTimestamp(),
        });
      }
      await updateDoc(doc(db, 'teacherRequests', target.uid), {
        status: approved ? 'approved' : 'rejected',
        reviewedBy: firebaseUser?.uid || '',
        reviewedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'auditLogs'), {
        type: approved ? 'teacher-approved' : 'teacher-rejected',
        actor: firebaseUser?.uid || '',
        target: target.uid,
        at: serverTimestamp(),
      });
    } catch {
      setError(copy.error);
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[#0B0F15] dark:text-white">
          {copy.title}
        </h1>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/attendance"
            className="rounded-[10px] border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {copy.attendance}
          </Link>
        </div>
      </div>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {requests.length === 0 ? (
        <Card padding="lg" className="text-center text-xs text-slate-500">
          {copy.empty}
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((request) => (
            <Card key={request.uid} padding="md" className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[#0B0F15] dark:text-white">
                  {request.name} <span className="text-xs font-normal text-slate-500">({request.subject})</span>
                </p>
                <p dir="ltr" className="text-[11px] text-slate-500">{request.email}</p>
                {request.message && (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{request.message}</p>
                )}
              </div>
              <Button size="sm" variant="primary" icon={<Check className="h-3.5 w-3.5" />} onClick={() => void decide(request, true)}>
                {copy.approve}
              </Button>
              <Button size="sm" variant="secondary" icon={<X className="h-3.5 w-3.5" />} onClick={() => void decide(request, false)}>
                {copy.reject}
              </Button>
            </Card>
          ))}
        </div>
      )}

      <Card padding="lg" className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-[#0B0F15] dark:text-white">{copy.turnTitle}</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            {copy.turnHint}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-md px-2 py-1 text-[11px] font-bold ${
              !turnLoaded
                ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300'
                : turn
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            {!turnLoaded
              ? copy.turnChecking
              : turn
                ? copy.turnStatusConfigured
                : copy.turnStatusMissing}
          </span>
          <Button size="sm" variant="secondary" onClick={() => void testTurn()}>
            {copy.turnTest}
          </Button>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{turnStatus}</span>
        </div>
        {turnLoaded && !turn && (
          <div className="rounded-[10px] border border-slate-200 p-3 text-[11px] leading-relaxed text-slate-500 dark:border-slate-700 dark:text-slate-400">
            <p>{copy.turnSetupHint}</p>
            <pre
              dir="ltr"
              className="mt-1.5 overflow-x-auto rounded-md bg-slate-900 p-2 text-[10px] leading-relaxed text-slate-100"
            >{`npx wrangler secret put TURN_KEY_ID\nnpx wrangler secret put TURN_KEY_API_TOKEN`}</pre>
            <p className="mt-2">{copy.turnSetupStatic}</p>
            <pre
              dir="ltr"
              className="mt-1.5 overflow-x-auto rounded-md bg-slate-900 p-2 text-[10px] leading-relaxed text-slate-100"
            >{`npx wrangler secret put TURN_URL\nnpx wrangler secret put TURN_USERNAME\nnpx wrangler secret put TURN_CREDENTIAL`}</pre>
          </div>
        )}
      </Card>
    </div>
  );
}
