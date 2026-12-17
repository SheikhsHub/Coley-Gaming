/**
 * The three Game Master games in a room: the computer is the Game Master and every player is on
 * their own device. Simulated phones against the in-memory room referee (synthetic users).
 */
import { describe, expect, it } from 'vitest';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import type { RoomConfig, RoomResponse, SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';
import { isSolve, type LbRoomState } from '../src/games/lowbattery/room';
import { isRightAnswer, type MvRoomState } from '../src/games/memoryvault/room';
import { answerOf, type MvCard, type MvPic } from '../src/games/memoryvault/rules';
import { answerMs, type GsRoomState } from '../src/games/grammar/room';
import { openCard } from '../src/games/grammar/judge';
import { GS_QUESTIONS } from '../src/games/grammar/questions';
import { cardOf } from '../src/games/grammar/rules';
import type { GsAnswer } from '../src/games/grammar/judge';
import type { GsQuestion } from '../src/games/grammar/questions';

const ok = (r: RoomResponse): SeatView => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};

async function phones(game: RoomConfig['game'], settings: Record<string, string> = {}, n = 2) {
  let t = 7_000_000;
  const store = memoryStore();
  const svc = createRoomService(store, { now: () => t, rng: seededRng(4) });
  const ids = ['phone-a', 'phone-b', 'phone-c'].slice(0, n);
  const config: RoomConfig = { game, seats: ids.map(() => 'remote'), profiles: ids.map((_, i) => defaultProfile(i)), timerOn: false, settings };
  const v = ok(await svc.handle(ids[0]!, { action: 'create', config, name: 'Tester A' }));
  for (const id of ids.slice(1)) ok(await svc.handle(id, { action: 'join', code: v.code, name: 'Tester' }));
  for (const id of ids) ok(await svc.handle(id, { action: 'ready', code: v.code, ready: true }));
  ok(await svc.handle(ids[0]!, { action: 'start', code: v.code }));
  const code = v.code;
  const view = async (seat = 0) => ok(await svc.handle(ids[seat]!, { action: 'view', code }));
  /** Lets the server clock run past the current deadline (the timer switch is off: the clocks still run). */
  const wait = async () => {
    const cur = await view();
    expect(cur.deadline).not.toBeNull();
    t = Math.max(t, cur.deadline!, cur.resumeAt) + 1;
    return ok(await svc.handle(ids[0]!, { action: 'tick', code }));
  };
  const move = async (seat: number, m: unknown) => {
    const cur = await view(seat);
    return svc.handle(ids[seat]!, { action: 'move', code, version: cur.version, move: m });
  };
  /** The server's own copy, never sent to a phone. */
  const secret = <S = LbRoomState>() => store.rooms.get(code)!.session!.game as S;
  return { svc, view, wait, move, secret };
}

