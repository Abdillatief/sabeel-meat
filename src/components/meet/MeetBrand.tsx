interface MeetBrandProps {
  compact?: boolean;
  forceDarkText?: boolean;
}

/** Sabeel-only brand mark. Never renders any third-party logo. */
export function MeetBrand({ compact = false, forceDarkText = false }: MeetBrandProps) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <span className="relative grid place-items-center w-9 h-9 rounded-[11px] bg-[#8FD3FF] shadow-[0_0_24px_rgba(143,211,255,0.35)]">
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path
            d="M18.5 6.5A7.5 7.5 0 1 0 19 12"
            fill="none"
            stroke="#121212"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path d="M17 4.5v4.2h-4.2" fill="none" stroke="#121212" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {!compact && (
        <span
          className={`font-display text-base font-extrabold tracking-tight whitespace-nowrap ${
            forceDarkText ? 'text-[#121212]' : 'text-[var(--meet-text)]'
          }`}
        >
          Sabeel <span className="text-[var(--meet-accent-text)]">Meet</span>
        </span>
      )}
    </div>
  );
}
