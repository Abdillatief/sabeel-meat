import React, { Suspense, lazy, useEffect } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
} from 'react-router-dom';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { AppProvider, useApp } from './context/AppContext';
import { AppLayout } from './components/layout/AppLayout';
import { WaitingAlertToast } from './components/layout/WaitingAlertToast';
import { WaitingAlertsProvider } from './hooks/useWaitingAlerts';
import { PageLoadingSkeleton } from './components/ui/Skeleton';
import { unlockSound } from './services/sound';
import { initAppUpdate } from './services/appUpdate';
import { isNativeApp } from './services/appEnvironment';
import { initNativeGoogleAuth } from './services/nativeGoogleAuth';
import { requestAllAppPermissions } from './services/appPermissions';
import { initPushUpdates } from './services/pushUpdates';

const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const ClassesPage = lazy(() =>
  import('./pages/ClassesPage').then((m) => ({ default: m.ClassesPage }))
);
const SchedulePage = lazy(() =>
  import('./pages/SchedulePage').then((m) => ({ default: m.SchedulePage }))
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const MeetingRoomPage = lazy(() =>
  import('./pages/MeetingRoomPage').then((m) => ({ default: m.MeetingRoomPage }))
);
const MeetPage = lazy(() =>
  import('./pages/MeetPage').then((m) => ({ default: m.MeetPage }))
);
const RoomsPage = lazy(() =>
  import('./pages/RoomsPage').then((m) => ({ default: m.RoomsPage }))
);
const ApplyTeacherPage = lazy(() =>
  import('./pages/ApplyTeacherPage').then((m) => ({ default: m.ApplyTeacherPage }))
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);
const AttendancePage = lazy(() =>
  import('./pages/AttendancePage').then((m) => ({ default: m.AttendancePage }))
);
const RecordingsPage = lazy(() =>
  import('./pages/RecordingsPage').then((m) => ({ default: m.RecordingsPage }))
);

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { authReady, isAuthenticated } = useApp();
  if (!authReady) {
    return <div className="min-h-screen bg-[#F7FAFC] dark:bg-[#0B0F15]" />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function LoginRoute() {
  const { isAuthenticated } = useApp();
  return isAuthenticated ? <Navigate to="/dashboard" replace /> : <LoginPage />;
}

function FallbackRoute() {
  const { isAuthenticated } = useApp();
  return <Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />;
}

function AnimatedRoutes() {
  const location = useLocation();
  const { authReady } = useApp();

  if (!authReady) {
    return <div className="min-h-screen bg-[#F7FAFC] dark:bg-[#0B0F15]" />;
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7FAFC] dark:bg-[#0B0F15] p-6 sm:p-8 max-w-[1360px] mx-auto">
          <PageLoadingSkeleton />
        </div>
      }
    >
      <AnimatePresence mode="wait">
        <div key={location.pathname} className="contents">
          <Outlet />
        </div>
      </AnimatePresence>
    </Suspense>
  );
}

function RouteShell() {
  return (
    <>
      <AnimatedRoutes />
      <WaitingAlertToast />
    </>
  );
}

// A data router is required for useBlocker(): browser Back must ask for
// confirmation while a lesson is live instead of silently leaving the room.
const router = createBrowserRouter([
  {
    element: <RouteShell />,
    children: [
      { path: '/login', element: <LoginRoute /> },

      // Public Sabeel-branded room: /meet/m-XXXX (fixed per classroom)
      { path: '/meet/:roomSlug', element: <MeetPage /> },
      { path: '/apply-teacher', element: <ApplyTeacherPage /> },

      {
        element: (
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        ),
        children: [
          { path: '/dashboard', element: <DashboardPage /> },
          { path: '/rooms', element: <RoomsPage /> },
          { path: '/admin', element: <AdminPage /> },
          { path: '/admin/attendance', element: <AttendancePage /> },
          { path: '/admin/recordings', element: <RecordingsPage /> },
          { path: '/classes', element: <ClassesPage /> },
          { path: '/schedule', element: <SchedulePage /> },
          { path: '/profile', element: <ProfilePage /> },
          { path: '/settings', element: <SettingsPage /> },
        ],
      },

      {
        path: '/meeting',
        element: (
          <ProtectedRoute>
            <MeetingRoomPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/meeting/:classId',
        element: (
          <ProtectedRoute>
            <MeetingRoomPage />
          </ProtectedRoute>
        ),
      },

      { path: '*', element: <FallbackRoute /> },
    ],
  },
]);

export default function App() {
  // Mobile browsers only allow audio after a real gesture. Unlock once on the
  // first tap/key anywhere in the app; effects themselves stay silent until then.
  useEffect(() => {
    const unlock = () => unlockSound();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    initAppUpdate();
  }, []);

  useEffect(() => {
    if (!isNativeApp()) return;
    void (async () => {
      await requestAllAppPermissions();
      initNativeGoogleAuth().catch(() => undefined);
      initPushUpdates().catch(() => undefined);
    })();
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <WaitingAlertsProvider>
          <RouterProvider router={router} />
        </WaitingAlertsProvider>
      </AppProvider>
    </MotionConfig>
  );
}
