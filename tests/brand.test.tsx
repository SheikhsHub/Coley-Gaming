// @vitest-environment jsdom
/** All Here brand (final): lobby heading, mark geometry, roll-call scaling, the pink last arrival and the web icons. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import indexHtml from '../index.html?raw';
import manifest from '../public/site.webmanifest?raw';
import favicon from '../public/favicon.svg?raw';
import { Lobby } from '../src/ui/Lobby';
import { BRAND_PALETTES, BrandLockup, BrandMark, HEADS, rollCallHeads } from '../src/ui/Logo';
import { MARK } from '../src/ui/brandPaths';

afterEach(cleanup);

/** Seat fills, clockwise from the top. */
const seatFills = (root: ParentNode) => [...root.querySelectorAll('.brand-head.in > g')].map((g) => g.getAttribute('fill'));

describe('All Here brand', () => {
  const light = ['#112f2c', '#E2B540', '#8C9A97', '#DA525D'];
  const dark = ['#F5F1E8', '#E2B540', '#6F8A86', '#DA525D'];

  it('names the lobby heading All Here', () => {
    render(<Lobby onPick={() => {}} />);
    expect(screen.getByRole('heading', { level: 1, name: 'All Here' })).toBeTruthy();
  });

  it('sets the page title, favicon, touch icon and manifest', () => {
    expect(indexHtml).toContain('<title>All Here</title>');
    for (const f of ['/favicon.svg?v=10', '/favicon-32.png?v=10', '/favicon-16.png?v=10', '/apple-touch-icon.png?v=10', '/site.webmanifest']) {
      expect(indexHtml).toContain(`"${f}"`);
    }
    const m = JSON.parse(manifest);
    expect(m.name).toBe('All Here');
    expect(m.icons.map((i: { src: string }) => i.src)).toEqual(['/icon-192.png?v=10', '/icon-512.png?v=10']);
  });

  it('uses the approved palettes', () => {
    expect(BRAND_PALETTES.light).toEqual({ tile: '#F5F1E8', table: '#1B3A36', rim: '#E2DCCD', seats: light });
    expect(BRAND_PALETTES.dark).toEqual({ tile: '#1B3A36', table: '#E2B540', rim: '#DA525D', seats: dark });
  });

  it('places heads clockwise from the top, each a 90° turn of the last', () => {
    const c = MARK.size / 2;
    for (let i = 1; i < 4; i++) {
      const [px, py] = HEADS[i - 1]!;
      const [x, y] = HEADS[i]!;
      expect([x, y]).toEqual([c - (py - c), c + (px - c)]);
    }
  });

  it('centers each pill shoulder symmetrically along the table edge', () => {
    const { table } = MARK;
    const nums = MARK.shoulders.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const leftArcCenter = nums[0]!;
    const rightArcCenter = nums[2]!;
    const arcRadius = nums[3]!;
    expect(leftArcCenter + rightArcCenter).toBe(MARK.size);
    expect(leftArcCenter - arcRadius).toBeGreaterThanOrEqual(table.x);
    expect(rightArcCenter + arcRadius).toBeLessThanOrEqual(table.x + table.size);
  });

  it('fills seats one-by-one as players arrive and lights all four when full', () => {
    expect(rollCallHeads(0, 4)).toBe(0);
    expect([1, 2, 3, 4].map((n) => rollCallHeads(n, 4))).toEqual([1, 2, 3, 4]);
    expect(rollCallHeads(1, 2)).toBe(1);
    expect(rollCallHeads(2, 2)).toBe(4);
    expect([1, 2, 3, 4].map((n) => rollCallHeads(n, 8))).toEqual([1, 2, 3, 4]);
    expect(rollCallHeads(6, 6)).toBe(4);
  });

  it('shows pink only at a full table and keeps the seats in brand order', () => {
    const { container, rerender } = render(<BrandMark filled={3} />);
    expect(seatFills(container)).toEqual(light.slice(0, 3));
    expect(container.querySelectorAll('.brand-head.out')).toHaveLength(1);
    rerender(<BrandMark filled={4} />);
    expect(seatFills(container)).toEqual(light);
    rerender(<BrandMark filled={4} tone="dark" />);
    expect(seatFills(container)).toEqual(dark);
  });

  it('draws the lockup with all four seats, one fill for the name and a pink full stop', () => {
    const { container } = render(<BrandLockup intro />);
    expect(seatFills(container)).toEqual(dark);
    expect(container.querySelector('.brand-word')?.getAttribute('fill')).toBe('currentColor');
    expect(container.querySelector('.brand-dot')?.getAttribute('fill')).toBe('#DA525D');
  });

  it('ships a favicon with the light mark and a dark-mode mark', () => {
    const doc = new DOMParser().parseFromString(favicon, 'image/svg+xml');
    const fills = (sel: string) => [...doc.querySelectorAll(`${sel} g[fill]`)].map((g) => g.getAttribute('fill'));
    expect(fills('.l')).toEqual(light);
    expect(fills('.d')).toEqual(dark);
  });
});
