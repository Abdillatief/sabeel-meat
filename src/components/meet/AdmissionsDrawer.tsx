import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Clock, Lock, Unlock, UserCheck, Users, X } from 'lucide-react';
import type { WaitingEntry } from '../../hooks/useRoomAccess';
import { MEET_COPY } from './copy';

interface AdmissionsDrawerProps {
  language: 'ar' | 'en';
  entries: WaitingEntry[];
  onApprove: (uid: string) => void;
  onReject: (uid: string) => void;
  onAdmitAll?: () => void;
  roomLocked?: boolean;
  onToggleLock?: () => void;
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

/**
 * The entry-request drawer that slides down under the participants list.
 * It stays collapsed until somebody knocks, so the teacher keeps one surface
 * for the whole room instead of two separate panels.
 *
 * The drawer is capped at min(32vh, 300px): on a small phone the participants
 * list keeps usable room, and long queues scroll inside the drawer instead of
 * pushing the list out or spilling over the toolbar.
 */
export function AdmissionsDrawer({
  language,
  entries,
  onApprove,
  onReject,
  onAdmitAll,
  roomLocked,
  onToggleLock,
}: AdmissionsDrawerProps) {
  const copy = MEET_COPY[language];
  const [open, setOpen] = useState(entries.length > 0);
  const [now, setNow] = useState(() => Date.now());
  const previousCount = useRef(entries.length);

  useEffect(() => {
    if (entries.length > previousCount.current) setOpen(true);
    previousCount.current = entries.length;
  }, [entries.length]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15 * 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  const recent = entries.filter((entry) => now - entry.requestedAt <= QUICK_ADMIT_WINDOW_MS);

  return (
    <div className="sabeel-admissions-drawer relative flex max-h-[min(32vh,300px)] flex-col overflow-hidden rounded-t-[18px] border border-b-0 border-[var(--meet-accent-line)] bg-[var(--meet-surface-2)] shadow-[0_-14px_34px_rgba(0,0,0,0.38)]">
      <div className="flex shrink-0 items-center gap-1 px-1.5 pt-1">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="sabeel-tap flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-start cursor-pointer"
        >
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]">
            <Users className="h-3.5 w-3.5" />
          </span>
          <span className="truncate text-[11px] font-bold">
            {copy.admissions}
            {entries.length > 0 && (
              <span className="ms-1.5 rounded-full bg-[#8FD3FF] px-1.5 py-0.5 text-[10px] font-bold text-[#121212]">
                {entries.length}
              </span>
            )}
          </span>
          {entries.length > 0 && !open && (
            <span className="sabeel-breathe h-1.5 w-1.5 shrink-0 rounded-full bg-[#8FD3FF]" aria-hidden />
          )}
          <ChevronDown
            className={`ms-auto h-4 w-4 shrink-0 text-[var(--meet-muted)] transition-transform duration-300 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>
        {onToggleLock && (
          <button
            type="button"
            onClick={onToggleLock}
            aria-pressed={roomLocked}
            aria-label={roomLocked ? copy.unlockRoom : copy.lockRoom}
            title={roomLocked ? copy.unlockRoom : copy.lockRoom}
            className={`sabeel-tap grid h-8 w-8 shrink-0 place-items-center rounded-lg cursor-pointer ${
              roomLocked
                ? 'bg-red-500/15 text-red-300'
                : 'text-[var(--meet-muted)] hover:bg-[var(--meet-hover)]'
            }`}
          >
            {roomLocked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          </button>
        )}
      </div>

      {open && (
        <div className="sabeel-drawer-in min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-2.5 pb-2.5 pt-1.5">
          {(recent.length > 0 || (onAdmitAll && entries.length > 0)) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {recent.length > 0 && (
                <button
                  type="button"
                  onClick={() => recent.forEach((entry) => onApprove(entry.uid))}
                  className="sabeel-tap flex items-center gap-1.5 rounded-[10px] border border-[var(--meet-accent-line)] bg-[var(--meet-accent-wash)] px-2.5 py-1.5 text-[10px] font-bold text-[var(--meet-accent-text)] cursor-pointer"
                >
                  <Users className="h-3 w-3" />
                  {copy.quickAdmit} ({recent.length})
                </button>
              )}
              {onAdmitAll && entries.length > 0 && (
                <button
                  type="button"
                  onClick={onAdmitAll}
                  className="sabeel-tap flex items-center gap-1.5 rounded-[10px] bg-[#8FD3FF] px-2.5 py-1.5 text-[10px] font-bold text-[#121212] cursor-pointer"
                >
                  <UserCheck className="h-3 w-3" />
                  {copy.approveAll} ({entries.length})
                </button>
              )}
            </div>
          )}

          {entries.length === 0 ? (
            <p className="py-3 text-center text-[10px] text-[var(--meet-faint)]">{copy.noRequests}</p>
          ) : (
            <ul className="space-y-1.5">
              {entries.map((entry) => {
                const isRecent = now - entry.requestedAt <= QUICK_ADMIT_WINDOW_MS;
                return (
                  <li
                    key={entry.uid}
                    className="sabeel-slide-up flex items-center gap-2 rounded-[12px] border border-[var(--meet-accent-line)] bg-[#8FD3FF]/[0.06] px-2.5 py-2"
                  >
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--meet-accent-text)]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-semibold">{entry.name}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[9px] text-[var(--meet-faint)]">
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
                      title={copy.approve}
                      className="sabeel-tap grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)] cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onReject(entry.uid)}
                      aria-label={`${copy.reject}: ${entry.name}`}
                      title={copy.reject}
                      className="sabeel-tap grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-red-500/15 text-red-300 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {open && entries.length > 2 && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-[var(--meet-surface-2)] to-transparent"
        />
      )}
    </div>
  );
}
