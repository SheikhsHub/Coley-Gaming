import { describe, expect, it } from 'vitest';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { defaultProfile } from '../src/ui/players';
import type { RoomConfig, RoomResponse } from '../src/online/protocol';
import { applyMove, carryOver, chessRules, colourAllowed, createState, timeLeftMs, type ChessMove, type ChessState } from '../src/games/chess/rules';

const rng = seededRng(1);
const mv = (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n'): ChessMove => ({ kind: 'move', from, to, ...(promotion ? { promotion } : {}) });
const tap: ChessMove = { kind: 'tap' };

/** Plays (and taps) a list of moves, one second apart, from white. */
function play(state: ChessState, moves: [string, string, ('q' | 'r' | 'b' | 'n')?][], at = 0): ChessState {
  let s = state;
  let t = at;
  for (const [from, to, promotion] of moves) {
    t += 1000;
    s = applyMove(s, s.side, mv(from, to, promotion), rng, { now: t }).state;
    if (s.result.kind !== 'playing') break;
    t += 500;
    s = applyMove(s, s.side, tap, rng, { now: t }).state;
  }
  return s;
}
const fresh = (o = {}) => createState(2, { mode: 'race', minutes: 15, ...o }, rng, 0);

describe('Chess rules', () => {
  it('starts with seat 0 on white, equal clocks, and lighter pieces for white', () => {
    const s = fresh();
    expect(s.white).toBe(0);
    expect(s.balances).toEqual([900_000, 900_000]);
    expect(s.colours).toEqual(['white', 'black']);
    expect(chessRules.currentSeat(s)).toBe(0);
  });

  it('keeps the clock running until the mover taps, then passes it', () => {
    let s = fresh();
    s = applyMove(s, 0, mv('e2', 'e4'), rng, { now: 4000 }).state;
    expect(s.phase).toBe('tap');
    expect(chessRules.currentSeat(s)).toBe(0);
    expect(() => applyMove(s, 1, mv('e7', 'e5'), rng, { now: 4500 })).toThrow();
    expect(() => applyMove(s, 0, mv('d2', 'd4'), rng, { now: 5000 })).toThrow();
    expect(timeLeftMs(s, 0, 6000)).toBe(894_000);
    s = applyMove(s, 0, tap, rng, { now: 6000 }).state;
    expect(s.side).toBe(1);
    expect(s.balances[0]).toBe(894_000);
    expect(timeLeftMs(s, 1, 9000)).toBe(897_000);
    expect(chessRules.nextDeadline!(s)).toBe(6000 + 900_000);
  });

  it('rejects a tap before moving and an illegal move', () => {
    const s = fresh();
    expect(() => applyMove(s, 0, tap, rng, { now: 100 })).toThrow();
    expect(() => applyMove(s, 0, mv('e2', 'e5'), rng, { now: 100 })).toThrow();
  });

  it('plays en passant when it is available at once, and not later', () => {
    const base = play(fresh(), [['e2', 'e4'], ['a7', 'a6'], ['e4', 'e5'], ['d7', 'd5']]);
    const result = applyMove(base, base.side, mv('e5', 'd6'), rng, { now: 100_000 });
    expect(result.events.some((e) => e.kind === 'capture' && e.enPassant === true)).toBe(true);
    expect(result.state.fen.split(' ')[0]).toBe('rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR');
    // Waiting a move loses the right.
    const late = play(base, [['h2', 'h3'], ['h7', 'h6']]);
    expect(() => applyMove(late, late.side, mv('e5', 'd6'), rng, { now: 100_000 })).toThrow();
  });

  it('plays black en passant too', () => {
    const s = play(fresh(), [['a2', 'a3'], ['d7', 'd5'], ['a3', 'a4'], ['d5', 'd4'], ['e2', 'e4']]);
    const out = applyMove(s, s.side, mv('d4', 'e3'), rng, { now: 100_000 });
    expect(out.state.fen.split(' ')[0]).toContain('/4p3/');
    expect(out.events.some((e) => e.kind === 'capture' && e.enPassant === true)).toBe(true);
  });

  it('announces a promotion and needs the new piece named', () => {
    const s = { ...fresh(), fen: '8/P6k/8/8/8/8/8/K7 w - - 0 1' };
    expect(() => applyMove(s, 0, mv('a7', 'a8'), rng, { now: 100 })).toThrow();
    const out = applyMove(s, 0, mv('a7', 'a8', 'q'), rng, { now: 100 });
    expect(out.events.find((e) => e.kind === 'promotion')).toMatchObject({ seat: 0, piece: 'q' });
    expect(out.state.fen.startsWith('Q7/')).toBe(true);
  });

  it('Chess Press adds 15 for a move, 30 for a capture and 45 for a promotion', () => {
    const press = fresh({ mode: 'press' });
    expect(press.balances).toEqual([300_000, 300_000]);
    const a = applyMove(press, 0, mv('e2', 'e4'), rng, { now: 1000 }).state;
    expect(a.balances[0]).toBe(300_000 - 1000 + 15_000);
    const cap = { ...press, fen: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2' };
    const b = applyMove(cap, 0, mv('e4', 'd5'), rng, { now: 1000 }).state;
    expect(b.balances[0]).toBe(300_000 - 1000 + 30_000);
    const promo = { ...press, fen: '8/P6k/8/8/8/8/8/K7 w - - 0 1' };
    const c = applyMove(promo, 0, mv('a7', 'a8', 'q'), rng, { now: 1000 }).state;
    expect(c.balances[0]).toBe(300_000 - 1000 + 45_000);
    // Race adds nothing.
    expect(applyMove(fresh(), 0, mv('e2', 'e4'), rng, { now: 1000 }).state.balances[0]).toBe(899_000);
  });

  it('wins by checkmate with no tap needed (fool’s mate)', () => {
    const s = play(fresh(), [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]);
    expect(s.result).toEqual({ kind: 'won', winners: [1] });
    expect(chessRules.currentSeat(s)).toBeNull();
  });

  it('flags the player whose clock runs out, unless the other cannot mate', () => {
    const s = fresh();
    const out = chessRules.onTimeout(s, 0, 999_999_999);
    expect(out.state.result).toEqual({ kind: 'won', winners: [1] });
    const bare = { ...s, fen: '4k3/8/8/8/8/8/8/3BK3 b - - 0 1', side: 1 as const };
    expect(chessRules.onTimeout(bare, 1).state.result).toEqual({ kind: 'draw' });
  });

  it('moving after the clock has run out loses on time', () => {
    const s = fresh();
    const out = applyMove(s, 0, mv('e2', 'e4'), rng, { now: 901_000 });
    expect(out.state.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('uses the room’s remaining time when given (pauses cost nothing)', () => {
    const out = applyMove(fresh(), 0, mv('e2', 'e4'), rng, { now: 600_000, remainingMs: 800_000 });
    expect(out.state.balances[0]).toBe(800_000);
  });

  it('draws when a lone king survives 20 of its moves', () => {
    const base: ChessState = { ...fresh(), fen: '7k/8/8/8/8/8/8/R3K3 b - - 0 40', side: 1, moves: 40 };
    const nineteen = applyMove({ ...base, lone: [0, 19] }, 1, mv('h8', 'g8'), rng, { now: 100 });
    expect(nineteen.state.result).toEqual({ kind: 'draw' });
    expect(nineteen.state.reason).toContain('lone king');
    const eighteen = applyMove({ ...base, lone: [0, 18] }, 1, mv('h8', 'g8'), rng, { now: 100 });
    expect(eighteen.state.result.kind).toBe('playing');
    expect(eighteen.state.lone[1]).toBe(19);
    // A side with more than a king never counts.
    const army = applyMove({ ...base, fen: '7k/8/8/8/8/8/8/R3K3 w - - 0 40', side: 0, lone: [15, 0] }, 0, mv('a1', 'a2'), rng, { now: 100 });
    expect(army.state.lone[0]).toBe(0);
  });

  it('white must hold the lighter colour, and nobody can copy the other colour', () => {
    const s = fresh();
    expect(colourAllowed(s, 0, 'black')).toBe(false); // taken
    expect(colourAllowed(s, 0, 'pink')).toBe(true); // pink is lighter than black
    expect(colourAllowed(s, 1, 'gold')).toBe(true); // gold is darker than white
    expect(colourAllowed({ ...s, colours: ['plum', 'black'] }, 1, 'pink')).toBe(false); // lighter than white's plum
    const picked = applyMove(s, 1, { kind: 'colour', id: 'plum' }, rng).state;
    expect(picked.colours).toEqual(['white', 'plum']);
    expect(() => applyMove(picked, 0, { kind: 'colour', id: 'plum' }, rng)).toThrow();
    const afterMove = play(picked, [['e2', 'e4']]);
    expect(() => applyMove(afterMove, 1, { kind: 'colour', id: 'black' }, rng)).toThrow();
  });

  it('gives the next game to the winner and keeps the lighter colour on white', () => {
    const won = play(fresh(), [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]);
    const next = createState(2, { mode: 'race', previous: carryOver(won) }, rng, 0);
    expect(next.white).toBe(1);
    // Seat 1 (the winner) was black: the colours swap so the first mover still has the lighter pieces.
    expect(next.colours).toEqual(['black', 'white']);
    // After a draw the other player goes first.
    const drawn = createState(2, { previous: { white: 1, winner: null, colours: ['black', 'white'] } }, rng, 0);
    expect(drawn.white).toBe(0);
  });

  it('a computer seat answers and taps its own clock', () => {
    let s = createState(2, { mode: 'race', computers: [false, true] }, rng, 0);
    s = play(s, [['e2', 'e4']]);
    expect(s.side).toBe(1);
    const reply = chessRules.chooseMove(s, 1, 'simple', rng);
    const out = applyMove(s, 1, reply, rng, { now: 10_000 });
    expect(out.state.side).toBe(0);
    expect(out.state.phase).toBe('move');
  });
});

describe('Chess in a room', () => {
  const ok = (r: RoomResponse) => { if (!r.ok) throw new Error(r.error); return r.view; };
  it('plays head to head, taps the clock and gives the rematch to the winner', async () => {
    let t = 1_000_000;
    const svc = createRoomService(memoryStore(), { now: () => t, rng: seededRng(5) });
    const seats: RoomConfig['seats'] = ['remote', 'remote'];
    const config: RoomConfig = { game: 'chess', seats, profiles: [defaultProfile(0), defaultProfile(1)], timerOn: false, variant: 'press', settings: { minutes: '12' } };
    const code = ok(await svc.handle('host', { action: 'create', config, name: 'Host' })).code;
    ok(await svc.handle('guest', { action: 'join', code, name: 'Guest' }));
    ok(await svc.handle('host', { action: 'ready', code, ready: true }));
    ok(await svc.handle('guest', { action: 'ready', code, ready: true }));
    let v = ok(await svc.handle('host', { action: 'start', code }));
    expect(v.config.timerOn).toBe(true);
    expect(v.deadline).toBe(t + 5 * 60_000);
    const send = async (user: string, move: ChessMove) => { t += 1000; return svc.handle(user, { action: 'move', code, version: 0, move }); };
    // Guest cannot move for white.
    expect((await send('guest', mv('e7', 'e5'))).ok).toBe(false);
    for (const [user, m] of [['host', mv('f2', 'f3')], ['host', tap], ['guest', mv('e7', 'e5')], ['guest', tap], ['host', mv('g2', 'g4')], ['host', tap], ['guest', mv('d8', 'h4')]] as const) {
      const r = await send(user, m);
      expect(r.ok, `${user} ${JSON.stringify(m)}`).toBe(true);
    }
    v = ok(await svc.handle('host', { action: 'view', code }));
    expect(v.phase).toBe('over');
    expect(v.status).toEqual({ kind: 'won', winners: [1] });
    v = ok(await svc.handle('host', { action: 'start', code }));
    expect((v.game as ChessState).white).toBe(1);
    expect(v.turnSeat).toBe(1);
    expect((v.game as ChessState).mode).toBe('press');
  });
});
