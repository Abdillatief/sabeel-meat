import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface PanelProps {
  title: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Override the footer chrome when it hosts a custom drawer. */
  footerClassName?: string;
}

/** Shared side-panel shell for chat and participants. */
export function Panel({ title, onClose, closeLabel, children, footer, footerClassName }: PanelProps) {
  return (
    <aside
      className="flex h-full w-full flex-col border-s border-[var(--meet-line)] bg-[var(--meet-surface)] text-[var(--meet-text)]"
      aria-label={title}
    >
      <header className="flex items-center justify-between gap-3 border-b border-[var(--meet-line)] px-4 py-3.5">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="rounded-lg p-1.5 text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] hover:text-[var(--meet-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto px-3 py-3">{children}</div>
      {footer && (
        <div className={footerClassName ?? 'sabeel-safe-bottom border-t border-[var(--meet-line)] px-3 pt-3'}>
          {footer}
        </div>
      )}
    </aside>
  );
}
