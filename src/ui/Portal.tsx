/** Draws a sheet at the top of the page so no game or room card can cover it. */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Portal({ children }: { children: ReactNode }) {
  return createPortal(children, document.body);
}
