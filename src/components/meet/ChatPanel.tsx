import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import type { ChatMessage, LanguageCode } from '../../services/jitsi/types';
import { MEET_COPY } from './copy';
import { Panel } from './Panel';

interface ChatPanelProps {
  language: LanguageCode;
  messages: ChatMessage[];
  onSend: (text: string) => void | Promise<void>;
  onClose: () => void;
}

export function ChatPanel({ language, messages, onSend, onClose }: ChatPanelProps) {
  const copy = MEET_COPY[language];
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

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
      <div className="space-y-2">
        {messages.length === 0 && (
          <p className="py-10 text-center text-xs text-[var(--meet-faint)]">{copy.noMessages}</p>
        )}
        {messages.map((message) => (
          <div
            key={message.id}
            className={`sabeel-slide-up rounded-[14px] px-3 py-2.5 text-xs leading-relaxed ${
              message.isLocal
                ? 'ms-6 bg-[var(--meet-accent-wash)] text-[var(--meet-text)]'
                : 'me-6 bg-[var(--meet-hover)] text-[var(--meet-text)]'
            }`}
          >
            <p className="mb-1 text-[10px] font-bold text-[var(--meet-accent-text)]">
              {message.isLocal ? copy.you : message.sender}
            </p>
            <p className="break-words whitespace-pre-wrap">{message.text}</p>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </Panel>
  );
}
