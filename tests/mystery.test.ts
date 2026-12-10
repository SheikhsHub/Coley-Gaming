import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { ABSTAIN, NOT_VOTED, VOTE_HIDDEN, mysteryRules as R, redactMystery, traitKey, type MysteryMove, type MysteryState } from '../src/games/mystery/rules';
import { CASES, TRAIT_CATS } from '../src/games/mystery/cases';

const play = (s: MysteryState, seat: number, m: MysteryMove, seed = 1) => R.applyMove(s, seat, m, seededRng(seed)).state;
const killerOf = (s: MysteryState) => s.roles.indexOf('killer');

/** Everyone passes / talks / abstains until `phase` changes. */
function runPhase(s: MysteryState, m: (seat: number) => MysteryMove): MysteryState {
  const phase = s.phase;
  for (let i = 0; i < 20 && s.phase === phase; i++) s = play(s, s.turn, m(s.turn));
  return s;
}

describe('murder mystery', () => {
  it('deals one killer, one detective, an accomplice from 7 players, and a unique killer description', () => {
    for (let n = 4; n <= 8; n++) {
      for (let seed = 1; seed < 30; seed++) {
        const s = R.setup(n, {}, seededRng(seed));
        expect(s.roles.filter((r) => r === 'killer')).toHaveLength(1);
        expect(s.roles.filter((r) => r === 'detective')).toHaveLength(1);
        expect(s.roles.filter((r) => r === 'accomplice')).toHaveLength(n >= 7 ? 1 : 0);
        const k = killerOf(s);
        expect(s.traits.filter((t) => traitKey(t) === traitKey(s.traits[k]!))).toHaveLength(1);
        const cards = s.piles.flat();
        // Six genuine trait clues, all true of the killer; an alibi for every innocent.
        const traits = cards.filter((c) => c.kind === 'trait');
        expect(traits).toHaveLength(6);
        expect(traits.every((c) => s.traits[k]![c.cat!] === c.value)).toBe(true);
        expect(cards.filter((c) => c.kind === 'alibi')).toHaveLength(n - 1);
        expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
      }
    }
  });

  it('every case has six places with red herrings, at least eight suspects, weapons and motives', () => {
    for (const c of CASES) {
      expect(c.places).toHaveLength(6);
      expect(c.places.every((p) => p.herrings.length >= 2)).toBe(true);
      expect(c.personas.length).toBeGreaterThanOrEqual(8);
      expect(c.weapons.length).toBeGreaterThanOrEqual(6);
      expect(c.motives.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('search draws evidence into your hand; planting hides a false clue; only the killer team plants', () => {
    let s = R.setup(5, { caseId: 'cookout' }, seededRng(3));
    const k = killerOf(s);
    const first = s.turn;
    const top = s.piles[2]![0]!;
    s = play(s, first, { kind: 'search', place: 2 });
    expect(s.hands[first]).toContainEqual(top);
    // Walk to the killer's turn.
    while (s.turn !== k && s.phase === 'night') s = play(s, s.turn, { kind: 'pass' });
    const truth = s.traits[k]!.shoes;
    expect(() => play(s, k, { kind: 'plant', place: 0, cat: 'shoes', value: truth })).toThrow();
    const lie = TRAIT_CATS[0].values.find((v) => v !== truth)!;
    const planted = play(s, k, { kind: 'plant', place: 0, cat: 'shoes', value: lie });
    const card = planted.piles[0]!.find((c) => c.planted)!;
    expect(card.value).toBe(lie);
    // A witness cannot plant.
    const w = s.roles.findIndex((r) => r === 'witness');
    expect(() => R.applyMove({ ...s, turn: w }, w, { kind: 'plant', place: 0, cat: 'shoes', value: lie }, seededRng(1))).toThrow();
    // In a view the planted flag and planter are gone, and piles are hidden.
    const view = redactMystery(planted, w);
    expect(view.piles.every((p) => p.length === 0)).toBe(true);
    expect(view.pileSizes![0]).toBe(planted.piles[0]!.length);
    expect(view.roles.filter((r) => r !== null)).toEqual([view.roles[w]]);
    expect(JSON.stringify(view).includes('"planted"')).toBe(false);
    // The killer still sees what they planted? Only once found; the killer's team sees each other.
    expect(redactMystery(planted, k).roles.filter((r) => r !== null).length).toBe(1);
  });

  it('the detective lab tells genuine from planted', () => {
    let s = R.setup(4, {}, seededRng(9));
    const d = s.roles.indexOf('detective');
    const fake = { id: 'fakecard', kind: 'trait' as const, text: 'x', place: 0, planted: true };
    s = { ...s, turn: d, hands: s.hands.map((h, i) => (i === d ? [fake] : h)) };
    s = play(s, d, { kind: 'analyze', cardId: 'fakecard' });
    const lab = s.hands[d]!.find((c) => c.kind === 'lab')!;
    expect(lab.genuine).toBe(false);
    expect(lab.text).toMatch(/PLANTED/);
  });

  it('silence at night reveals the victim and their evidence at dawn; votes stay hidden; jailing the killer wins', () => {
    let s = R.setup(6, {}, seededRng(4));
    const k = killerOf(s);
    s = runPhase(s, () => ({ kind: 'pass' })); // night 1
    expect(s.phase).toBe('talk');
    s = runPhase(s, () => ({ kind: 'talk', text: 'not me' }));
    expect(s.board.filter((b) => b.text === 'not me')).toHaveLength(6);
    s = runPhase(s, () => ({ kind: 'vote', target: ABSTAIN }));
    expect(s.phase).toBe('verdict');
    expect(s.verdicts[0]!.accused).toBeNull();
    s = play(s, s.turn, { kind: 'next' });
    expect([s.round, s.phase]).toEqual([2, 'night']);
    // Night 2: killer silences a witness holding a card.
    const victim = s.roles.findIndex((r) => r === 'witness');
    s = { ...s, hands: s.hands.map((h, i) => (i === victim ? [{ id: 'held', kind: 'herring' as const, text: 'a bun', place: 0 }] : h)) };
    expect(() => R.applyMove({ ...s, turn: k }, k, { kind: 'silence', target: k }, seededRng(1))).toThrow();
    s = runPhase(s, (seat) => (seat === k ? { kind: 'silence', target: victim } : { kind: 'pass' }));
    expect(s.standing[victim]).toBe('silenced');
    expect(s.dawn).toEqual({ round: 2, silenced: victim });
    expect(s.board.some((b) => b.lastWords && b.card?.id === 'held')).toBe(true);
    expect(redactMystery(s, k === 0 ? 1 : 0).roles[victim]).toBe('witness');
    s = runPhase(s, () => ({ kind: 'talk' }));
    // First voter accuses the killer; others too.
    const voter = s.turn;
    s = play(s, voter, { kind: 'vote', target: voter === k ? (k + 1) % 6 === victim ? (k + 2) % 6 : (k + 1) % 6 : k });
    const other = s.turn;
    const v = redactMystery(s, other);
    expect(v.votes[voter]).toBe(VOTE_HIDDEN);
    expect(v.votes[other]).toBe(NOT_VOTED);
    s = runPhase(s, (seat) => ({ kind: 'vote', target: seat === k ? ABSTAIN : k }));
    expect(s.winner).toBe('town');
    s = play(s, s.turn, { kind: 'next' });
    expect(R.status(s)).toEqual({ kind: 'won', winners: s.roles.flatMap((r, i) => (r === 'killer' || r === 'accomplice' ? [] : [i])) });
  });

  it('the killer wins when the case goes cold after the last round', () => {
    let s = R.setup(4, {}, seededRng(5));
    for (let r = 0; r < 5; r++) {
      s = runPhase(s, () => ({ kind: 'pass' }));
      s = runPhase(s, () => ({ kind: 'talk' }));
      s = runPhase(s, () => ({ kind: 'vote', target: ABSTAIN }));
      s = play(s, s.turn, { kind: 'next' });
    }
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('killer');
  });

  it('computer players and timeouts always finish a game', () => {
    for (let seed = 1; seed < 15; seed++) {
      let s = R.setup(4 + (seed % 5), {}, seededRng(seed));
      const rng = seededRng(seed * 7);
      for (let i = 0; i < 500 && s.phase !== 'over'; i++) {
        s = i % 5 === 0 ? R.onTimeout(s, s.turn).state : R.applyMove(s, s.turn, R.chooseMove(s, s.turn, 'simple', rng), rng).state;
      }
      expect(s.phase).toBe('over');
      expect(R.status(s).kind).toBe('won');
    }
  });

  it('a player whose name matches a family suspect plays that suspect; family cases have all 13', () => {
    const fam = CASES.filter((c) => c.personas.some((p) => p.name === 'Grandma Yvonne'));
    expect(fam.length).toBe(CASES.length);
    expect(CASES).toHaveLength(10);
    for (const c of fam) expect(c.personas).toHaveLength(13);
    for (let seed = 1; seed < 20; seed++) {
      const s = R.setup(5, { caseId: 'wedding', names: ['Phil', 'Player 2', 'yvonne', 'Dorian', 'Nobody'] }, seededRng(seed));
      const file = CASES.find((c) => c.id === 'wedding')!;
      const who = s.personas.map((i) => file.personas[i]!.name);
      expect(who[0]).toBe('Phil');
      expect(who[2]).toBe('Grandma Yvonne');
      expect(who[3]).toBe('Dorian');
      expect(new Set(s.personas).size).toBe(5);
    }
  });
});
