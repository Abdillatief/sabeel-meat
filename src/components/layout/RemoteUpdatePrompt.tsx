import { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { APK_DOWNLOAD_URL } from '../../services/appLinks';
import { openExternalUrl } from '../../services/externalLink';
import {
  getLatestRemoteUpdate,
  markUpdateHandled,
  subscribeRemoteUpdate,
  syncRemoteUpdateWithInstalledApp,
  type RemoteUpdateDetail,
} from '../../services/pushUpdates';

/** Shown once per app open while a newer Sabeel APK is waiting to be installed. */
export function RemoteUpdatePrompt() {
  const { language } = useApp();
  const ar = language === 'ar';
  const [detail, setDetail] = useState<RemoteUpdateDetail | null>(getLatestRemoteUpdate);
  const [hidden, setHidden] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    // Wait for the installed-version sync before rendering a stored notice —
    // otherwise a just-installed build flashes the banner once on every launch.
    void syncRemoteUpdateWithInstalledApp().finally(() => {
      if (active) setChecked(true);
    });
    const unsubscribe = subscribeRemoteUpdate((next) => {
      setDetail(next);
      setHidden(false);
      setChecked(true);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!checked || !detail || hidden) return null;

  const dismiss = () => {
    markUpdateHandled();
    setHidden(true);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="sabeel-badge-pop fixed inset-x-3 top-3 z-[81] mx-auto flex max-w-sm flex-wrap items-center gap-3 rounded-[16px] border border-[#8FD3FF]/35 bg-[#121212] px-3.5 py-3 text-white shadow-2xl sm:inset-x-auto sm:end-5 sm:top-5"
    >
      <span className="sabeel-glow grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#8FD3FF]/15 text-[#8FD3FF]">
        <BellRing className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold">{ar ? 'نزل تحديث للتطبيق' : 'New update downloaded'}</p>
        <p className="mt-0.5 text-[10px] text-white/55">
          {ar
            ? 'اضغط تحميل لفتح صفحة التحميل، أو تجاهل لإخفاؤه حتى الفتح التالي.'
            : 'Tap download to open the download page, or ignore to hide it until next time.'}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          dismiss();
          void openExternalUrl(APK_DOWNLOAD_URL);
        }}
        className="sabeel-tap shrink-0 rounded-[10px] bg-[#8FD3FF] px-3 py-1.5 text-[11px] font-bold text-[#121212] hover:bg-[#a9e0ff] cursor-pointer"
      >
        {ar ? 'تحميل' : 'Download'}
      </button>
      <button
        type="button"
        onClick={dismiss}
        className="sabeel-tap shrink-0 rounded-[10px] border border-white/15 px-3 py-1.5 text-[11px] font-bold text-white/70 hover:bg-white/10 cursor-pointer"
      >
        {ar ? 'تجاهل' : 'Ignore'}
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label={ar ? 'إخفاء' : 'Dismiss'}
        className="sabeel-tap shrink-0 rounded-lg p-1 text-white/45 hover:bg-white/10 hover:text-white cursor-pointer"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
