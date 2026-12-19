import { skin } from './skin';
import { LOCKUP_WIDTH, MARK, WORDMARK_D, WORDMARK_DOT } from './brandPaths';

/**
 * All Here mark (final, docs/brand/final): a square table seen from above, with four
 * head-and-shoulder seats in a clockwise pinwheel. Each pair of shoulders sits on one straight
 * table edge and ends where that edge ends. A thin inset rim in the tile colour.
 * 1024 viewBox. Seats are listed clockwise from the top: the order players "arrive" in the roll call.
 */
export const TABLE = MARK.table;

/** Seat turns, clockwise from the top. */
const TURNS = [0, 90, 180, 270] as const;

/** Head centres, clockwise from the top (each a 90° turn of the last about the centre). */
export const HEADS: readonly (readonly [number, number])[] = TURNS.map((deg) => {
  const c = MARK.size / 2;
  const a = (deg * Math.PI) / 180;
  const dx = MARK.head.cx - c;
  const dy = MARK.head.cy - c;
  return [Math.round(c + dx * Math.cos(a) - dy * Math.sin(a)), Math.round(c + dx * Math.sin(a) + dy * Math.cos(a))] as const;
});

/** Mark colours come from the active skin (src/ui/skins.json). */
export const BRAND_PALETTES = { light: skin.logo.light, dark: skin.logo.dark };

type Tone = keyof typeof BRAND_PALETTES;

/** Tile, Wada cross rim, table and inner rim, shared by the mark and the lockup. */
function MarkBase({ tone }: { tone: Tone }) {
  const p = BRAND_PALETTES[tone];
  const { table: t, rim, crossRim } = MARK;
  return (
    <>
      <rect className="brand-tile" width={MARK.size} height={MARK.size} rx={MARK.tileRadius} fill={p.tile} />
      <rect
        className="brand-cross-rim"
        x={crossRim.x}
        y={crossRim.y}
        width={crossRim.size}
        height={crossRim.size}
        rx={crossRim.r}
        fill="none"
        stroke={p.rim}
        strokeWidth={crossRim.width}
        opacity={tone === 'dark' ? 0.65 : 0.9}
      />
      <rect x={t.x} y={t.y} width={t.size} height={t.size} rx={t.r} fill={p.table} />
      <rect x={rim.x} y={rim.y} width={rim.size} height={rim.size} rx={rim.r} fill="none" stroke={p.tile} strokeWidth={rim.width} />
    </>
  );
}

function Seat({ i, color, present = true, outline }: { i: number; color: string; present?: boolean; outline: string }) {
  const turn = TURNS[i] ? `rotate(${TURNS[i]} ${MARK.size / 2} ${MARK.size / 2})` : undefined;
  return present ? (
    <g className="brand-head in">
      <g transform={turn} fill={color}>
        <path d={MARK.shoulders} />
        <circle cx={MARK.head.cx} cy={MARK.head.cy} r={MARK.head.r} />
      </g>
    </g>
  ) : (
    <g className="brand-head out">
      <g transform={turn} fill="none" stroke={outline} strokeWidth={16} strokeDasharray="32 30" opacity={0.4}>
        <path d={MARK.shoulders} />
        <circle cx={MARK.head.cx} cy={MARK.head.cy} r={MARK.head.r - 8} />
      </g>
    </g>
  );
}

type MarkProps = {
  /** Seats present, 0-4. Missing seats draw as faint dashed outlines. */
  filled?: number;
  size?: number | string;
  className?: string;
  /** Accessible name. Omit for a decorative mark. */
  title?: string;
  tone?: Tone;
};

export function BrandMark({ filled = 4, size = 32, className, title, tone = 'light' }: MarkProps) {
  const n = Math.max(0, Math.min(4, Math.floor(filled)));
  const p = BRAND_PALETTES[tone];
  return (
    <svg
      className={['brand-mark', className].filter(Boolean).join(' ')}
      viewBox={`0 0 ${MARK.size} ${MARK.size}`}
      width={size}
      height={size}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <MarkBase tone={tone} />
      {p.seats.map((color, i) => (
        <Seat key={i} i={i} color={color} present={i < n} outline={p.table} />
      ))}
    </svg>
  );
}

