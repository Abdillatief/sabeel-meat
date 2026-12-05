import type {
  ClassDoc,
  MeetingDoc,
  NotificationDoc,
  SettingsDoc,
  StudentDoc,
  TeacherDoc,
  UserDoc,
} from '../types';

/**
 * Dev-only demo workspace. Used when the user clicks "دخول تجريبي" on the
 * login screen. It never touches Firebase, so every page can be explored
 * offline on localhost even before Google OAuth is configured.
 */

export const DEMO_UID = 'demo-sabeel-instructor';

export const DEMO_AUTH_USER = {
  uid: DEMO_UID,
  email: 'demo.instructor@sabeel.local',
  displayName: 'أ. سبيل التجريبي',
  photoURL: '',
  emailVerified: true,
};

function dateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const DEMO_USER: UserDoc = {
  id: DEMO_UID,
  ownerId: DEMO_UID,
  name: 'أ. سبيل التجريبي',
  email: 'demo.instructor@sabeel.local',
  role: 'Instructor',
  department: 'الرياضيات وعلوم الحاسوب',
  cohort: 'دفعة 1447',
  timezone: 'Asia/Riyadh',
  bio: 'حساب تجريبي لاستكشاف جميع أقسام منصة سبيل ميت.',
  avatarUrl: '',
  initials: 'سب',
};

export const DEMO_CLASSES: ClassDoc[] = [
  {
    id: 'cls-demo-math',
    ownerId: DEMO_UID,
    code: 'MATH-101',
    title: 'أساسيات التفاضل والتكامل',
    discipline: 'Mathematics',
    teacherId: 'tch-demo-1',
    instructorName: 'أ. سبيل التجريبي',
    instructorTitle: 'دكتور في الرياضيات',
    instructorAvatar: '',
    scheduleSummary: 'الأحد والثلاثاء · 10:00 ص',
    roomCode: 'math',
    totalSessions: 16,
    completedSessions: 7,
    enrolledCount: 24,
    description: 'شرح المفاهيم الأساسية للنهايات والمشتقات والتكامل مع تطبيقات عملية.',
    syllabusTopics: ['النهايات', 'المشتقات', 'قواعد الاشتقاق', 'التكامل', 'تطبيقات'],
    isLiveNow: true,
  },
  {
    id: 'cls-demo-quran',
    ownerId: DEMO_UID,
    code: 'QURAN-201',
    title: 'تفسير سورة البقرة',
    discipline: 'Humanities',
    teacherId: 'tch-demo-2',
    instructorName: 'أ. سبيل التجريبي',
    instructorTitle: 'باحث في التفسير',
    instructorAvatar: '',
    scheduleSummary: 'الإثنين والاربعاء · 8:00 م',
    roomCode: 'quran',
    totalSessions: 12,
    completedSessions: 4,
    enrolledCount: 18,
    description: 'قراءة ميسّرة في آيات سورة البقرة مع وقفات عند المسائل الفقهية واللغوية.',
    syllabusTopics: ['المقدمة', 'أحكام الصيام', 'آيات الربا', 'الوصية'],
    isLiveNow: false,
  },
  {
    id: 'cls-demo-cs',
    ownerId: DEMO_UID,
    code: 'CS-310',
    title: 'هندسة البرمجيات',
    discipline: 'Computer Science',
    teacherId: 'tch-demo-3',
    instructorName: 'أ. سبيل التجريبي',
    instructorTitle: 'مهندس برمجيات',
    instructorAvatar: '',
    scheduleSummary: 'الخميس · 5:00 م',
    roomCode: 'teacher-123',
    totalSessions: 10,
    completedSessions: 2,
    enrolledCount: 31,
    description: 'دورات حياة التطوير، أنماط التصميم، واختبار البرمجيات.',
    syllabusTopics: ['Scrum', 'UML', 'أنماط التصميم', 'الاختبارات'],
    isLiveNow: false,
  },
];

