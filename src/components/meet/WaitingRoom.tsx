import { useEffect, useState } from 'react';
import { Loader2, LogOut, RefreshCw } from 'lucide-react';
import { MEET_COPY } from './copy';
import { MeetBrand } from './MeetBrand';

interface WaitingRoomProps {
  language: 'ar' | 'en';
  name: string;
  roomTitle: string;
  rejected: boolean;
  error?: string | null;
  /** Overrides the default title/hint, e.g. an auth failure instead of a rejection. */
  title?: string;
  hint?: string;
  /** When the student asked to join, so a long wait is visible. */
  requestedAt?: number;
  onCancel: () => void;
  onRetry: () => void;
}

/** Full-screen Sabeel waiting gate shown before media is ever connected. */
export function WaitingRoom({
  language,
  name,
  roomTitle,
  rejected,
  error,
  title,
  hint,
  requestedAt,
  onCancel,
  onRetry,
}: WaitingRoomProps) {
  const copy = MEET_COPY[language];
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  const waitedMinutes =
    !rejected && requestedAt && requestedAt > 0
      ? Math.max(0, Math.floor((now - requestedAt) / 60000))
      : 0;
  return (
    <div className="flex h-dvh flex-col bg-[var(--meet-canvas)] text-[var(--meet-text)]">
      <header className="flex items-center justify-between border-b border-[var(--meet-line)] px-5 py-4">
        <MeetBrand />
        <button
          type="button"
          onClick={onCancel}
          className="sabeel-tap flex items-center gap-2 rounded-[12px] border border-[var(--meet-line)] bg-[var(--meet-hover)] px-3 py-2 text-xs font-semibold text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          {copy.leave}
        </button>
      </header>
      <main className="grid flex-1 place-items-center px-6">
        <div className="sabeel-pop-in sabeel-shimmer w-full max-w-md rounded-[24px] border border-[var(--meet-line)] bg-[var(--meet-hover)] px-5 py-7 text-center sm:px-7 sm:py-9">
          <div
            className={`mx-auto grid h-16 w-16 place-items-center rounded-full border text-2xl font-bold ${
              rejected
                ? 'border-red-400/30 bg-red-500/15 text-red-300'
                : 'border-[var(--meet-accent-line)] bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]'
            }`}
          >
            {name.trim().slice(0, 1).toUpperCase() || 'S'}
          </div>
          <p dir="ltr" className="mt-6 text-[10px] tracking-wide text-[var(--meet-faint)]">
            {roomTitle}
          </p>
          <h1 className="mt-2 font-display text-xl font-bold">
            {title || (rejected ? copy.entryRejected : copy.waitingTitle)}
          </h1>
          <p className="mx-auto mt-2 max-w-xs text-xs leading-relaxed text-[var(--meet-muted)]">
            {hint || (rejected ? copy.entryRejectedHint : copy.waitingHint)}
          </p>
          {waitedMinutes > 0 && (
            <p className="mt-1.5 text-[11px] tabular-nums text-[var(--meet-faint)]">
              {copy.waitingSince} {waitedMinutes} {copy.minutesShort}
            </p>
          )}
          {error && <p className="mt-3 text-[11px] text-red-300">{error}</p>}
          {rejected ? (
            <button
              type="button"
              onClick={onRetry}
              className="sabeel-tap mx-auto mt-6 flex items-center gap-2 rounded-[12px] bg-[#8FD3FF] px-4 py-2.5 text-xs font-bold text-[#121212] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {copy.requestAgain}
            </button>
          ) : (
            <div className="mt-6 flex items-center justify-center gap-2 text-[11px] text-[var(--meet-accent-text)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              {copy.waitingForApproval}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
