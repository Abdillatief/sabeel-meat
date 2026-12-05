import { Check, Copy, LogOut, Moon, Sun, Users } from 'lucide-react';
import type { LanguageCode } from '../../services/jitsi/types';
import { MEET_COPY } from './copy';
import { MeetBrand } from './MeetBrand';

interface MeetHeaderProps {
  language: LanguageCode;
  roomTitle: string;
  participantCount: number;
  copied: boolean;
  recording?: boolean;
  darkMode: boolean;
  onToggleTheme: () => void;
  onCopy: () => void;
  onLeave: () => void;
}

const iconButton =
  'sabeel-tap grid h-9 w-9 place-items-center rounded-[10px] border border-[var(--meet-line)] bg-[var(--meet-surface)] text-[var(--meet-muted)] hover:bg-[var(--meet-surface-2)] hover:text-[var(--meet-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] cursor-pointer';

export function MeetHeader({
  language,
  roomTitle,
  participantCount,
  copied,
  recording = false,
  darkMode,
  onToggleTheme,
  onCopy,
  onLeave,
}: MeetHeaderProps) {
  const copy = MEET_COPY[language];

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--meet-line)] bg-[var(--meet-surface)] px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-3">
        <MeetBrand compact />
        <span className="hidden h-6 w-px bg-[var(--meet-line)] sm:block" aria-hidden="true" />
        <div className="min-w-0">
          <h1 className="truncate text-[13px] font-semibold text-[var(--meet-text)]">{roomTitle}</h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--meet-muted)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--meet-accent-text)]" aria-hidden="true" />
            {copy.live}
            <span className="text-[var(--meet-faint)]" aria-hidden="true">·</span>
            <Users className="h-3 w-3" aria-hidden="true" />
            <span key={participantCount} aria-live="polite" className="tabular-nums">
              {participantCount}
            </span>
            {copy.participants}
          </p>
        </div>
        {recording && (
          <p
            className="flex items-center gap-1.5 rounded-md border border-[var(--meet-line)] bg-[var(--meet-surface-2)] px-2 py-0.5 text-[10px] font-medium text-[var(--meet-text)]"
            role="status"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
            {copy.recordingNotice}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={darkMode ? copy.themeLight : copy.themeDark}
          title={darkMode ? copy.themeLight : copy.themeDark}
          className={iconButton}
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onCopy}
          className="sabeel-tap flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--meet-line)] bg-[var(--meet-surface)] px-2.5 text-[11px] font-medium text-[var(--meet-muted)] hover:bg-[var(--meet-surface-2)] hover:text-[var(--meet-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-line)] cursor-pointer"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-[var(--meet-accent-text)]" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{copied ? copy.copied : copy.copyLink}</span>
          <span className="sr-only" role="status">
            {copied ? copy.copied : ''}
          </span>
        </button>
        <button
          type="button"
          onClick={onLeave}
          className="sabeel-tap flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--meet-line)] bg-[var(--meet-surface)] px-2.5 text-[11px] font-medium text-[var(--meet-muted)] hover:border-red-300/60 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" />
          <span className="hidden sm:inline">{copy.leave}</span>
        </button>
      </div>
    </header>
  );
}
