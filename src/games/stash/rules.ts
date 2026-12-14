import { randomInt } from '../../engine/rng';
import type { GameRules, GameStatus, Seat } from '../../engine/types';

const FACES = ['L', 'R', 'S', '•', '•', '•'] as const;
export type StashFace = (typeof FACES)[number];
export type StashMove = 'roll' | 'end-turn' | { kind: 'deliver'; die: number };
export type StashState = {
  cash: number[];
  pot: number;
  turn: number;
  last: { seat: number; faces: StashFace[] } | null;
  /** Absent in games saved before rolls had a separate handover phase. */
  delivered?: boolean[] | null;
  round?: number;
};

function status(s: StashState): GameStatus {
  if (s.delivered) return { kind: 'playing' };
  const funded = s.cash.flatMap((amount, seat) => amount ? [seat] : []);
  return funded.length === 1 ? { kind: 'won', winners: funded } : { kind: 'playing' };
}

export function neighbor(seat: Seat, count: number, face: 'L' | 'R'): Seat {
  return (seat + count + (face === 'L' ? -1 : 1)) % count;
}

function startRoll(s: StashState, faces: StashFace[]): StashState {
  if (s.delivered || status(s).kind !== 'playing' || faces.length !== Math.min(3, s.cash[s.turn]!) || faces.some((face) => !FACES.includes(face))) {
    throw new Error('Invalid Stash roll');
  }
  return { ...s, last: { seat: s.turn, faces }, delivered: faces.map(() => false), round: (s.round ?? 0) + 1 };
}

function deliver(s: StashState, die: number): StashState {
  const face = s.last?.faces[die];
  if (!Number.isInteger(die) || !face || s.delivered?.[die] !== false) throw new Error('That die has already been handled.');
  const cash = [...s.cash];
  if (face !== '•') cash[s.turn]!--;
  if (face === 'L' || face === 'R') cash[neighbor(s.turn, cash.length, face)]!++;
  return {
    ...s,
    cash,
    pot: s.pot + (face === 'S' ? 1 : 0),
    delivered: s.delivered.map((done, index) => index === die || done),
  };
}

function finishTurn(s: StashState): StashState {
  if (!s.delivered || s.delivered.includes(false)) throw new Error('Handle each die before ending the turn.');
  let turn = s.turn;
  do {
    turn = (turn + 1) % s.cash.length;
  } while (turn !== s.turn && !s.cash[turn]);
  return { ...s, delivered: null, turn };
}

export const stashRules: GameRules<StashState, StashMove> = {
  id: 'stash',
  minPlayers: 3,
  maxPlayers: 8,
  setup: count => ({ cash: Array<number>(count).fill(20), pot: 0, turn: 0, last: null, round: 0 }),
  currentSeat: s => status(s).kind === 'playing' ? s.turn : null,
  legalMoves(s, seat) {
    if (this.currentSeat(s) !== seat) return [];
    if (!s.delivered) return ['roll'];
    const todo = s.delivered.flatMap((done, die): StashMove[] => done ? [] : [{ kind: 'deliver', die }]);
    return todo.length ? todo : ['end-turn'];
  },
  applyMove(s, seat, move, rng) {
    if (this.currentSeat(s) !== seat) throw new Error('Wait for your turn.');
    if (move === 'roll') {
      if (s.delivered) throw new Error('Finish handing out this roll first.');
      const faces = Array.from({ length: Math.min(3, s.cash[seat]!) }, () => FACES[randomInt(rng, FACES.length)]!);
      return { state: startRoll(s, faces), events: [{ kind: 'roll', seat }] };
    }
    if (move === 'end-turn') {
      const state = finishTurn(s);
      return { state, events: [{ kind: status(state).kind === 'won' ? 'win' : 'pass', seat }] };
    }
    if (!move || move.kind !== 'deliver') throw new Error('Choose a die to hand out.');
    const state = deliver(s, move.die);
    return { state, events: [{ kind: 'cash', seat, die: move.die, face: s.last!.faces[move.die] }] };
  },
  onTimeout: s => ({ state: s, events: [] }),
  status,
  chooseMove(s, seat) {
    const move = this.legalMoves(s, seat)[0];
    if (!move) throw new Error('No Stash move available.');
    return move;
  },
};
