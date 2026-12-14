import { randomInt } from '../../engine/rng';
import type { GameRules, GameStatus } from '../../engine/types';

type Dice = number[];
const sum = (dice: Dice) => dice.reduce((total, value) => total + value, 0);
const tally = (dice: Dice) => Array.from({ length: 6 }, (_, i) => dice.filter(value => value === i + 1).length);
const set = (dice: Dice) => new Set(dice);
export const SCORE_CARDS = [
  { name: 'Low numbers', detail: 'Add dice showing 1, 2 or 3', score: (dice: Dice) => sum(dice.filter(n => n <= 3)) },
  { name: 'High numbers', detail: 'Add dice showing 4, 5 or 6', score: (dice: Dice) => sum(dice.filter(n => n >= 4)) },
  { name: 'Two pairs', detail: 'Two different pairs score 20', score: (dice: Dice) => tally(dice).filter(n => n >= 2).length >= 2 ? 20 : 0 },
  { name: 'Three plus two', detail: 'A triple and a pair score 28', score: (dice: Dice) => tally(dice).includes(3) && tally(dice).includes(2) ? 28 : 0 },
  { name: 'Four in a run', detail: 'Four consecutive values score 32', score: (dice: Dice) => [1, 2, 3].some(start => [0, 1, 2, 3].every(n => set(dice).has(start + n))) ? 32 : 0 },
  { name: 'Four alike', detail: 'Four or more alike score 36', score: (dice: Dice) => tally(dice).some(n => n >= 4) ? 36 : 0 },
  { name: 'All alike', detail: 'Five matching dice score 50', score: (dice: Dice) => set(dice).size === 1 ? 50 : 0 },
  { name: 'Open total', detail: 'Add all five dice', score: sum },
];
export type FiveState = { scores: (number | null)[][]; turn: number; dice: Dice; rolls: number };
type Move = { kind: 'roll'; keep: number } | { kind: 'score'; row: number };

const total = (scores: FiveState['scores'][number]) => sum(scores.map(value => value ?? 0));
function status(s: FiveState): GameStatus {
  if (s.scores.some(row => row.includes(null))) return { kind: 'playing' };
  const totals = s.scores.map(total);
  const high = Math.max(...totals);
  return { kind: 'won', winners: totals.flatMap((n, seat) => n === high ? [seat] : []) };
}
function record(s: FiveState, row: number, score: number): FiveState {
  const scores = s.scores.map((sheet, seat) => seat === s.turn ? sheet.map((v, i) => i === row ? score : v) : sheet);
  return { scores, dice: [], rolls: 0, turn: (s.turn + 1) % scores.length };
}
function bestRow(s: FiveState) {
  const available = SCORE_CARDS.flatMap((card, i) => s.scores[s.turn]![i] === null ? [{ i, score: card.score(s.dice) }] : []);
  return available.reduce((best, next) => next.score > best.score ? next : best);
}

export const fiveRules: GameRules<FiveState, Move> = {
  id: 'five-dice',
  minPlayers: 1,
  maxPlayers: 4,
  setup: count => ({ scores: Array.from({ length: count }, () => Array<null>(SCORE_CARDS.length).fill(null)), turn: 0, dice: [], rolls: 0 }),
  currentSeat: s => status(s).kind === 'playing' ? s.turn : null,
  legalMoves(s, seat) {
    if (this.currentSeat(s) !== seat) return [];
    const moves: Move[] = [];
    if (s.rolls < 3) {
      for (let keep = 0; keep < (s.rolls ? 31 : 1); keep++) moves.push({ kind: 'roll', keep });
    }
    if (s.rolls) s.scores[seat]!.forEach((value, row) => { if (value === null) moves.push({ kind: 'score', row }); });
    return moves;
  },
  applyMove(s, seat, move, rng) {
    if (!move || this.currentSeat(s) !== seat) throw new Error('Play on your turn');
    if (move.kind === 'roll' && Number.isInteger(move.keep) && move.keep >= 0 && move.keep < (s.rolls ? 31 : 1) && s.rolls < 3) {
      const dice = Array.from({ length: 5 }, (_, i) => move.keep & (1 << i) ? s.dice[i]! : randomInt(rng, 6) + 1);
      return { state: { ...s, dice, rolls: s.rolls + 1 }, events: [{ kind: 'roll', seat }] };
    }
    if (move.kind === 'score' && s.rolls && s.scores[seat]?.[move.row] === null && SCORE_CARDS[move.row]) {
      const state = record(s, move.row, SCORE_CARDS[move.row]!.score(s.dice));
      return { state, events: [{ kind: status(state).kind === 'won' ? 'win' : 'score', seat }] };
    }
    throw new Error('Choose a valid roll or an open score');
  },
  onTimeout(s) {
    const row = s.rolls ? bestRow(s).i : s.scores[s.turn]!.indexOf(null);
    return { state: record(s, row, s.rolls ? SCORE_CARDS[row]!.score(s.dice) : 0), events: [] };
  },
  status,
  chooseMove(s, _seat, level) {
    if (!s.rolls) return { kind: 'roll', keep: 0 };
    const best = bestRow(s);
    if (level === 'expert' && (s.rolls === 3 || best.score >= 24)) {
      const reserved = [9, 16, 8, 6, 8, 5, 3, 19];
      const available = SCORE_CARDS.flatMap((card, i) => s.scores[s.turn]![i] === null
        ? [{ i, value: card.score(s.dice) - reserved[i]! }] : []);
      return { kind: 'score', row: available.reduce((best, next) => next.value > best.value ? next : best).i };
    }
    if (s.rolls === 3 || best.score >= 24) return { kind: 'score', row: best.i };
    if (level !== 'simple' && s.scores[s.turn]![4] === null) {
      const runs = [1, 2, 3].map(start => new Set([start, start + 1, start + 2, start + 3].filter(n => s.dice.includes(n))));
      const widest = runs.reduce((best, next) => next.size > best.size ? next : best);
      if (widest.size === 3) {
        const keep = s.dice.reduce((mask, n, i) => widest.has(n) && s.dice.indexOf(n) === i ? mask | (1 << i) : mask, 0);
        return { kind: 'roll', keep };
      }
    }
    const counts = tally(s.dice);
    const largest = Math.max(...counts);
    const value = (level === 'expert' ? counts.lastIndexOf(largest) : counts.indexOf(largest)) + 1;
    const keep = s.dice.reduce((mask, n, i) => n === value ? mask | (1 << i) : mask, 0);
    return keep === 31 ? { kind: 'score', row: best.i } : { kind: 'roll', keep };
  },
};