export const DEMO_MEETINGS: MeetingDoc[] = [
  {
    id: 'mtg-demo-1',
    ownerId: DEMO_UID,
    classId: 'cls-demo-math',
    courseCode: 'MATH-101',
    title: 'محاضرة المشتقات الجزئية',
    instructorName: 'أ. سبيل التجريبي',
    instructorAvatar: '',
    scheduledDate: dateOffset(0),
    startTime: '10:00',
    endTime: '11:30',
    durationMinutes: 90,
    roomCode: 'math',
    status: 'live',
    sessionType: 'Live Lecture',
    reminderEnabled: true,
  },
  {
    id: 'mtg-demo-2',
    ownerId: DEMO_UID,
    classId: 'cls-demo-quran',
    courseCode: 'QURAN-201',
    title: 'ندوة تفسير آيات الصيام',
    instructorName: 'أ. سبيل التجريبي',
    instructorAvatar: '',
    scheduledDate: dateOffset(1),
    startTime: '20:00',
    endTime: '21:00',
    durationMinutes: 60,
    roomCode: 'quran',
    status: 'upcoming',
    sessionType: 'Seminar Discussion',
    reminderEnabled: true,
  },
  {
    id: 'mtg-demo-3',
    ownerId: DEMO_UID,
    classId: 'cls-demo-cs',
    courseCode: 'CS-310',
    title: 'ورشة أنماط التصميم',
    instructorName: 'أ. سبيل التجريبي',
    instructorAvatar: '',
    scheduledDate: dateOffset(3),
    startTime: '17:00',
    endTime: '18:30',
    durationMinutes: 90,
    roomCode: 'teacher-123',
    status: 'upcoming',
    sessionType: 'Lab Workshop',
    reminderEnabled: false,
  },
];

export const DEMO_TEACHERS: TeacherDoc[] = [
  {
    id: 'tch-demo-1',
    ownerId: DEMO_UID,
    name: 'أ. سبيل التجريبي',
    title: 'دكتور في الرياضيات',
    department: 'Mathematics',
    avatarUrl: '',
  },
  {
    id: 'tch-demo-2',
    ownerId: DEMO_UID,
    name: 'أ. سبيل التجريبي',
    title: 'باحث في التفسير',
    department: 'Humanities',
    avatarUrl: '',
  },
];

export const DEMO_STUDENTS: StudentDoc[] = [
  { id: 'std-1', ownerId: DEMO_UID, classId: 'cls-demo-math', name: 'أحمد محمد', studentCode: 'S-101', cohort: '1447', avatarUrl: '', status: 'active' },
  { id: 'std-2', ownerId: DEMO_UID, classId: 'cls-demo-math', name: 'ليلى عبدالله', studentCode: 'S-102', cohort: '1447', avatarUrl: '', status: 'active' },
  { id: 'std-3', ownerId: DEMO_UID, classId: 'cls-demo-math', name: 'يوسف السالم', studentCode: 'S-103', cohort: '1447', avatarUrl: '', status: 'excused' },
  { id: 'std-4', ownerId: DEMO_UID, classId: 'cls-demo-quran', name: 'مريم الحربي', studentCode: 'S-201', cohort: '1447', avatarUrl: '', status: 'active' },
];

export const DEMO_NOTIFICATIONS: NotificationDoc[] = [
  { id: 'ntf-1', ownerId: DEMO_UID, title: 'المحاضرة تبدأ الآن', courseCode: 'MATH-101', detail: 'تم فتح غرفة MATH-101 · انضم الآن', category: 'session', read: false, createdAt: Date.now() - 1000 * 60 * 5 },
  { id: 'ntf-2', ownerId: DEMO_UID, title: 'ندوة جديدة', courseCode: 'QURAN-201', detail: 'أضيفت ندوة تفسير آيات الصيام إلى جدولك', category: 'schedule', read: false, createdAt: Date.now() - 1000 * 60 * 60 * 3 },
  { id: 'ntf-3', ownerId: DEMO_UID, title: 'ملاحظات المحاضرة', courseCode: 'CS-310', detail: 'تم حفظ ملاحظات ورشة أنماط التصميم', category: 'note', read: true, createdAt: Date.now() - 1000 * 60 * 60 * 26 },
];

export const DEMO_SETTINGS: Omit<SettingsDoc, 'ownerId'> = {
  language: 'ar',
  theme: 'light',
  microphoneId: '',
  cameraId: '',
  speakerId: '',
  autoMuteOnJoin: true,
  cameraOffOnJoin: true,
  sessionReminders: true,
  chatMentions: true,
  materialUploads: true,
  weeklyDigest: false,
  compactSchedule: false,
};

export const DEMO_NOTES: Record<string, string> = {
  'cls-demo-math': 'ملاحظات تجريبية:\n- قاعدة السلسلة\n- المشتقة الثانية\n- أمثلة تطبيقية.',
};
