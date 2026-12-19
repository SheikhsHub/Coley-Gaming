/**
 * Double Take cover & brand mark in the official All Here house palette:
 * Charcoal Grey (#17161B / #142B36), White (#FFFFFF), House Pink (#E05A47), House Yellow (#E8B84B).
 */

/** Compact Double Take emblem (two overlapping flipped cards + spark) for headers & badges. */
export function DoubleTakeMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="6" width="11" height="13" rx="2.5" transform="rotate(-8 9.5 12.5)" opacity="0.6" />
      <rect x="9" y="5" width="11" height="13" rx="2.5" fill="currentColor" fillOpacity="0.16" transform="rotate(7 14.5 11.5)" />
      <path d="M12.5 11.5h4.5M15.2 9.7l1.8 1.8-1.8 1.8" />
    </svg>
  );
}

/**
 * Tilted 4x4 grid cover artwork for Double Take: dark grey board, three crisp white tiles,
 * and one tilted House Pink decoy tile with a yellow glint. Renders razor-sharp at any DPI.
 */
export function DoubleTakeArt({ className = 'cover-art' }: { className?: string }) {
  const tiles = Array.from({ length: 16 }, (_, idx) => ({
    idx,
    row: Math.floor(idx / 4),
    col: idx % 4,
  }));
  const whites = new Set([0, 9, 15]);
  const yellow = 13;
  const pink = 6;

  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden>
      <rect width="120" height="120" rx="22" style={{ fill: 'var(--sk-ink)' }} />
      <g transform="rotate(-7 60 60)">
        {tiles.map(({ idx, row, col }) => {
          if (idx === pink) return null;
          const x = 14 + col * 24;
          const y = 14 + row * 24;
          const isWhite = whites.has(idx);
          const isYellow = idx === yellow;
          const fill = isWhite ? '#FFFFFF' : isYellow ? 'var(--sk-butter)' : 'color-mix(in srgb, var(--sk-ink) 88%, #fff)';
          const stroke = isWhite ? '#FFFFFF' : isYellow ? 'var(--sk-butter)' : 'color-mix(in srgb, var(--sk-ink) 75%, #fff)';
          const ink = isWhite || isYellow ? '#142B36' : 'color-mix(in srgb, var(--sk-ink) 45%, #fff)';
          return (
            <g key={idx}>
              <rect x={x} y={y} width="20" height="20" rx="5" style={{ fill, stroke }} strokeWidth="1" />
              <line x1={x + 5} y1={y + 10.5} x2={x + 15} y2={y + 10.5} style={{ stroke: ink }} strokeWidth="1.8" strokeLinecap="round" />
              <line x1={x + 7.2} y1={y + 14} x2={x + 12.8} y2={y + 14} style={{ stroke: ink }} strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
            </g>
          );
        })}
        {/* The tilted House Pink Double Take decoy tile */}
        <g transform="translate(62 38) rotate(13 11 11)">
          <rect x="-1.5" y="-1.5" width="25" height="25" rx="6.5" style={{ fill: 'var(--sk-cta)' }} opacity="0.28" />
          <rect x="0" y="0" width="22" height="22" rx="5.5" style={{ fill: 'var(--sk-cta)' }} stroke="#fff" strokeWidth="1" />
          <rect x="4.5" y="5.5" width="7.5" height="9.5" rx="1.6" stroke="#FFFFFF" strokeWidth="1.5" opacity="0.7" />
          <rect x="9.5" y="6.8" width="7.5" height="9.5" rx="1.6" fill="#FFFFFF" stroke="#FFFFFF" strokeWidth="1.2" />
          <circle cx="13.2" cy="11.5" r="1.4" style={{ fill: 'var(--sk-cta)' }} />
          <circle cx="18.2" cy="4" r="1.8" style={{ fill: 'var(--sk-butter)' }} />
        </g>
      </g>
    </svg>
  );
}
