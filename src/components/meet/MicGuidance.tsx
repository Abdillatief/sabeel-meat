import { Loader2, Mic, MicOff } from 'lucide-react';
import type { LanguageCode } from '../../services/jitsi/types';
import { MEET_COPY } from './copy';

interface MicGuidanceProps {
  language: LanguageCode;
  visible: boolean;
  micOn: boolean;
  micBusy: boolean;
  micError: string | null;
  mutedByTeacher: boolean;
  onUnmute: () => void;
}

/**
 * Event-only microphone instructions: permission failures, an in-flight unmute,
 * or the moderator muting everyone. A plain muted mic has no always-on card —
 * the teacher-speaking reminder is a short pill near the toolbar instead.
 */
export function MicGuidance({
  language,
  visible,
  micOn,
  micBusy,
  micError,
  mutedByTeacher,
  onUnmute,
}: MicGuidanceProps) {
  const copy = MEET_COPY[language];
  if (!visible || micOn) return null;
  // Never leave a passive "your mic is off" card on the stage. Only a real
  // event (permission error, pending unmute, mute-all) deserves this surface.
  if (!micError && !micBusy && !mutedByTeacher) return null;

  const title = mutedByTeacher ? copy.micMutedByTeacher : copy.micMutedNotice;

  return (
    <div
      role="status"
      aria-live="polite"
      className="sabeel-pop-in pointer-events-auto absolute inset-x-4 top-4 z-30 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-[18px] border border-[#8FD3FF]/30 bg-[#121212]/90 px-4 py-3 text-center shadow-xl backdrop-blur"
    >
      {micError ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="text-[11px] font-semibold text-red-200">{micError}</span>
          <button
            type="button"
            onClick={onUnmute}
            className="sabeel-tap rounded-lg bg-[#8FD3FF] px-3 py-1.5 text-[11px] font-bold text-[#121212] hover:bg-[#a9e0ff] cursor-pointer"
          >
            {copy.retry}
          </button>
        </div>
      ) : micBusy ? (
        <div className="flex items-center justify-center gap-2 text-[11px] font-semibold text-[#8FD3FF]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {copy.micOpening}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-amber-100">
            <MicOff className="h-4 w-4 text-amber-300" aria-hidden="true" />
            <span>{title}</span>
          </div>
          <p className="text-[10px] leading-relaxed text-white/60">{copy.micGuideHint}</p>
          <button
            type="button"
            onClick={onUnmute}
            className="sabeel-tap flex min-h-[38px] items-center justify-center gap-2 rounded-full bg-[#8FD3FF] px-4 text-[11px] font-extrabold text-[#121212] shadow-lg hover:bg-[#a9e0ff] cursor-pointer"
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
            {copy.micUnmuteNow}
          </button>
        </div>
      )}
    </div>
  );
}
