import { useEffect, useState } from 'react';
import {
  approveRecording,
  revokeRecording,
  watchMyRecordingAccess,
  watchRecordingGrants,
} from '../services/recordingAccess';

/**
 * Recording is never a self-service feature. The main admin decides who may
 * record; the client gate only mirrors what Firestore rules already enforce.
 */
export function useRecordingAccess(uid?: string | null, isAdmin = false) {
  const [granted, setGranted] = useState(false);
  const [grants, setGrants] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!uid) {
      setGranted(false);
      return;
    }
    return watchMyRecordingAccess(uid, setGranted);
  }, [uid]);

  useEffect(() => {
    if (!isAdmin) {
      setGrants({});
      return;
    }
    return watchRecordingGrants(setGrants);
  }, [isAdmin]);

  return {
    granted,
    canRecord: isAdmin || granted,
    grants,
    approve: approveRecording,
    revoke: revokeRecording,
  };
}
