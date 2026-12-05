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
  },
};

export function AdminPage() {
  const { language, firebaseUser, user } = useApp();
  const copy = UI[language];
  const [requests, setRequests] = useState<RequestDoc[]>([]);
  const [error, setError] = useState('');
  const isAdmin = isAdminRole(user?.role, firebaseUser?.uid);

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
          <Link
            to="/admin/recordings"
            className="rounded-[10px] border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {copy.recordings}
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
    </div>
  );
}