describe('Low Battery room: the computer is the Game Master', () => {
  it('judges a typed solve: letters only, a small slip forgiven on long phrases', () => {
    expect(isSolve('BACK TO THE FUTURE', 'back to the future!')).toBe(true);
    expect(isSolve('BACK TO THE FUTURE', 'bak to the future')).toBe(true);
    expect(isSolve('BACK TO THE FUTURE', 'back to the past')).toBe(false);
    expect(isSolve('NAP TIME', 'nap tim')).toBe(false);
  });

  it('the phrase stays on the server; the clock powers on, letters light up, a buzz and a typed solve score', async () => {
    const r = await phones('lowbattery', { level: 'medium', rounds: '5' });
    let v = await r.view(1);
    const real = r.secret().g.p;
    expect((v.game as LbRoomState).g.p).not.toBe(real);
    expect((v.game as LbRoomState).g.p.replace(/[^A-Z]/g, '')).toBe('');
    expect((v.game as LbRoomState).g.phase).toBe('ready');
    v = await r.wait(); // powers on by itself
    const g = (v.game as LbRoomState).g;
    expect(g.phase).toBe('play');
    // The caller taps a letter that is in the phrase: it lights up for everyone, and they go again.
    const ch = [...real].find((c) => /[B-DF-HJ-NP-TV-Z]/.test(c))!;
    ok(await r.move(g.turn, { kind: 'letter', ch }));
    v = await r.view(1 - g.turn);
    expect((v.game as LbRoomState).g.p).toContain(ch);
    expect((v.game as LbRoomState).g.turn).toBe(g.turn);
    // A player who is not calling may not call a letter, but may buzz.
    expect((await r.move(1 - g.turn, { kind: 'letter', ch: 'Q' })).ok).toBe(false);
    ok(await r.move(1 - g.turn, { kind: 'buzz' }));
    ok(await r.move(1 - g.turn, { kind: 'solve', text: real.toLowerCase() }));
    v = await r.view();
    const after = (v.game as LbRoomState).g;
    expect(after.phase).toBe('solved');
    expect(after.p).toBe(real); // revealed once it is over
    expect(after.scores[1 - g.turn]).toBeGreaterThanOrEqual(200 + 100 * after.bars);
    v = await r.wait(); // the next phrase comes up by itself
    expect((v.game as LbRoomState).g.phase).toBe('ready');
    expect((v.game as LbRoomState).g.r).toBe(1);
  });

  it('a wrong solve loses half and locks the buzzer; a run-out drains a bar and passes the turn', async () => {
    const r = await phones('lowbattery', { level: 'medium' });
    await r.wait();
    let g = ((await r.view()).game as LbRoomState).g;
    const caller = g.turn;
    ok(await r.move(1 - caller, { kind: 'buzz' }));
    ok(await r.move(1 - caller, { kind: 'solve', text: 'definitely not it' }));
    g = ((await r.view()).game as LbRoomState).g;
    expect(g.scores[1 - caller]).toBe(-100);
    expect(g.bars).toBe(6);
    expect(g.locked[1 - caller]).toBe(true);
    expect((await r.move(1 - caller, { kind: 'buzz' })).ok).toBe(false);
    g = ((await r.wait()).game as LbRoomState).g; // the caller lets the 15 seconds run out
    expect(g.bars).toBe(5);
    expect(g.turn).toBe(1 - caller);
  });
});

describe('Low Battery room: vowel floor', () => {
  it('the server refuses a vowel from a player at −100 or below', async () => {
    const r = await phones('lowbattery', { level: 'medium' });
    await r.wait();
    const room = r.secret<LbRoomState>();
    const t = room.g.turn;
    room.g = { ...room.g, scores: room.g.scores.map((v, j) => (j === t ? -150 : v)) };
    expect((await r.move(t, { kind: 'letter', ch: 'E' })).ok).toBe(false);
    expect(r.secret<LbRoomState>().g.called).not.toContain('E');
  });
});

