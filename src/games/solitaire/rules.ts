import { shuffle } from '../../engine/rng';
import type { GameRules } from '../../engine/types';

export const SUITS = ['♣', '♦', '♠', '♥'] as const;
export type SolitaireCard = { rank: number; suit: number; up: boolean };
export type SolitaireState = { tableau: SolitaireCard[][]; stock: SolitaireCard[]; waste: SolitaireCard[]; foundations: SolitaireCard[][] };
export type Source = { pile: 'waste' } | { pile: 'tableau'; column: number; index: number };
export type Target = { pile: 'foundation' | 'tableau'; column: number };
type Move = { kind: 'draw' } | { kind: 'move'; from: Source; to: Target };

const faceUp = (card: SolitaireCard) => ({ ...card, up: true });
export const isRed = (card: SolitaireCard) => card.suit % 2 === 1;
export const cardLabel = (card: SolitaireCard) => (['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'][card.rank] ?? '') + SUITS[card.suit];

export function selectedRun(s: SolitaireState, from: Source) {
  if (from.pile === 'waste') return s.waste.slice(-1);
  if (!Number.isInteger(from.index) || from.index < 0) return [];
  const cards = s.tableau[from.column]?.slice(from.index) ?? [];
  return cards.every((card, i) => card.up && (i === 0 || (cards[i - 1]!.rank === card.rank + 1 && isRed(cards[i - 1]!) !== isRed(card)))) ? cards : [];
}
export function canPlace(s: SolitaireState, from: Source, to: Target): boolean {
  const run = selectedRun(s, from);
  const card = run[0];
  if (!card) return false;
  if (to.pile === 'foundation') {
    const foundation = s.foundations[to.column];
    return Boolean(foundation && run.length === 1 && card.suit === to.column && card.rank === foundation.length + 1);
  }
  if (from.pile === 'tableau' && from.column === to.column) return false;
  const column = s.tableau[to.column];
  if (!column) return false;
  const top = column.at(-1);
  return top ? top.up && top.rank === card.rank + 1 && isRed(top) !== isRed(card) : card.rank === 13;
}

export const solitaireRules: GameRules<SolitaireState, Move> = {
  id: 'solitaire',
  minPlayers: 1,
  maxPlayers: 1,
  setup(_count, _options, rng) {
    const stock = shuffle(Array.from({ length: 52 }, (_, i) => ({ rank: i % 13 + 1, suit: Math.floor(i / 13), up: false })), rng);
    const tableau = Array.from({ length: 7 }, (_, column) =>
      stock.splice(0, column + 1).map((card, i) => i === column ? faceUp(card) : card));
    return { tableau, stock, waste: [], foundations: [[], [], [], []] };
  },
  currentSeat: s => s.foundations.every(pile => pile.length === 13) ? null : 0,
  legalMoves(s, seat) {
    if (this.currentSeat(s) !== seat) return [];
    const targets: Target[] = [...s.foundations.map((_, column) => ({ pile: 'foundation' as const, column })), ...s.tableau.map((_, column) => ({ pile: 'tableau' as const, column }))];
    const sources: Source[] = [{ pile: 'waste' }, ...s.tableau.flatMap((cards, column) => cards.flatMap((card, index) => card.up ? [{ pile: 'tableau' as const, column, index }] : []))];
    const moves: Move[] = sources.flatMap(from => targets.filter(to => canPlace(s, from, to)).map(to => ({ kind: 'move', from, to })));
    if (s.stock.length || s.waste.length) moves.push({ kind: 'draw' });
    return moves;
  },
  applyMove(s, seat, move) {
    if (this.currentSeat(s) !== seat) throw new Error('This deal is complete');
    if (move.kind === 'draw' && s.stock.length) {
      return { state: { ...s, stock: s.stock.slice(1), waste: [...s.waste, faceUp(s.stock[0]!)] }, events: [] };
    }
    if (move.kind === 'draw' && s.waste.length) {
      return { state: { ...s, stock: s.waste.map(card => ({ ...card, up: false })), waste: [] }, events: [] };
    }
    if (move.kind !== 'move' || !canPlace(s, move.from, move.to)) throw new Error('That move does not fit');
    const { from, to } = move;
    const run = selectedRun(s, from);
    const tableau = s.tableau.map((cards, column) => {
      if (from.pile === 'tableau' && column === from.column) {
        const remaining = cards.slice(0, from.index);
        const last = remaining.at(-1);
        if (last) remaining[remaining.length - 1] = faceUp(last);
        return remaining;
      }
      return to.pile === 'tableau' && column === to.column ? [...cards, ...run] : cards;
    });
    const foundations = s.foundations.map((cards, column) => to.pile === 'foundation' && column === to.column ? [...cards, ...run] : cards);
    return { state: { ...s, tableau, foundations, waste: from.pile === 'waste' ? s.waste.slice(0, -1) : s.waste }, events: [] };
  },
  onTimeout: s => ({ state: s, events: [] }),
  status(s) { return this.currentSeat(s) === null ? { kind: 'won', winners: [0] } : { kind: 'playing' }; },
  chooseMove(s, seat) {
    const move = this.legalMoves(s, seat)[0];
    if (!move) throw new Error('No move available');
    return move;
  },
};
