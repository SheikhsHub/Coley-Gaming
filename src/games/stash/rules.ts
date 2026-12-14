import { randomInt } from '../../engine/rng';
import type { GameRules, GameStatus, Transition } from '../../engine/types';

const FACES = ['L', 'R', 'S', '•', '•', '•'] as const;
export type StashFace = (typeof FACES)[number];
export type StashState = {
  cash: number[];
  pot: number;
  turn: number;
  last: { seat: number; faces: StashFace[] } | null;
};

function status(s: StashState): GameStatus {
  const funded = s.cash.flatMap((amount, seat) => amount ? [seat] : []);
  return funded.length === 1 ? { kind: 'won', winners: funded } : { kind: 'playing' };
}

function nextSeat(cash: number[], seat: number) {
  for (let step = 1; step <= cash.length; step++) {
    const next = (seat + step) % cash.length;
    if (cash[next]! > 0) return next;
  }
  return seat;
}

export function settleRoll(s: StashState, faces: StashFace[]): StashState {
  const { turn } = s;
  if (status(s).kind !== 'playing' || faces.length !== Math.min(3, s.cash[turn]!) || faces.some(face => !FACES.includes(face))) {
    throw new Error('Invalid Stash roll');
  }
  const cash = [...s.cash];
  const left = (turn + cash.length - 1) % cash.length;
  const right = (turn + 1) % cash.length;
  let pot = s.pot;
  for (const face of faces) {
    if (face === '•') continue;
    cash[turn]!--;
    if (face === 'S') pot++;
    else cash[face === 'L' ? left : right]!++;
  }
  return { cash, pot, turn: nextSeat(cash, turn), last: { seat: turn, faces } };
}

export const stashRules: GameRules<StashState, 'roll'> = {
  id: 'stash',
  minPlayers: 3,
  maxPlayers: 8,
  setup: count => ({ cash: Array<number>(count).fill(20), pot: 0, turn: 0, last: null }),
  currentSeat: s => status(s).kind === 'playing' ? s.turn : null,
  legalMoves: (s, seat) => s.turn === seat && status(s).kind === 'playing' ? ['roll'] : [],
  applyMove(s, seat, move, rng): Transition<StashState> {
    if (!this.legalMoves(s, seat).includes(move)) throw new Error('Roll on your turn');
    const faces = Array.from({ length: Math.min(3, s.cash[seat]!) }, () => FACES[randomInt(rng, FACES.length)]!);
    const state = settleRoll(s, faces);
    return { state, events: [{ kind: status(state).kind === 'won' ? 'win' : 'roll', seat }] };
  },
  onTimeout: s => ({ state: { ...s, turn: nextSeat(s.cash, s.turn) }, events: [] }),
  status,
  chooseMove: () => 'roll',
};