describe('Memory Vault room: the computer is the Game Master', () => {
  const pic = (name: string): MvPic => ['animals', 'x/1', name] as unknown as MvPic;
  const card = (type: MvCard['type'], names: string[], k: number, k2 = 0): MvCard => ({ type, cat: 'animals', pics: names.map(pic), k, k2 });

  it('judges typed names: small typos, a distinctive word, both names for a swap', () => {
    const names = ['SpongeBob SquarePants', 'Squidward Tentacles', 'Mr. Krabs', 'Patrick Star', 'Sandy Cheeks', 'Plankton', 'Gary', 'Pearl', 'Mrs. Puff'];
    expect(isRightAnswer(card('square', names, 1), 'squidward')).toBe(true);
    expect(isRightAnswer(card('square', names, 1), 'Squidwerd Tentacles')).toBe(true);
    expect(isRightAnswer(card('square', names, 1), 'Patrick')).toBe(false);
    expect(isRightAnswer(card('square', names, 2), 'mr krabs')).toBe(true);
    expect(isRightAnswer(card('square', names, 5), 'plankton!')).toBe(true);
    expect(isRightAnswer(card('square', names, 6), 'Garry')).toBe(false); // short names must be exact
    expect(isRightAnswer(card('swap', names, 3, 4), 'Sandy and Patrick')).toBe(true);
    expect(isRightAnswer(card('swap', names, 3, 4), 'Patrick')).toBe(false);
    expect(isRightAnswer(card('swap', names, 3, 4), 'Patrick, Gary')).toBe(false);
  });

  it('the answer never reaches a phone early; the vault opens and closes by itself; a typed answer scores', async () => {
    const r = await phones('memoryvault', { cards: '6', study: '10' });
    let v = await r.view(1);
    let g = (v.game as MvRoomState).g;
    expect(g.phase).toBe('ready');
    expect(g.cur.k).toBe(-1);
    expect(g.cur.perm).toBeUndefined();
    v = await r.wait(); // opens
    expect((v.game as MvRoomState).g.phase).toBe('study');
    expect((v.game as MvRoomState).g.cur.k).toBe(-1);
    expect((v.game as MvRoomState).g.cur.pics).toHaveLength(9);
    v = await r.wait(); // closes
    g = (v.game as MvRoomState).g;
    expect(g.phase).toBe('quiz');
    expect(g.cur.type).toBe('missing');
    expect(g.cur.pics).toEqual([]);
    const cells = (v.game as MvRoomState).cells!;
    expect(cells).toHaveLength(9);
    const real = r.secret<MvRoomState>().g.cur;
    const missing = real.pics[real.k]!;
    // The missing picture is not among the cells a phone gets.
    expect(cells.some((x) => 'pic' in x && x.pic[2] === missing[2])).toBe(false);
    expect(JSON.stringify(v.game)).not.toContain(missing[1]);
    // Answering before buzzing is refused; buzz, then type.
    expect((await r.move(0, { kind: 'answer', text: missing[2] })).ok).toBe(false);
    ok(await r.move(0, { kind: 'buzz' }));
    expect((await r.move(1, { kind: 'buzz' })).ok).toBe(false);
    ok(await r.move(0, { kind: 'answer', text: missing[2].toLowerCase() }));
    v = await r.view(1);
    g = (v.game as MvRoomState).g;
    expect(g.phase).toBe('reveal');
    expect(g.scores).toEqual([200, 0]);
    expect(g.cur.pics).toHaveLength(9); // the whole card comes back at the reveal
    v = await r.wait(); // next card
    expect((v.game as MvRoomState).g.idx).toBe(1);
    expect((v.game as MvRoomState).g.phase).toBe('ready');
  });

  it('a wrong answer loses half and opens a steal; running out of time to answer counts as wrong', async () => {
    const r = await phones('memoryvault', { cards: '6' });
    await r.wait();
    await r.wait();
    ok(await r.move(1, { kind: 'buzz' }));
    ok(await r.move(1, { kind: 'answer', text: 'zzzz nothing' }));
    let g = ((await r.view()).game as MvRoomState).g;
    expect(g.scores).toEqual([0, -100]);
    expect(g.phase).toBe('quiz');
    expect(g.steal).toBe(true);
    expect((await r.move(1, { kind: 'buzz' })).ok).toBe(false);
    ok(await r.move(0, { kind: 'buzz' }));
    g = ((await r.wait()).game as MvRoomState).g; // seat 0 never answers
    expect(g.scores).toEqual([-100, -100]);
    expect(g.phase).toBe('reveal');
    expect(answerOf(g.cur)).toBe(answerOf(r.secret<MvRoomState>().g.cur));
  });
});

/** The right answer to a card, as a phone would send it. */
function rightAnswer(q: GsQuestion): GsAnswer {
  if (q.kind === 'para') return { kind: 'edits', edits: [{ at: q.show!.split(/\s+/).map((_, i) => i), text: q.a }] };
  if (q.t === 'colloc') return { kind: 'pick', i: q.options!.indexOf(q.a) };
  if (q.options) return { kind: 'pick', i: q.options.indexOf(q.wrong!), text: q.a };
  return { kind: 'text', text: q.a };
}

