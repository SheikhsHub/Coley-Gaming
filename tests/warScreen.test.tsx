// @vitest-environment jsdom
/**
 * I Declare War on one screen, with a stacked deck so every tie is known:
 * the face-down cards land one at a time, the reveal waits for a tap, and a
 * burst of taps reveals once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { defaultProfile } from '../src/ui/players';
import type { SeatController } from '../src/engine/session';
import { GAMES } from '../src/games/catalog';

let deck: string[][] = [];
vi.mock('../src/games/war/rules', async (orig) => {
  const m = await orig<typeof import('../src/games/war/rules')>();
  return { ...m, warRules: { ...m.warRules, setup: (n: number, o: never, r: never) => ({ ...m.warRules.setup(n, o, r), piles: deck.map((p) => [...p]) }) } };
});
const { WarScreen, resetWarDeal, DEAL_MS, DEAL_MS_REDUCED } = await import('../src/games/war/WarScreen');

const humans: SeatController[] = [{ kind: 'human' }, { kind: 'human' }];
const profiles = [defaultProfile(0), defaultProfile(1)];
function mount(seats = humans) {
  return render(<WarScreen profiles={profiles} seats={seats} timerOn={false} turnSeconds={10} onExit={() => {}} length="full" />);
}
const downs = () => [...document.querySelectorAll('.wr-down')].map((e) => e.querySelectorAll('.wr-down-card').length);
const button = () => document.querySelector<HTMLButtonElement>('.wr-btn');
const tap = () => act(() => void fireEvent.click(button()!));
// Step the clock in small slices so each timer the screen sets after a render also fires.
async function wait(ms: number) {
  for (let t = 0; t < ms; t += 50) await act(async () => void vi.advanceTimersByTime(Math.min(50, ms - t)));
}

let reduce = false;
beforeEach(() => {
  vi.useFakeTimers();
  resetWarDeal();
  reduce = false;
  window.matchMedia = ((q: string) => ({ matches: reduce && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as never;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('I Declare War screen', () => {
  it('is called I Declare War everywhere a player sees it; the id stays war', () => {
    const g = GAMES.find((x) => x.id === 'war')!;
    expect(g.name).toBe('I Declare War');
    deck = [['7S', '2H'], ['9C', '3D']];
    mount();
    expect(screen.getByRole('heading', { name: 'I Declare War' })).toBeTruthy();
  });

  it('normal battle: one tap flips, no face-down deal', async () => {
    deck = [['KS', '2H'], ['9C', '3D']];
    mount();
    expect(button()!.textContent).toMatch(/flip$/);
    await tap();
    await tap();
    expect(document.querySelector('.turn-line')!.textContent).toMatch(/takes 2 cards/);
    expect(document.querySelector('.wr-down')).toBeNull();
  });

  it('a tie deals three face down from each player, one at a time, then waits for a tap', async () => {
    deck = [['7S', '2H', '3H', '4H', 'AS', '5C'], ['7C', '2D', '3D', '4D', 'KD', '6C']];
    mount();
    await tap();
    await tap();
    expect(document.querySelector('.turn-line')!.textContent).toMatch(/^I declare war! 2 cards/);
    expect(button()).toBeNull();
    expect(screen.getByText('Dealing three cards face down…')).toBeTruthy();
    const seen = [downs().join(',')];
    for (let k = 0; k < 6; k++) {
      await wait(DEAL_MS);
      seen.push(downs().join(','));
    }
    // A card from each player in turn, one card per beat.
    expect(seen).toEqual(['0,0', '1,0', '1,1', '2,1', '2,2', '3,2', '3,3']);
    // The three come off each player's own stack: 5 left after the tied flip, 2 after the deal.
    expect([...document.querySelectorAll('.wr-pile')].map((e) => e.getAttribute('aria-label'))).toEqual(['2 cards left', '2 cards left']);
    // No face shows for the face-down cards.
    expect(document.querySelectorAll('.wr-down .sp-card:not(.back)')).toHaveLength(0);
    // The deal waits: nothing happens until the player taps.
    await wait(5000);
    expect(button()!.textContent).toMatch(/tap to reveal card 4/);
    expect(document.querySelectorAll('.wr-slot .sp-card:not(.back)')).toHaveLength(0);
    await tap();
    expect(document.querySelectorAll('.wr-slot .sp-card:not(.back)')).toHaveLength(1);
    expect(downs()).toEqual([3, 3]);
    await tap();
    expect(document.querySelector('.turn-line')!.textContent).toMatch(/takes 10 cards after a war/);
  });

  it('a burst of taps reveals one card', async () => {
    deck = [['7S', '2H', '3H', '4H', 'AS', '5C'], ['7C', '2D', '3D', '4D', 'KD', '6C']];
    mount([{ kind: 'human' }, { kind: 'computer', level: 'simple' } as SeatController]);
    await tap();
    await wait(800); // computer flips 7C: a tie
    await wait(DEAL_MS * 6);
    const b = button()!;
    act(() => {
      fireEvent.click(b);
      fireEvent.click(b);
      fireEvent.click(b);
    });
    expect(b.disabled || button() === null).toBe(true);
    // Seat 0 revealed once: pile 6 - 1 first flip - 3 down - 1 up = 1 left.
    expect(document.querySelector('.wr-seat .wr-pile')!.textContent).toMatch(/1 card$/);
  });

  it('the computer waits for the deal before it reveals', async () => {
    deck = [['7S', '2H', '3H', '4H', 'AS', '5C'], ['7C', '2D', '3D', '4D', 'KD', '6C']];
    mount([{ kind: 'computer', level: 'simple' } as SeatController, { kind: 'human' }]);
    await wait(800);
    await tap(); // tie
    await wait(DEAL_MS * 5);
    expect(document.querySelectorAll('.wr-slot .sp-card:not(.back)')).toHaveLength(0);
    await wait(DEAL_MS + 800);
    expect(document.querySelectorAll('.wr-slot .sp-card:not(.back)')).toHaveLength(1);
  });

  it('short stack: all but the last card go face down, and the last card decides', async () => {
    deck = [['7S', '2H', 'AS'], ['7C', '2D', '3D', '4D', 'KD', '6C']];
    mount();
    await tap();
    await tap();
    await wait(DEAL_MS * 4);
    expect(downs()).toEqual([1, 3]);
    expect(button()!.textContent).toMatch(/reveal your deciding card/);
  });

  it('a second tie stacks on the first and deals three more', async () => {
    deck = [['7S', '2H', '3H', '4H', 'KS', '5C', '6C', '8C', 'AS', '9C'], ['7C', '2D', '3D', '4D', 'KD', '5D', '6D', '8D', 'QD', '9D']];
    mount();
    await tap();
    await tap();
    await wait(DEAL_MS * 6);
    await tap();
    await tap();
    expect(document.querySelector('.turn-line')!.textContent).toMatch(/^I declare war ×2! 10 cards/);
    // The first frame of the new tie offers no reveal: the last tie's finished deal does not carry over.
    expect(button()).toBeNull();
    expect(downs()).toEqual([0, 0]);
    expect(document.querySelector('.wr-earlier')!.textContent).toBe('+3');
    await wait(DEAL_MS * 6);
    expect(downs()).toEqual([3, 3]);
    await tap();
    await tap();
    expect(document.querySelector('.turn-line')!.textContent).toMatch(/takes 18 cards after a war/);
  });

  it('reduced motion: no sliding, but the cards still land one by one and the tap still decides', async () => {
    reduce = true;
    deck = [['7S', '2H', '3H', '4H', 'AS', '5C'], ['7C', '2D', '3D', '4D', 'KD', '6C']];
    mount();
    await tap();
    await tap();
    await wait(DEAL_MS_REDUCED);
    expect(downs()).toEqual([1, 0]);
    await wait(DEAL_MS_REDUCED * 5);
    expect(downs()).toEqual([3, 3]);
    expect(button()!.textContent).toMatch(/tap to reveal card 4/);
  });

  it('a new game on the same screen deals its own tie from the start', async () => {
    deck = [['7S', '2H', '3H', '4H', 'AS', '5C'], ['7C', '2D', '3D', '4D', 'KD', '6C']];
    mount();
    await tap();
    await tap();
    await wait(DEAL_MS * 3);
    expect(downs()).toEqual([2, 1]);
    cleanup();
    mount();
    await tap();
    await tap();
    // A different game: its tie starts with nothing dealt (reconnects are covered in warRoom.test.tsx).
    expect(downs()).toEqual([0, 0]);
    await wait(DEAL_MS * 6);
    expect(downs()).toEqual([3, 3]);
  });
});
