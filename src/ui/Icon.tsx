import type { ReactNode } from 'react';
import { isToken, type IconId, type TokenId } from './players';

/** Keep the original drawings for seats saved with an older set. */
const DRAWINGS: Record<Exclude<IconId, TokenId>, ReactNode> = {
  book: (
    <>
      <path d="M12 6c-2-1.5-5-2-8-1.5v14c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-14c-3-.5-6 0-8 1.5z" />
      <path d="M12 6v14" />
    </>
  ),
  x: <path d="M5 5l14 14 M19 5L5 19" />,
  o: <circle cx="12" cy="12" r="7.5" />,
};

export function Icon({ id, size = 28, title }: { id: IconId; size?: number; title?: string }) {
  if (isToken(id)) {
    return (
      <img
        className="player-token"
        src={`${import.meta.env.BASE_URL}player-tokens/${id}.webp`}
        width={size}
        height={size}
        alt={title ?? ''}
        decoding="async"
      />
    );
  }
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