describe('Grammar & Spelling room: the computer is the Game Master', () => {
  it('the answer never reaches a phone before the result; levels and Double Down are each player\'s own', async () => {
    const r = await phones('grammar', { level: 'matched', cards: '10' });
    let v = await r.view(1);
    let rs = v.game as GsRoomState;
    expect(rs.g.phase).toBe('ready');
    expect(rs.g.card).toBe('');
    expect(rs.g.usedAns).toEqual([]);
    expect(rs.q!.a).toBe('');
    const real = cardOf(r.secret<GsRoomState>().g);
    expect(JSON.stringify(rs)).not.toContain(real.id);
    // Each phone sets only its own level; seat 1 doubles down.
    ok(await r.move(0, { kind: 'level', lvl: 1 }));
    ok(await r.move(1, { kind: 'level', lvl: 2 }));
    ok(await r.move(1, { kind: 'power' }));
    rs = (await r.view()).game as GsRoomState;
    expect(rs.g.sideLvl).toEqual([1, 2]);
    expect(rs.g.powerNow).toEqual([false, true]);
    v = await r.wait(); // the question shows by itself
    rs = v.game as GsRoomState;
    expect(rs.g.phase).toBe('live');
    expect(rs.q!.a).toBe('');
    expect(rs.q!.fixes).toBeUndefined();
  });

  it('head start, a judged right answer, and the reveal', async () => {
    const r = await phones('grammar', { level: 'matched', cards: '10' });
    ok(await r.move(0, { kind: 'level', lvl: 1 }));
    ok(await r.move(1, { kind: 'level', lvl: 3 }));
    let rs = (await r.wait()).game as GsRoomState;
    const aim = rs.g.aim!;
    expect(aim).not.toBeNull();
    // During the head start only the aimed player may buzz.
    expect((await r.move(1 - aim, { kind: 'buzz' })).ok).toBe(false);
    rs = (await r.wait()).game as GsRoomState; // GO
    expect(rs.g.hsDone).toBe(true);
    ok(await r.move(1 - aim, { kind: 'buzz' }));
    const q = cardOf(r.secret<GsRoomState>().g);
    ok(await r.move(1 - aim, { kind: 'answer', answer: rightAnswer(q) }));
    rs = (await r.view()).game as GsRoomState;
    expect(rs.g.phase).toBe('result');
    expect(rs.g.scores[1 - aim]).toBe(q.lvl * 200);
    expect(rs.q!.a).toBe(q.a); // revealed
    expect(rs.tried!.verdict.kind).toBe('right');
    rs = (await r.wait()).game as GsRoomState;
    expect(rs.g.phase).toBe('ready');
    expect(rs.g.q).toBe(2);
  });

  it('a wrong answer loses half and opens a steal; running out of answer time counts as wrong', async () => {
    const r = await phones('grammar', { level: '1', cards: '10' });
    await r.wait();
    ok(await r.move(0, { kind: 'buzz' }));
    ok(await r.move(0, { kind: 'answer', answer: { kind: 'text', text: 'zzz' } }));
    let rs = (await r.view()).game as GsRoomState;
    expect(rs.g.phase).toBe('steal');
    const v = cardOf(r.secret<GsRoomState>().g).lvl * 200;
    expect(rs.g.scores[0]).toBe(-v / 2);
    expect((await r.move(0, { kind: 'buzz' })).ok).toBe(false);
    ok(await r.move(1, { kind: 'buzz' }));
    rs = (await r.wait()).game as GsRoomState; // seat 1 never answers
    expect(rs.g.phase).toBe('result');
    expect(rs.g.scores[1]).toBe(-v / 2);
  });

  it('paragraph answer time grows with its length, and a phone shows the same clock as the server', () => {
    for (const q of GS_QUESTIONS.filter((x) => x.kind === 'para')) {
      const ms = answerMs(q);
      expect(ms).toBeGreaterThanOrEqual(90_000);
      expect(ms).toBeLessThanOrEqual(180_000);
      expect(answerMs(openCard(q))).toBe(ms);
    }
  });

  it('a paragraph answered in part scores per mistake found', async () => {
    const r = await phones('grammar', { level: '1', cards: '10' });
    // Put a known paragraph on the table (server copy; synthetic test only).
    const room = r.secret<GsRoomState>();
    room.g = { ...room.g, card: 'tw-gr-073' };
    await r.wait();
    ok(await r.move(0, { kind: 'buzz' }));
    const show = cardOf(room.g).show!.split(/\s+/);
    ok(await r.move(0, { kind: 'answer', answer: { kind: 'edits', edits: [{ at: [show.indexOf('goes')], text: 'went' }] } }));
    const rs = (await r.view()).game as GsRoomState;
    expect(rs.g.phase).toBe('result');
    expect(rs.tried!.verdict).toEqual({ kind: 'partial', found: 1, of: 3 });
    expect(rs.g.scores[0]).toBe(Math.round(200 / 3 / 50) * 50);
  });
});
