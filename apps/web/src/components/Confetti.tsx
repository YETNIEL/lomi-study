/**
 * Confetti — CSS/JS celebration with no network assets.
 *
 * Renders a fixed, pointer-transparent layer of small coloured pieces
 * that fall and spin (transform + opacity only, so it stays at 60 fps).
 * Pieces are generated deterministically from a seed so a re-render
 * does not reshuffle mid-flight. The layer is `aria-hidden` and is
 * rendered only when `show` is true; under `prefers-reduced-motion`
 * the CSS hides it entirely (see index.css).
 *
 * Usage: mount <Confetti show={justCompleted} /> next to the thing
 * being celebrated (a finished focus session, a won game) and unmount
 * it (or set show=false) after a few seconds.
 */
import { useMemo } from "react";

const COLORS = ["#f59e0b", "#10b981", "#3b82f6", "#ef4444", "#8b5cf6", "#ec4899", "#eab308"];

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function Confetti({
  show,
  pieces = 48,
  seed = 20261129,
}: {
  show: boolean;
  pieces?: number;
  seed?: number;
}) {
  const parts = useMemo(() => {
    const rand = seededRandom(seed);
    return Array.from({ length: pieces }, (_, i) => ({
      id: i,
      left: rand() * 100,
      delay: rand() * 0.9,
      duration: 2.2 + rand() * 1.6,
      size: 7 + Math.floor(rand() * 7),
      color: COLORS[Math.floor(rand() * COLORS.length)],
      round: rand() > 0.6,
      spin: rand() > 0.5 ? 720 : -720,
    }));
  }, [pieces, seed]);

  if (!show) {
    return null;
  }

  return (
    <div className="confetti-layer" aria-hidden="true">
      {parts.map((part) => (
        <span
          key={part.id}
          className="confetti-piece"
          style={{
            left: `${part.left}%`,
            width: part.size,
            height: part.size * (part.round ? 1 : 0.6),
            backgroundColor: part.color,
            borderRadius: part.round ? "50%" : 2,
            animationDuration: `${part.duration}s`,
            animationDelay: `${part.delay}s`,
            // Per-piece spin direction via a custom property the
            // keyframes read (transform only, no layout).
            ["--confetti-spin" as string]: `${part.spin}deg`,
          }}
        />
      ))}
    </div>
  );
}
