// @vitest-environment jsdom
/** All Here brand: lobby heading, roll-call scaling and the pink last arrival. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import indexHtml from '../index.html?raw';
import manifest from '../public/site.webmanifest?raw';
import { Lobby } from '../src/ui/Lobby';
import { BrandMark, HEADS, rollCallHeads } from '../src/ui/Logo';

afterEach(cleanup);

describe('All Here brand', () => {
  it('names the lobby heading All Here', () => {
    render(<Lobby onPick={() => {}} />);
    expect(screen.getByRole('heading', { level: 1, name: 'All Here' })).toBeTruthy();
  });

  it('sets the page title, favicon, touch icon and manifest', () => {
    expect(indexHtml).toContain('<title>All Here</title>');
    for (const f of ['/favicon.svg', '/favicon-32.png', '/favicon-16.png', '/apple-touch-icon.png', '/site.webmanifest']) {
      expect(indexHtml).toContain(`"${f}"`);
    }
    expect(JSON.parse(manifest).name).toBe('All Here');
  });

  it('places heads clockwise from the top, each a 90° turn of the last', () => {
    for (let i = 1; i < 4; i++) {
      const [px, py] = HEADS[i - 1]!;
      const [x, y] = HEADS[i]!;
      expect([x, y]).toEqual([64 - (py - 64), 64 + (px - 64)]);
    }
  });

  it('scales seats to four heads and fills the table only when everyone is in', () => {
    expect(rollCallHeads(0, 4)).toBe(0);
    expect([1, 2, 3, 4].map((n) => rollCallHeads(n, 4))).toEqual([1, 2, 3, 4]);
    expect(rollCallHeads(1, 2)).toBe(2);
    expect(rollCallHeads(5, 6)).toBe(3);
    expect(rollCallHeads(6, 6)).toBe(4);
    expect(rollCallHeads(1, 8)).toBe(1);
  });

  it('turns only the fourth head pink, and only when all four are present', () => {
    const pinkCount = (el: HTMLElement) => [...el.querySelectorAll('circle')].filter((c) => c.getAttribute('fill')?.includes('--pink')).length;
    const three = render(<BrandMark filled={3} accent />);
    expect(pinkCount(three.container)).toBe(0);
    expect(three.container.querySelectorAll('circle[stroke-dasharray]').length).toBe(1);
    cleanup();
    const full = render(<BrandMark filled={4} accent />);
    const circles = [...full.container.querySelectorAll('circle')];
    expect(pinkCount(full.container)).toBe(1);
    expect(circles[3]!.getAttribute('fill')).toContain('--pink');
  });
});
