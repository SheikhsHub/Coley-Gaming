import type { ReactNode } from 'react';
import type { IconId } from './players';

/** Player icon drawings. Each draws in a 24×24 box using currentColor. */
const DRAWINGS: Record<IconId, ReactNode> = {
  crown: <path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4z M3 20h18" />,
  'blow-dryer': (
    <>
      <path d="M4 7a5 5 0 0 1 5-4h6v8H9a5 5 0 0 1-5-4z" />
      <path d="M15 4l5-1v8l-5-1" />
      <path d="M8 11l2 9h3l-1-9" />
    </>
  ),
  book: (
    <>
      <path d="M12 6c-2-1.5-5-2-8-1.5v14c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-14c-3-.5-6 0-8 1.5z" />
      <path d="M12 6v14" />
    </>
  ),
  basketball: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18 M12 3v18 M5.6 5.6c3 3 3 9.8 0 12.8 M18.4 5.6c-3 3-3 9.8 0 12.8" />
    </>
  ),
  x: <path d="M5 5l14 14 M19 5L5 19" />,
  o: <circle cx="12" cy="12" r="7.5" />,
};

export function Icon({ id, size = 28, title }: { id: IconId; size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={title}
    >
      {title ? <title>{title}</title> : null}
      {DRAWINGS[id]}
    </svg>
  );
}
