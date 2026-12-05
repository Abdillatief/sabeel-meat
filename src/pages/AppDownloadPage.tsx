import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  MonitorSmartphone,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isRunningInApp } from '../services/appEnvironment';
import { APK_DOWNLOAD_URL } from '../services/appLinks';
import { openExternalUrl } from '../services/externalLink';
import {
  getInstalledAppVersion,
  type InstalledAppVersion,
} from '../services/appVersion';
import {
  clearRemoteUpdate,
  getLatestRemoteUpdate,
  subscribeRemoteUpdate,
  syncRemoteUpdateWithInstalledApp,
  type RemoteUpdateDetail,
} from '../services/pushUpdates';

/** Download page: only the APK button, update state, and installation steps. */
export function AppDownloadPage() {
  const { language } = useApp();
  const ar = language === 'ar';
  const inApp = isRunningInApp();
  const [remoteUpdate, setRemoteUpdate] = useState<RemoteUpdateDetail | null>(getLatestRemoteUpdate);
  const [installed, setInstalled] = useState<InstalledAppVersion | null>(null);
  const [versionChecked, setVersionChecked] = useState(false);

  useEffect(() => subscribeRemoteUpdate(setRemoteUpdate), []);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        // A deployed update that was already installed must not keep asking.
        await syncRemoteUpdateWithInstalledApp();
        const version = await getInstalledAppVersion();
        if (active) setInstalled(version);
      } finally {
        if (active) setVersionChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const announcedCode = remoteUpdate?.versionCode;
  // FCM only announces a real APK change. Once the installed code reaches the
  // announced code the update is done; an older install still needs the prompt.
  const hasUpdate = Boolean(
    versionChecked &&
      remoteUpdate &&
      (announcedCode == null || !installed || announcedCode > installed.code)
  );
  const versionSuffix = remoteUpdate?.versionName ? ` ${remoteUpdate.versionName}` : '';
  const installedSuffix = installed?.name ? ` (${installed.name})` : '';
  const updateText = ar
    ? `يوجد تحديث جديد للتطبيق${versionSuffix}`
    : `A new version is available${versionSuffix}`;
  const latestText = ar
    ? `أنت على أحدث إصدار${installedSuffix}`
    : `You are on the latest version${installedSuffix}`;

  const steps = inApp
    ? hasUpdate
      ? ar
        ? [
            'وصل تحديث جديد لتطبيق سبيل.',
            'اضغط «تحميل الإصدار الجديد»، وافتح الملف لتثبيت النسخة الجديدة.',
            'بعد التثبيت اضغط «تم التثبيت»، ثم ادخل غرفتك الثابتة كما هو معتاد.',
          ]
        : [
            'A new Sabeel update is available.',
            'Tap “Download new version” and open the file to install it.',
            'After installing, tap “Installed”, then enter your fixed room as usual.',
          ]
      : ar
      ? [
          'أنت على أحدث إصدار من تطبيق سبيل.',
          'لا يوجد شيء لتنزيله الآن.',
          'ادخل غرفتك الثابتة من الصفحة الرئيسية كما هو معتاد.',
        ]
      : [
          'You are on the latest Sabeel version.',
          'There is nothing to download right now.',
          'Open your fixed room from the dashboard as usual.',
        ]
    : ar
    ? [
        'على أندرويد: اضغط «تحميل APK أندرويد»، افتح الملف وسمح بالتثبيت من مصادر غير معروفة لهذا الملف فقط.',
        'بعد التثبيت، افتح التطبيق وادخل غرفتك الثابتة من الصفحة الرئيسية.',
        'أي تحديث جديد يظهر لك داخل التطبيق؛ اضغط تحميل الإصدار الجديد.',
      ]
    : [
        'On Android: tap “Download Android APK”, open the file and allow install from this source.',
        'After installing, open the app and enter your fixed room from the dashboard.',
        'New updates appear inside the app; tap “Download new version” to install them.',
      ];

  return (
    <div className="sabeel-fade-in mx-auto max-w-3xl space-y-5">
      <section className="overflow-hidden rounded-[22px] border border-[#8FD3FF]/25 bg-gradient-to-br from-[#8FD3FF]/15 via-white/5 to-transparent p-6 text-center shadow-sm dark:from-[#8FD3FF]/10 dark:via-white/[0.03] sm:p-9">
        <img
          src="/sabeel-icon.svg"
          alt="Sabeel"
          className="sabeel-float-soft mx-auto h-24 w-24 drop-shadow-lg"
        />
        <h1 className="mt-4 font-display text-2xl font-extrabold text-[#0B0F15] dark:text-white">
          {ar ? 'تطبيق سبيل للموبايل' : 'Sabeel mobile app'}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {ar
            ? 'نفس أيقونة الموقع ونفس التجربة — ثبّت سبيل على جوالك وادخل فصلك بضغطة واحدة.'
            : 'The same icon and the same experience — install Sabeel on your phone and join your class in one tap.'}
        </p>

        {inApp && (
          <div
            className={`mx-auto mt-4 flex max-w-md items-center justify-center gap-2 rounded-[14px] border px-4 py-2.5 text-xs font-bold ${
              hasUpdate
                ? 'border-[#8FD3FF]/35 bg-[#8FD3FF]/10 text-[#8FD3FF]'
                : 'border-emerald-300/25 bg-emerald-300/10 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {hasUpdate ? (
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{hasUpdate ? updateText : latestText}</span>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {!inApp ? (
            <a
              href="/sabeel-meet.apk"
              download="sabeel-meet.apk"
              className="sabeel-tap inline-flex items-center gap-2 rounded-[12px] bg-[#8FD3FF] px-5 py-2.5 text-sm font-bold text-[#121212] hover:bg-[#a9e0ff] cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {ar ? 'تحميل APK أندرويد' : 'Download Android APK'}
            </a>
          ) : hasUpdate ? (
            <>
              <button
                type="button"
                onClick={() => void openExternalUrl(APK_DOWNLOAD_URL)}
                className="sabeel-tap inline-flex items-center gap-2 rounded-[12px] bg-[#8FD3FF] px-5 py-2.5 text-sm font-bold text-[#121212] hover:bg-[#a9e0ff] cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {ar ? 'تحميل الإصدار الجديد' : 'Download new version'}
              </button>
              <button
                type="button"
                onClick={clearRemoteUpdate}
                className="sabeel-tap inline-flex items-center gap-2 rounded-[12px] border border-[#8FD3FF]/35 bg-[#8FD3FF]/10 px-5 py-2.5 text-sm font-bold text-[#8FD3FF] hover:bg-[#8FD3FF]/20 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {ar ? 'تم التثبيت' : 'Installed'}
              </button>
            </>
          ) : null}
        </div>
      </section>

      <section className="rounded-[20px] border border-[#E3EAF2] bg-white p-5 dark:border-white/[0.08] dark:bg-[#121822]">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#0B0F15] dark:text-white">
          <MonitorSmartphone className="h-4 w-4 text-[#1D74CE] dark:text-[#69B6FF]" aria-hidden="true" />
          {ar ? 'خطوات التثبيت' : 'How to install'}
        </h2>
        <ol className="mt-4 space-y-3">
          {steps.map((step, index) => (
            <li key={step} className="sabeel-slide-up flex gap-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#8FD3FF]/20 text-[10px] font-bold text-[#1D74CE] dark:text-[#8FD3FF]">
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
