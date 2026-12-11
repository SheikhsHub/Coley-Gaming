/**
 * Draws a sheet at the top of the page so no game or room card can cover it.
 * `theme` carries the game's colours (theme-* class) out of the game screen.
 */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Portal({ theme, children }: { theme?: string; children: ReactNode }) {
  return createPortal(<div className={`portal ${theme || 'theme-default'}`}>{children}</div>, document.body);
}
