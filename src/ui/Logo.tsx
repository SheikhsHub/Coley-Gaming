import { LOCKUP_WIDTH, WORDMARK_D, WORDMARK_SEAT_D } from './brandPaths';

/**
 * All Here mark, variant B (docs/brand/README.md): four people at a square table, seen from above.
 * 128 viewBox. Table 56 at (36,36), corner 16. Heads r 12, gap 5, clockwise offset 12.
 * Heads are listed clockwise from the top: the order players "arrive" in the roll call.
 */
export const TABLE = { x: 36, y: 36, size: 56, r: 16 } as const;
export const HEADS: readonly (readonly [number, number])[] = [
  [76, 19],
  [109, 76],
  [52, 109],
  [19, 52],
];

/** Pink for the last arrival. In the app this is the lobby pink, not the pale brand blush, so it reads on light grounds. */
const LAST = 'var(--pink, #e8478b)';

type MarkProps = {
  /** Heads present, 0-4. Missing heads draw as faint dashed seats. */
  filled?: number;
  /** Paint the fourth head pink when all four are present. */
  accent?: boolean;
  size?: number | string;
  className?: string;
  /** Accessible name. Omit for a decorative mark. */
  title?: string;
};

export function BrandMark({ filled = 4, accent = false, size = 32, className, title }: MarkProps) {
  const n = Math.max(0, Math.min(4, Math.floor(filled)));
  return (
    <svg
      className={['brand-mark', className].filter(Boolean).join(' ')}
      viewBox="0 0 128 128"
      width={size}
      height={size}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <rect x={TABLE.x} y={TABLE.y} width={TABLE.size} height={TABLE.size} rx={TABLE.r} fill="currentColor" />
      {HEADS.map(([cx, cy], i) =>
        i < n ? (
          <circle key={i} className="brand-head in" cx={cx} cy={cy} r={12} fill={accent && n === 4 && i === 3 ? LAST : 'currentColor'} />
        ) : (
          <circle key={i} className="brand-head out" cx={cx} cy={cy} r={11} fill="none" stroke="currentColor" strokeWidth={2} strokeDasharray="4 4" opacity={0.35} />
        ),
      )}
    </svg>
  );
}

/** Horizontal lockup: mark + "All Here". Height sets the size; the name is outlined, so no font is loaded. */
export function BrandLockup({ height = 40, className, intro = false }: { height?: number; className?: string; intro?: boolean }) {
  return (
    <svg
      className={['brand-lockup', intro && 'brand-intro', className].filter(Boolean).join(' ')}
      viewBox={`0 0 ${LOCKUP_WIDTH} 128`}
      height={height}
      width={(height * LOCKUP_WIDTH) / 128}
      role="img"
      aria-label="All Here"
      focusable="false"
    >
      <rect x={TABLE.x} y={TABLE.y} width={TABLE.size} height={TABLE.size} rx={TABLE.r} fill="currentColor" />
      {HEADS.map(([cx, cy], i) => (
        <circle key={i} className="brand-head" cx={cx} cy={cy} r={12} fill={intro && i === 3 ? LAST : 'currentColor'} />
      ))}
      <path d={WORDMARK_D} fill="currentColor" />
      <path className="brand-chair" d={WORDMARK_SEAT_D} fill="#F6DE86" />
    </svg>
  );
}

/** How many of the mark's four heads to show for a room: seats filled, scaled to four. Full only when everyone is in. */
export function rollCallHeads(filled: number, total: number): number {
  if (total <= 0 || filled <= 0) return 0;
  if (filled >= total) return 4;
  return Math.min(3, Math.max(1, Math.floor((4 * filled) / total)));
}