/** Horizontal lockup: icon + "All Here." Height sets the size; the name is outlined, so no font is loaded. */
export function BrandLockup({ height = 40, className, intro = false, tone = 'dark' }: { height?: number; className?: string; intro?: boolean; tone?: Tone }) {
  const p = BRAND_PALETTES[tone];
  return (
    <svg
      className={['brand-lockup', intro && 'brand-intro', className].filter(Boolean).join(' ')}
      viewBox={`0 0 ${LOCKUP_WIDTH} ${MARK.size}`}
      height={height}
      width={(height * LOCKUP_WIDTH) / MARK.size}
      role="img"
      aria-label="All Here"
      focusable="false"
    >
      <g className="brand-emblem">
        <MarkBase tone={tone} />
        {p.seats.map((color, i) => (
          <Seat key={i} i={i} color={color} outline={p.table} />
        ))}
      </g>
      <path className="brand-word" d={WORDMARK_D} fill="currentColor" />
      <circle className="brand-dot" cx={WORDMARK_DOT.cx} cy={WORDMARK_DOT.cy} r={WORDMARK_DOT.r} fill={skin.logo.dot} />
    </svg>
  );
}

/** How many of the mark's four seats to show for a room: fills seat-by-seat as players arrive, and lights all four when every seat is full. */
export function rollCallHeads(filled: number, total: number): number {
  if (total <= 0 || filled <= 0) return 0;
  if (filled >= total) return 4;
  return Math.min(4, Math.floor(filled));
}

/** Irregular wax edge: a circle with a few soft lobes, computed once. */
const WAX_EDGE = (() => {
  const c = MARK.size / 2;
  const pts: string[] = [];
  const n = 72;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 470 + 22 * Math.sin(a * 7 + 0.6) + 12 * Math.sin(a * 13 + 2.1) + 8 * Math.cos(a * 4);
    pts.push(`${(c + r * Math.cos(a)).toFixed(1)} ${(c + r * Math.sin(a)).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
})();

/** The All Here mark pressed into a red wax seal (decorative). */
export function WaxSeal({ size = 64, className }: { size?: number; className?: string }) {
  const c = MARK.size / 2;
  const { table: t, rim } = MARK;
  const press = `translate(${c} ${c}) scale(0.68) translate(${-c} ${-c})`;
  const shapes = (fill: string, stroke?: string) => (
    <>
      <rect x={t.x} y={t.y} width={t.size} height={t.size} rx={t.r} style={{ fill: stroke ? 'none' : fill, stroke }} strokeWidth={stroke ? 22 : undefined} />
      {TURNS.map((deg) => (
        <g key={deg} transform={deg ? `rotate(${deg} ${c} ${c})` : undefined} style={{ fill }}>
          <path d={MARK.shoulders} />
          <circle cx={MARK.head.cx} cy={MARK.head.cy} r={MARK.head.r} />
        </g>
      ))}
      <rect x={rim.x} y={rim.y} width={rim.size} height={rim.size} rx={rim.r} style={{ fill: 'none', stroke: stroke ?? 'color-mix(in srgb, var(--sk-pink) 70%, var(--sk-ink))' }} strokeWidth={rim.width} />
    </>
  );
  return (
    <svg className={['wax-seal', className].filter(Boolean).join(' ')} viewBox={`0 0 ${MARK.size} ${MARK.size}`} width={size} height={size} aria-hidden focusable="false">
      <defs>
        <radialGradient id="wax-body" cx="38%" cy="32%" r="75%">
          <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--sk-pink) 70%, #fff)' }} />
          <stop offset="0.55" style={{ stopColor: 'var(--sk-pink)' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--sk-pink) 62%, var(--sk-ink))' }} />
        </radialGradient>
        <radialGradient id="wax-well" cx="50%" cy="50%" r="50%">
          <stop offset="0.75" style={{ stopColor: 'color-mix(in srgb, var(--sk-pink) 82%, var(--sk-ink))' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--sk-pink) 66%, var(--sk-ink))' }} />
        </radialGradient>
      </defs>
      <path d={WAX_EDGE} fill="url(#wax-body)" />
      <circle cx={c} cy={c} r={372} fill="url(#wax-well)" />
      <circle cx={c} cy={c} r={372} fill="none" style={{ stroke: 'color-mix(in srgb, var(--sk-pink) 55%, #fff)' }} strokeOpacity={0.45} strokeWidth={10} transform={`translate(-5 -6)`} />
      <circle cx={c} cy={c} r={372} fill="none" style={{ stroke: 'color-mix(in srgb, var(--sk-pink) 30%, var(--sk-ink))' }} strokeOpacity={0.5} strokeWidth={8} transform={`translate(6 7)`} />
      <g transform={press}>
        <g transform="translate(14 16)" opacity={0.55}>{shapes('color-mix(in srgb, var(--sk-pink) 30%, var(--sk-ink))')}</g>
        <g transform="translate(-8 -9)" opacity={0.6}>{shapes('color-mix(in srgb, var(--sk-pink) 40%, #fff)')}</g>
        {shapes('color-mix(in srgb, var(--sk-pink) 88%, var(--sk-ink))')}
      </g>
    </svg>
  );
}
