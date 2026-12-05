interface SpeakerBarsProps {
  level: number;
  label: string;
  compact?: boolean;
}

/** Live audio-level bars shown over the tile of whoever is speaking. */
export function SpeakerBars({ level, label, compact = false }: SpeakerBarsProps) {
  const active = level > 0.035;
  const boost = Math.max(0.3, Math.min(1, level * 5));
  if (!active) return null;

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="pointer-events-none absolute inset-x-0 top-1.5 z-20 mx-auto flex w-fit items-center gap-1 rounded-full bg-[var(--meet-float)] px-2 py-1 ring-1 ring-[var(--meet-accent-line)] shadow-lg"
    >
      <span className="flex h-3.5 items-end gap-[2px]">
        {[0, 1, 2, 3].map((index) => (
          <span
            key={index}
            className="sabeel-speaker-bar w-[2px] rounded-full bg-[#8FD3FF]"
            style={{
              height: `${5 + boost * (4 + (index % 2) * 5)}px`,
              animationDelay: `${index * 90}ms`,
            }}
          />
        ))}
      </span>
      {!compact && (
        <span className="text-[9px] font-bold text-[var(--meet-accent-text)]">{label}</span>
      )}
    </span>
  );
}
