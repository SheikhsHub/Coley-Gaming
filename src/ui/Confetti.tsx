import { useEffect, useMemo, useState } from 'react';
import { Portal } from './Portal';

/**
 * Celebratory confetti & star burst in All Here house colours:
 * Butter Yellow, Brand Pink, Charcoal, Warm Cream, and Crimson.
 * Automatically respects prefers-reduced-motion and cleans itself up.
 */
const HOUSE_COLOURS = ['#F9D873', '#E8478B', '#25242A', '#FAF8F4', '#D9383A'] as const;

interface Piece {
  id: number;
  x: number;
  delay: number;
  duration: number;
  drift: number;
  rot: number;
  size: number;
  colour: string;
  star: boolean;
}

export function Confetti({ active = true, count = 36 }: { active?: boolean; count?: number }) {
  const [visible, setVisible] = useState(active);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setVisible(false);
      return;
    }
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), 2400);
    return () => window.clearTimeout(timer);
  }, [active]);

  const pieces = useMemo<Piece[]>(() => {
    return Array.from({ length: count }, (_, i) => {
      const seed = (i * 37 + 13) % 100;
      return {
        id: i,
        x: 6 + ((i * 29 + 7) % 88),
        delay: (i % 9) * 45,
        duration: 1350 + (seed % 8) * 110,
        drift: ((seed % 2 ? 1 : -1) * (18 + (seed % 42))),
        rot: (i * 67) % 360,
        size: 8 + (i % 4) * 3,
        colour: HOUSE_COLOURS[i % HOUSE_COLOURS.length]!,
        star: i % 3 === 0,
      };
    });
  }, [count]);

  if (!visible) return null;

  return (
    <Portal>
      <div className="ah-confetti" aria-hidden="true">
        {pieces.map((p) => (
          <span
            key={p.id}
            className={`ah-confetti-piece ${p.star ? 'is-star' : 'is-ribbon'}`}
            style={{
              left: `${p.x}%`,
              width: `${p.size}px`,
              height: p.star ? `${p.size}px` : `${Math.round(p.size * 0.55)}px`,
              backgroundColor: p.star ? 'transparent' : p.colour,
              color: p.colour,
              animationDelay: `${p.delay}ms`,
              animationDuration: `${p.duration}ms`,
              ['--drift' as string]: `${p.drift}px`,
              ['--rot' as string]: `${p.rot}deg`,
            }}
          >
            {p.star ? '✦' : null}
          </span>
        ))}
      </div>
    </Portal>
  );
}
