import type { Reaction } from '../../hooks/useReactions';

/** Floating emoji layer: purely visual, zero third-party UI or libraries. */
export function ReactionLayer({ reactions }: { reactions: Reaction[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" aria-hidden="true">
      {reactions.map((reaction, index) => {
        // Deterministic lane per document id so every peer sees the same path.
        const seed = reaction.id.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0);
        const lane = (seed % 70) + 15;
        const drift = ((seed >> 3) % 40) - 20;
        return (
          <span
            key={reaction.id}
            className="sabeel-reaction absolute bottom-6 text-3xl sm:text-4xl"
            style={
              {
                left: `${lane}%`,
                animationDelay: `${Math.min(index * 60, 400)}ms`,
                '--reaction-drift': `${drift}px`,
              } as React.CSSProperties
            }
          >
            {reaction.emoji}
          </span>
        );
      })}
    </div>
  );
}
