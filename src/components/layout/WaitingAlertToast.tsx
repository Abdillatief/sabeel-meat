import { BellRing, BellOff, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { useWaitingAlerts } from '../../hooks/useWaitingAlerts';

const COPY = {
  ar: {
    newRequest: 'طلب انضمام جديد',
    pending: 'طلبات بانتظار الموافقة',
    view: 'الموافقة',
    enable: 'تفعيل إشعارات الجهاز',
    soundOn: 'إيقاف صوت التنبيه',
    soundOff: 'تشغيل صوت التنبيه',
    close: 'إخفاء',
  },
  en: {
    newRequest: 'New join request',
    pending: 'requests waiting for approval',
    view: 'Review',
    enable: 'Enable desktop notifications',
    soundOn: 'Mute alert sound',
    soundOff: 'Enable alert sound',
    close: 'Dismiss',
  },
};

/** Global, sound-enabled join-request alert for the room owner. */
export function WaitingAlertToast() {
  const { language } = useApp();
  const navigate = useNavigate();
  const {
    alerts,
    unseen,
    lastAlert,
    soundEnabled,
    setSoundEnabled,
    notificationPermission,
    visible,
    enableDesktopNotifications,
    approve,
    dismiss,
  } = useWaitingAlerts();
  const text = COPY[language] || COPY.ar;

  if (!visible || !lastAlert) return null;

  return (
    <div
      role="status"
      className="sabeel-slide-up sabeel-safe-top fixed inset-x-3 z-[90] mx-auto max-w-md rounded-[16px] border border-[#8FD3FF]/40 bg-[#121212]/95 p-3 text-white shadow-2xl backdrop-blur"
    >
      <div className="flex items-start gap-3">
        <span className="sabeel-ring grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#8FD3FF]/20 text-[#8FD3FF]">
          <BellRing className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold text-[#8FD3FF]">
            {unseen > 0 ? `${text.newRequest} · ${unseen}` : text.newRequest}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-white/75">
            {lastAlert.name} — {lastAlert.roomTitle}
          </p>
          {alerts.length > 1 && (
            <p className="mt-0.5 text-[10px] text-white/40">
              {alerts.length} {text.pending}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                void approve(lastAlert).catch(() => undefined);
                navigate(`/meet/${lastAlert.roomSlug}`);
              }}
              className="sabeel-tap rounded-lg bg-[#8FD3FF] px-2.5 py-1 text-[10px] font-bold text-[#121212] hover:bg-[#a9e0ff] cursor-pointer"
            >
              {text.view}
            </button>
            {notificationPermission === 'default' && (
              <button
                type="button"
                onClick={() => void enableDesktopNotifications()}
                className="sabeel-tap rounded-lg border border-white/15 px-2.5 py-1 text-[10px] font-semibold text-white/80 hover:bg-white/10 cursor-pointer"
              >
                {text.enable}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="sabeel-tap grid h-7 w-7 place-items-center rounded-lg border border-white/15 text-white/70 hover:bg-white/10 cursor-pointer"
              aria-label={soundEnabled ? text.soundOn : text.soundOff}
              title={soundEnabled ? text.soundOn : text.soundOff}
            >
              {soundEnabled ? <BellRing className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={text.close}
          className="sabeel-tap rounded-lg p-1 text-white/40 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
