import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Portal } from './Portal';

/**
 * Unhurried celebratory stage in All Here house colours:
 * popping confetti & stars, slow-floating balloons, and during winter months
 * (Dec–Feb) a soft snow-globe flurry of drifting snowflakes.
 * Respects prefers-reduced-motion and never blocks taps.
 */
const HOUSE_COLOURS = ['#DA525D', '#E2B540', '#6E8FC4', '#F5F1E8', '#112F2C'] as const;
const BALLOON_COLOURS = ['#DA525D', '#E2B540', '#6E8FC4', '#F5F1E8', '#C7A6E8', '#F2846B'] as const;
const SNOW_GLYPHS = ['❄', '✻', '•'] as const;

export type CelebrationTheme = 'auto' | 'winter' | 'classic';

/** Winter snow-globe theme activates automatically during Dec, Jan, and Feb. */
export function isWinterSeason(date: Date = new Date()): boolean {
  const month = date.getMonth();
  return month === 11 || month === 0 || month === 1;
}

interface Piece {
  id: number;
  x: number;
  delay: number;
  duration: number;
  drift: number;
  sway: number;
  rot: number;
  size: number;
  colour: string;
  shape: 'ribbon' | 'dot' | 'star';
}

interface Balloon {
  id: number;
  x: number;
  delay: number;
  duration: number;
  sway: number;
  scale: number;
  colour: string;
  pop: boolean;
}

interface Snowflake {
  id: number;
  x: number;
  delay: number;
  duration: number;
  sway: number;
  size: number;
  opacity: number;
  glyph: string;
}

const CELEBRATION_MS = 8200;

export function Confetti({
  active = true,
  count = 44,
  theme = 'auto',
}: {
  active?: boolean;
  count?: number;
  theme?: CelebrationTheme;
}) {
  const [visible, setVisible] = useState(active);
  const winter = theme === 'winter' || (theme === 'auto' && isWinterSeason());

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
    const timer = window.setTimeout(() => setVisible(false), CELEBRATION_MS);
    return () => window.clearTimeout(timer);
  }, [active]);

  const pieces = useMemo<Piece[]>(() => {
    return Array.from({ length: count }, (_, i) => {
      const seed = (i * 37 + 13) % 100;
      const wave2 = i >= Math.ceil(count * 0.55);
      const shape: Piece['shape'] = i % 4 === 0 ? 'star' : i % 3 === 0 ? 'dot' : 'ribbon';
      return {
        id: i,
        x: 4 + ((i * 29 + 11) % 92),
        delay: wave2 ? 850 + (i % 10) * 90 : (i % 9) * 75,
        duration: 3800 + (seed % 9) * 210,
        drift: (seed % 2 ? 1 : -1) * (24 + (seed % 46)),
        sway: (i % 2 ? 1 : -1) * (14 + (seed % 22)),
        rot: (i * 67) % 360,
        size: shape === 'dot' ? 7 + (i % 3) * 3 : 9 + (i % 4) * 3,
        colour: HOUSE_COLOURS[i % HOUSE_COLOURS.length]!,
        shape,
      };
    });
  }, [count]);

  const balloons = useMemo<Balloon[]>(() => {
    // Frame the screen edges & gentle center lanes so the win banner stays readable.
    const lanes = [8, 17, 27, 39, 52, 64, 75, 84, 91];
    return lanes.map((x, i) => ({
      id: i,
      x,
      delay: (i * 190) % 1450,
      duration: 5200 + (i % 4) * 580,
      sway: (i % 2 ? 1 : -1) * (16 + (i % 3) * 10),
      scale: 0.84 + (i % 3) * 0.14,
      colour: BALLOON_COLOURS[i % BALLOON_COLOURS.length]!,
      pop: i === 2 || i === 6,
    }));
  }, []);

  const flakes = useMemo<Snowflake[]>(() => {
    if (!winter) return [];
    return Array.from({ length: 34 }, (_, i) => {
      const seed = (i * 53 + 19) % 100;
      const glyph = SNOW_GLYPHS[i % SNOW_GLYPHS.length]!;
      return {
        id: i,
        x: 2 + ((i * 31 + 5) % 96),
        delay: (i % 12) * 155,
        duration: 4800 + (seed % 8) * 320,
        sway: (i % 2 ? 1 : -1) * (18 + (seed % 30)),
        size: glyph === '•' ? 6 + (i % 4) * 2 : 11 + (i % 4) * 3,
        opacity: 0.62 + (i % 4) * 0.1,
        glyph,
      };
    });
  }, [winter]);

  if (!visible) return null;

  return (
    <Portal>
      <div className={`ah-confetti${winter ? ' is-winter' : ''}`} aria-hidden="true">
        {winter && <div className="ah-snow-globe-glow" />}

        {winter &&
          flakes.map((f) => (
            <span
              key={`snow-${f.id}`}
              className={`ah-snowflake${f.glyph === '•' ? ' is-orb' : ''}`}
              style={{
                left: `${f.x}%`,
                fontSize: `${f.size}px`,
                animationDelay: `${f.delay}ms`,
                animationDuration: `${f.duration}ms`,
                ['--sway' as string]: `${f.sway}px`,
                ['--peak-opacity' as string]: f.opacity,
              } as CSSProperties}
            >
              {f.glyph}
            </span>
          ))}

        {pieces.map((p) => (
          <span
            key={p.id}
            className={`ah-confetti-piece is-${p.shape}`}
            style={{
              left: `${p.x}%`,
              width: `${p.size}px`,
              height: p.shape === 'ribbon' ? `${Math.round(p.size * 0.56)}px` : `${p.size}px`,
              backgroundColor: p.shape === 'star' ? 'transparent' : p.colour,
              color: p.colour,
              animationDelay: `${p.delay}ms`,
              animationDuration: `${p.duration}ms`,
              ['--drift' as string]: `${p.drift}px`,
              ['--sway' as string]: `${p.sway}px`,
              ['--rot' as string]: `${p.rot}deg`,
            } as CSSProperties}
          >
            {p.shape === 'star' ? '✦' : null}
          </span>
        ))}

        {balloons.map((b) => (
          <span
            key={`balloon-${b.id}`}
            className={`ah-balloon${b.pop ? ' is-pop' : ''}`}
            style={{
              left: `${b.x}%`,
              animationDelay: `${b.delay}ms`,
              animationDuration: `${b.duration}ms`,
              ['--sway' as string]: `${b.sway}px`,
              ['--b-scale' as string]: b.scale,
            } as CSSProperties}
          >
            <svg viewBox="0 0 44 76" width="38" height="66" fill="none">
              <path
                d="M22 44 C19 52, 26 58, 21 66 C19 70, 22 73, 23 75"
                stroke="rgba(37, 36, 42, 0.34)"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <ellipse cx="22" cy="22" rx="16.5" ry="20" fill={b.colour} stroke="rgba(37, 36, 42, 0.14)" strokeWidth="1" />
              <ellipse cx="16.5" cy="14" rx="4.2" ry="7.2" transform="rotate(-18 16.5 14)" fill="rgba(255, 255, 255, 0.42)" />
              <path d="M19 41.5 L25 41.5 L22 45 Z" fill={b.colour} />
            </svg>
          </span>
        ))}
      </div>
    </Portal>
  );
}
