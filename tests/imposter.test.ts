import { describe, expect, it } from 'vitest';
import {
  ABSTAINED,
  CHARACTERS,
  NOT_VOTED,
  VOTE_HIDDEN,
  givesAway,
  imposterRules as R,
  redactImposter,
  secretFor,
  type ImposterState,
} from '../src/games/imposter/rules';
import { seededRng } from '../src/engine/rng';

const rng = seededRng(7);

function picked(players: number, rounds: 'each' | '3' = 'each'): ImposterState {
  let s = R.setup(players, { pack: 'art', rounds }, rng);
  for (let i = 0; i < players; i++) s = R.applyMove(s, i, { kind: 'pick', character: CHARACTERS[i]!.id }, rng).state;
  return s;
}

/** Plays every clue with a harmless word. */
function allClues(s: ImposterState): ImposterState {
  while (s.phase === 'clue') s = R.applyMove(s, s.turn, { kind: 'clue', text: 'colourful' }, rng).state;
  return s;
}

function voteAll(s: ImposterState, targetFor: (seat: number) => number): ImposterState {
  while (s.phase === 'vote') s = R.applyMove(s, s.turn, { kind: 'vote', target: targetFor(s.turn) }, rng).state;
  return s;
}

describe('imposter rules', () => {
  it('makes everyone the imposter exactly once in a full match', () => {
    const s = R.setup(5, { pack: 'art' }, rng);
    expect(s.plan).toHaveLength(5);
    expect(new Set(s.plan.map((p) => p.imposter)).size).toBe(5);
    for (const p of s.plan) {
      expect(p.choices).toHaveLength(6);
      expect(p.choices).toContain(p.word);
    }
    expect(R.setup(6, { rounds: '3' }, rng).plan).toHaveLength(3);
  });

  it('lets each player pick a different character, in turn', () => {
    let s = R.setup(3, {}, rng);
    expect(s.phase).toBe('pick');
    s = R.applyMove(s, 0, { kind: 'pick', character: 'drip' }, rng).state;
    expect(() => R.applyMove(s, 1, { kind: 'pick', character: 'drip' }, rng)).toThrow();
    expect(() => R.applyMove(s, 2, { kind: 'pick', character: 'moon' }, rng)).toThrow(); // not their turn
    s = R.applyMove(s, 1, { kind: 'pick', character: 'moon' }, rng).state;
    s = R.applyMove(s, 2, { kind: 'pick', character: 'dots' }, rng).state;
    expect(s.characters).toEqual(['drip', 'moon', 'dots']);
    expect(s.phase).toBe('clue');
  });

  it('checks clues: not empty, not the word for the crew, trimmed and capped', () => {
    const s = picked(3);
    const plan = s.plan[0]!;
    const crew = [0, 1, 2].find((i) => i !== plan.imposter)!;
    const at = { ...s, turn: crew };
    expect(() => R.applyMove(at, crew, { kind: 'clue', text: '   ' }, rng)).toThrow();
    expect(() => R.applyMove(at, crew, { kind: 'clue', text: `my ${plan.word.toUpperCase()}!` }, rng)).toThrow();
    const long = R.applyMove(at, crew, { kind: 'clue', text: '  a   very long clue that keeps going and going  ' }, rng).state;
    expect(long.clues[0]!.text.length).toBeLessThanOrEqual(30);
    expect(long.clues[0]!.text).not.toMatch(/\s{2}/);
    // The imposter does not know the word, so their clue is never rejected for it.
    const imp = { ...s, turn: plan.imposter };
    expect(() => R.applyMove(imp, plan.imposter, { kind: 'clue', text: plan.word }, rng)).not.toThrow();
  });

  it('spots clues that give the word away', () => {
    expect(givesAway('paint splatter', 'paint splatter')).toBe(true);
    expect(givesAway('lots of splatters', 'paint splatter')).toBe(true);
    expect(givesAway('messy', 'paint splatter')).toBe(false);
    expect(givesAway('nobody', 'the potato salad nobody trusts')).toBe(false);
  });

  it('takes two clues each with up to five players, one with six or more, then votes', () => {
    let s = picked(4);
    s = allClues(s);
    expect(s.clues).toHaveLength(8);
    expect(s.phase).toBe('vote');
    expect(R.setup(6, {}, rng).cluesPerPlayer).toBe(1);
  });

  it('keeps votes secret from other phones until everyone has voted', () => {
    let s = allClues(picked(4));
    s = R.applyMove(s, s.turn, { kind: 'vote', target: (s.turn + 1) % 4 }, rng).state;
    const voter = (s.turn + 3) % 4;
    const other = redactImposter(s, s.turn);
    expect(other.votes[voter]).toBe(VOTE_HIDDEN);
    expect(redactImposter(s, voter).votes[voter]).toBe((voter + 1) % 4);
    expect(other.votes.filter((v) => v === NOT_VOTED)).toHaveLength(3);
  });

  it('a tie lets the imposter escape (+2)', () => {
    let s = allClues(picked(4));
    const imp = s.plan[0]!.imposter;
    // Seats vote in a ring: everyone gets one vote, a four-way tie.
    s = voteAll(s, (seat) => (seat + 1) % 4);
    expect(s.accused).toBeNull();
    expect(s.outcome).toBe('escaped');
    expect(s.scores[imp]).toBe(2);
    expect(s.revealedWord).toBe(s.plan[0]!.word);
  });

  it('caught imposter guesses: right steals +2, wrong gives everyone else +1', () => {
    const base = allClues(picked(3));
    const imp = base.plan[0]!.imposter;
    const accuse = (s: ImposterState) => voteAll(s, (seat) => (seat === imp ? (imp + 1) % 3 : imp));
    const g = accuse(base);
    expect(g.phase).toBe('guess');
    expect(g.turn).toBe(imp);
    expect(g.revealedImposter).toBe(imp);
    expect(g.choices).toContain(g.plan[0]!.word);
    expect(() => R.applyMove(g, imp, { kind: 'guess', word: 'not a choice' }, rng)).toThrow();

    const stole = R.applyMove(g, imp, { kind: 'guess', word: g.plan[0]!.word }, rng).state;
    expect(stole.outcome).toBe('stole');
    expect(stole.scores[imp]).toBe(2);

    const wrong = g.choices.find((w) => w !== g.plan[0]!.word)!;
    const caught = R.applyMove(g, imp, { kind: 'guess', word: wrong }, rng).state;
    expect(caught.outcome).toBe('caught');
    expect(caught.scores.filter((_, i) => i !== imp)).toEqual([1, 1]);
    expect(caught.scores[imp]).toBe(0);
  });

  it('timeouts: clue skipped, vote abstains, guess counts as wrong, reveal moves on', () => {
    let s = picked(3);
    s = R.onTimeout(s, s.turn).state;
    expect(s.clues[0]!.skipped).toBe(true);
    s = allClues(s);
    s = R.onTimeout(s, s.turn).state;
    expect(s.votes.includes(ABSTAINED)).toBe(true);
    const imp = s.plan[0]!.imposter;
    s = voteAll(s, (seat) => (seat === imp ? (imp + 1) % 3 : imp));
    if (s.phase === 'guess') s = R.onTimeout(s, s.turn).state;
    expect(s.phase).toBe('reveal');
    s = R.onTimeout(s, s.turn).state;
    expect(s.round).toBe(1);
    expect(s.phase).toBe('clue');
  });

  it('plays a whole match to a winner', () => {
    let s = picked(3, '3');
    for (let n = 0; n < 200 && R.status(s).kind === 'playing'; n++) s = R.applyMove(s, s.turn, R.chooseMove(s, s.turn, 'simple', rng), rng).state;
    expect(s.phase).toBe('over');
    expect(s.history).toHaveLength(3);
    const status = R.status(s);
    expect(status.kind).toBe('won');
    const top = Math.max(...s.scores);
    if (status.kind === 'won') expect(status.winners.every((w) => s.scores[w] === top)).toBe(true);
  });

  it('a phone view never holds the plan, and the imposter never gets the word', () => {
    let s = picked(4);
    for (let n = 0; n < 60 && s.phase !== 'over'; n++) {
      const plan = s.plan[s.round]!;
      for (let seat = 0; seat < 4; seat++) {
        const v = redactImposter(s, seat);
        expect(v.plan).toEqual([]);
        expect(secretFor(v, seat)).toEqual(secretFor(s, seat));
        if (seat === plan.imposter && (s.phase === 'clue' || s.phase === 'vote' || s.phase === 'pick')) {
          expect(JSON.stringify(v).includes(JSON.stringify(plan.word))).toBe(false);
        }
        if (s.phase === 'clue' || s.phase === 'vote') expect(v.revealedImposter).toBeNull();
      }
      s = R.applyMove(s, s.turn, R.chooseMove(s, s.turn, 'simple', rng), rng).state;
    }
  });
});
