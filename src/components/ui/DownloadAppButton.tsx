import { Download } from 'lucide-react';
import { APK_DOWNLOAD_URL } from '../../services/appLinks';
import { isRunningInApp } from '../../services/appEnvironment';

interface DownloadAppButtonProps {
  language: 'ar' | 'en';
  /** `meet` matches the meeting toolbar; `surface` matches the dashboard. */
  tone?: 'meet' | 'surface';
  /** 36px instead of 40px, for tight headers such as the join gate. */
  compact?: boolean;
  className?: string;
}

/**
 * Small "get the Android app" shortcut for people who opened Sabeel in a
 * browser tab. Inside the installed APK or a home-screen PWA the app is already
 * there, so the button hides itself instead of offering it again.
 */
export function DownloadAppButton({
  language,
  tone = 'surface',
  compact = false,
  className = '',
}: DownloadAppButtonProps) {
  if (isRunningInApp()) return null;

  const label = language === 'ar' ? 'تحميل تطبيق أندرويد' : 'Download the Android app';
  const size = compact ? 'h-9 w-9' : tone === 'meet' ? 'h-10 w-10' : 'h-9 w-9';
  const styles =
    tone === 'meet'
      ? 'rounded-[10px] border border-[var(--meet-line)] bg-[var(--meet-surface)] text-[var(--meet-muted)] hover:border-[var(--meet-line-strong)] hover:text-[var(--meet-text)] focus-visible:ring-[var(--meet-accent-line)]'
      : 'rounded-[10px] border border-[#E3EAF2] bg-white text-slate-600 hover:bg-[#F7FAFC] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08] focus-visible:ring-[#69B6FF]';

  return (
    <a
      href={APK_DOWNLOAD_URL}
      download="sabeel-meet.apk"
      rel="noopener"
      title={label}
      aria-label={label}
      className={`sabeel-tap grid shrink-0 place-items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 ${size} ${styles} ${className}`}
    >
      <Download className="h-[18px] w-[18px]" aria-hidden="true" />
    </a>
  );
}
