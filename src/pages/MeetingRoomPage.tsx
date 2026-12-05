import { Navigate, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { normalizeRoomSlug } from '../services/jitsi/config';

/**
 * Backward-compatible shim for old /meeting/:classId links.
 * All meeting UI now lives in the white-label /meet/:roomSlug page;
 * Jitsi's own interface is no longer mounted anywhere in the app.
 */
export function MeetingRoomPage() {
  const { classId = '' } = useParams();
  const { classes, classesLoading } = useApp();

  if (classesLoading) {
    return <div className="min-h-dvh bg-[#121212]" aria-busy="true" />;
  }

  const target = classes.find((item) => item.id === classId);
  const slug = normalizeRoomSlug(target?.roomCode || classId || 'sabeel-live');
  return <Navigate to={`/meet/${slug}`} replace />;
}
