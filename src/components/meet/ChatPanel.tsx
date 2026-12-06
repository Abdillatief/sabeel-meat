import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Send, Trash2 } from 'lucide-react';
import type { ChatMessage, LanguageCode } from '../../services/jitsi/types';
import { MEET_COPY } from './copy';
import { Panel } from './Panel';

interface ChatPanelProps {
  language: LanguageCode;
  messages: ChatMessage[];
  onSend: (text: string) => void | Promise<void>;
  onClose: () => void;
  /** Moderation is offered only to the room owner/admin. */
  canModerate?: boolean;
  onDeleteMessage?: (id: string) => void | Promise<void>;
  onClearChat?: () => void | Promise<void>;
  historyVisibleForStudents?: boolean;
  onToggleHistoryVisibility?: (visible: boolean) => void | Promise<void>;
}

export function ChatPanel({
  language,
  messages,
  onSend,
  onClose,
  canModerate = false,
  onDeleteMessage,
  onClearChat,
  historyVisibleForStudents = true,
  onToggleHistoryVisibility,
}: ChatPanelProps) {
  const copy = MEET_COPY[language];
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const deleteMessage = (id: string) => {
    if (!onDeleteMessage) return;
    Promise.resolve(onDeleteMessage(id)).catch(() => setSendError(copy.actionFailed));
  };

  const clearChat = () => {
    if (!onClearChat) return;
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 4000);
      return;
    }
    setConfirmClear(false);
    setClearing(true);
    Promise.resolve(onClearChat())
      .catch(() => setSendError(copy.actionFailed))
      .finally(() => setClearing(false));
  };

  const toggleHistory = () => {
    if (!onToggleHistoryVisibility) return;
    setHistoryBusy(true);
    Promise.resolve(onToggleHistoryVisibility(!historyVisibleForStudents))
      .catch(() => setSendError(copy.actionFailed))
      .finally(() => setHistoryBusy(false));
  };

  const showModeration = canModerate && Boolean(onClearChat || onToggleHistoryVisibility);

  return (
    <Panel
      title={copy.chatTitle}
      closeLabel={copy.leave}
      onClose={onClose}
      footer={
        <div className="space-y-2">
          {sendError && (
            <p role="alert" className="rounded-[10px] bg-red-500/10 px-3 py-2 text-[11px] font-semibold text-red-300">
              {sendError}
            </p>
          )}
          <form
            className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const value = draft.trim();
            if (!value || sending) return;
            setSending(true);
            setSendError('');
            const finish = () => {
              setSending(false);
              setDraft('');
            };
            const fail = () => {
              setSending(false);
              setSendError(copy.chatSendFailed);
            };
            try {
              const result = onSend(value);
              if (result && typeof result.then === 'function') {
                result.then(finish).catch(fail);
              } else {
                finish();
              }
            } catch {
              fail();
            }
          }}
        >
          <input
            aria-label={copy.chatPlaceholder}
            value={draft}
            maxLength={1000}
            onChange={(event) => {
              setDraft(event.target.value);
              if (sendError) setSendError('');
            }}
            placeholder={copy.chatPlaceholder}
            className="min-w-0 flex-1 rounded-[12px] border border-[var(--meet-line)] bg-[var(--meet-hover)] px-3 py-2.5 text-xs text-[var(--meet-text)] outline-none placeholder:text-[var(--meet-faint)] focus:border-[var(--meet-accent-text)]"
          />
          <button
            type="submit"
            disabled={!draft.trim() || sending}
            aria-label={copy.send}
            className="rounded-[12px] bg-[#8FD3FF] p-2.5 text-[#121212] disabled:opacity-40 hover:bg-[#a9e0ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 cursor-pointer"
          >
            <Send className="w-4 h-4 rtl:-scale-x-100" />
          </button>
          </form>
        </div>
      }
    >
      {showModeration && (
        <div className="mb-3 space-y-2 rounded-[12px] border border-[var(--meet-line)] bg-[var(--meet-hover)] p-2.5">
          {onToggleHistoryVisibility && (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold">{copy.chatHistoryForStudents}</p>
                <p className="mt-0.5 text-[9px] leading-relaxed text-[var(--meet-faint)]">
                  {copy.chatHistoryHint}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={historyVisibleForStudents}
                aria-label={copy.chatHistoryForStudents}
                disabled={historyBusy}
                onClick={toggleHistory}
                className={`sabeel-tap flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold disabled:opacity-50 cursor-pointer ${
                  historyVisibleForStudents
                    ? 'border-[var(--meet-accent-line)] bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]'
                    : 'border-[var(--meet-line)] bg-[var(--meet-surface)] text-[var(--meet-muted)]'
                }`}
              >
                {historyVisibleForStudents ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )}
                {historyVisibleForStudents ? copy.chatHistoryOn : copy.chatHistoryOff}
              </button>
            </div>
          )}
          {onClearChat && (
            <button
              type="button"
              onClick={clearChat}
              disabled={clearing || messages.length === 0}
              className={`sabeel-tap flex w-full items-center justify-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-[10px] font-bold disabled:opacity-40 cursor-pointer ${
                confirmClear
                  ? 'border-red-400/60 bg-red-500/20 text-red-200'
                  : 'border-[var(--meet-line)] bg-[var(--meet-surface)] text-[var(--meet-muted)] hover:text-[var(--meet-text)]'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {confirmClear ? copy.clearChatConfirm : copy.clearChat}
            </button>
          )}
        </div>
      )}

      <div className="space-y-2">
        {messages.length === 0 && (
          <p className="py-10 text-center text-xs text-[var(--meet-faint)]">{copy.noMessages}</p>
        )}
        {messages.map((message) => (
          <div
            key={message.id}
            className={`sabeel-slide-up group relative rounded-[14px] px-3 py-2.5 text-xs leading-relaxed ${
              message.isLocal
                ? 'ms-6 bg-[var(--meet-accent-wash)] text-[var(--meet-text)]'
                : 'me-6 bg-[var(--meet-hover)] text-[var(--meet-text)]'
            }`}
          >
            <p className="mb-1 pe-6 text-[10px] font-bold text-[var(--meet-accent-text)]">
              {message.isLocal ? copy.you : message.sender}
            </p>
            <p className="break-words whitespace-pre-wrap">{message.text}</p>
            {canModerate && onDeleteMessage && (
              <button
                type="button"
                onClick={() => deleteMessage(message.id)}
                aria-label={`${copy.deleteMessage}: ${message.text.slice(0, 30)}`}
                title={copy.deleteMessage}
                className="sabeel-tap absolute end-1.5 top-1.5 rounded-md p-1 text-[var(--meet-faint)] opacity-60 transition-opacity hover:bg-red-500/15 hover:text-red-300 focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </Panel>
  );
}
