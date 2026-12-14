import { BrandMark } from './Logo';

/** The All Here table, stamped faintly in the middle of a board. Never takes a tap. */
export function BoardStamp({ size = '34%' }: { size?: string }) {
  return (
    <span className="board-stamp" aria-hidden style={{ width: size }}>
      <BrandMark size="100%" />
    </span>
  );
}
