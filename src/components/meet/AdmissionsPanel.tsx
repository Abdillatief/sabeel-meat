import { useEffect, useState } from 'react';
import { Check, Clock, Lock, Unlock, UserCheck, Users, X } from 'lucide-react';
import type { WaitingEntry } from '../../hooks/useRoomAccess';
import { MEET_COPY } from './copy';
import { Panel } from './Panel';

interface AdmissionsPanelProps {
  language: 'ar' | 'en';
  entries: WaitingEntry[];
  onApprove: (uid: string) => void;
  onReject: (uid: string) => void;
  onAdmitAll?: () => void;
  roomLocked?: boolean;
  onToggleLock?: () => void;
  onClose: () => void;
}

/** Requests inside this window can be admitted in one click. */
const QUICK_ADMIT_WINDOW_MS = 5 * 60 * 1000;

function formatWaiting(ms: number, language: 'ar' | 'en') {
  const totalMinutes = Math.max(0, Math.floor(ms / 60000));
  if (totalMinutes < 1) return MEET_COPY[language].lessThanMinute;
  if (totalMinutes < 60) {
    return `${MEET_COPY[language].waitingFor} ${totalMinutes}${language === 'ar' ? ' د' : ' min'}`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${MEET_COPY[language].waitingFor} ${hours}${language === 'ar' ? ' س ' : 'h '}${minutes}${
    language === 'ar' ? ' د' : 'm'
  }`;
}

export function AdmissionsPanel({
  language,
  entries,
  onApprove,
  onReject,
  onAdmitAll,
  roomLocked,
  onToggleLock,
  onClose,
}: AdmissionsPanelProps) {
  const copy = MEET_COPY[language];
  const [now, setNow] = useState(() => Date.now());

  // A visible waiting timer, refreshed twice a minute, so the teacher can see
  // who has been outside the door the longest without opening each request.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  const recent = entries.filter((entry) => now - entry.requestedAt <= QUICK_ADMIT_WINDOW_MS);

  return (
    <Panel
      title={`${copy.admissions}${entries.length ? ` (${entries.length})` : ''}`}
      closeLabel={copy.leave}
      onClose={onClose}
    >
      {(onAdmitAll || onToggleLock || entries.length > 0) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {recent.length > 0 && (
            <button
              type="button"
              onClick={() => recent.forEach((entry) => onApprove(entry.uid))}
              className="sabeel-tap flex items-center gap-1.5 rounded-[10px] border border-[var(--meet-accent-line)] bg-[var(--meet-accent-wash)] px-3 py-2 text-[11px] font-bold text-[var(--meet-accent-text)] cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" />
              {copy.quickAdmit} ({recent.length})
            </button>
          )}
          {onAdmitAll && entries.length > 0 && (
            <button
              type="button"
              onClick={onAdmitAll}
              className="sabeel-tap flex items-center gap-1.5 rounded-[10px] bg-[#8FD3FF] px-3 py-2 text-[11px] font-bold text-[#121212] cursor-pointer"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {copy.approveAll} ({entries.length})
            </button>
          )}
          {onToggleLock && (
            <button
              type="button"
              onClick={onToggleLock}
              aria-pressed={roomLocked}
              className={`sabeel-tap flex items-center gap-1.5 rounded-[10px] border px-3 py-2 text-[11px] font-bold cursor-pointer ${
                roomLocked
                  ? 'border-red-400/40 bg-red-500/15 text-red-300'
                  : 'border-[var(--meet-line)] bg-[var(--meet-hover)] text-[var(--meet-text)]'
              }`}
            >
              {roomLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              {roomLocked ? copy.unlockRoom : copy.lockRoom}
            </button>
          )}
        </div>
      )}
      {entries.length === 0 ? (
        <p className="py-10 text-center text-xs text-[var(--meet-faint)]">{copy.noRequests}</p>
      ) : (
        <ul className="space-y-2">
          {entries.map((entry) => {
            const isRecent = now - entry.requestedAt <= QUICK_ADMIT_WINDOW_MS;
            return (
              <li
                key={entry.uid}
                className="sabeel-slide-up flex items-center gap-3 rounded-[14px] border border-[var(--meet-accent-line)] bg-[#8FD3FF]/[0.06] px-3 py-2.5"
              >
                <Clock className="h-4 w-4 shrink-0 text-[var(--meet-accent-text)]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">{entry.name}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--meet-faint)]">
                    <span>
                      {new Date(entry.requestedAt).toLocaleTimeString(
                        language === 'ar' ? 'ar-EG' : 'en-GB',
                        { hour: '2-digit', minute: '2-digit' }
                      )}
                    </span>
                    <span aria-hidden>·</span>
                    <span className={isRecent ? 'text-[var(--meet-accent-text)]' : undefined}>
                      {formatWaiting(now - entry.requestedAt, language)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onApprove(entry.uid)}
                  aria-label={`${copy.approve}: ${entry.name}`}
                  className="sabeel-tap grid h-8 w-8 place-items-center rounded-lg bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)] hover:bg-[var(--meet-accent-wash)] cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onReject(entry.uid)}
                  aria-label={`${copy.reject}: ${entry.name}`}
                  className="sabeel-tap grid h-8 w-8 place-items-center rounded-lg bg-red-500/15 text-red-300 hover:bg-red-500/30 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
