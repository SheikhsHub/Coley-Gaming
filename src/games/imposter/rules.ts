/**
 * Imposter: a word game of bluffing, with a modern-art gallery theme.
 *
 * 3–8 players. A match opens with everyone picking a character, one each.
 * Each round every player sees the same secret word except one, the
 * imposter. Players take turns giving a short clue (two passes; one with six
 * or more players), then vote in turn for who they think the imposter is.
 * Votes stay hidden until everyone has voted.
 *
 * Most votes (no tie) accuses that player. Imposter not accused: imposter +2
 * ("escaped"). Imposter accused: they pick the word from six choices; right,
 * imposter +2 ("stole"); wrong, every other player +1 ("caught").
 * The match has one round per player (everyone is the imposter once) or three
 * rounds. Highest score wins; ties share the win.
 *
 * The whole match plan (words, imposters, choices) is made at setup. In a
 * remote room it never leaves the server: views carry only `mine`, this
 * seat's own word and role, plus what has been revealed in play.
 */
import type { AiLevel, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { PACKS, MIX_ID } from '../sketch/words';

export const CHARACTERS = [
  { id: 'cubist', name: 'The Cubist' },
  { id: 'splatter', name: 'Splatter' },
  { id: 'dots', name: 'Pop Dot' },
  { id: 'squiggle', name: 'Neon Squiggle' },
  { id: 'blocks', name: 'Block Party' },
  { id: 'drip', name: 'Drip' },
  { id: 'moon', name: 'Half Moon' },
  { id: 'zigzag', name: 'Zigzag' },
] as const;
export type CharacterId = (typeof CHARACTERS)[number]['id'];

/** Gallery-themed words for the default pack; drawn and described easily. */
export const ART_WORDS = [
  'paintbrush', 'easel', 'museum guard', 'sculpture', 'paint splatter', 'picture frame', 'selfie with a statue',
  'gift shop', 'velvet rope', 'spray paint', 'mural', 'clay pot', 'self-portrait', 'gold frame', 'art class',
  'crayon', 'sketchbook', 'paint palette', 'giant banana sculpture', 'neon sign', 'stained glass', 'mosaic',
  'graffiti wall', 'finger painting', 'watercolour', 'statue', 'gallery opening', 'price tag', 'beret', 'smock',
  'abstract painting', 'pottery wheel', 'chalk drawing', 'comic strip', 'photo booth', 'tattoo', 'origami',
  'glitter', 'disco ball', 'balloon animal',
];

export const ART_ID = 'art';
export const PACK_OPTIONS = [
  { id: ART_ID, label: 'Art gallery' },
  ...PACKS.map((p) => ({ id: p.id, label: p.label })),
  { id: MIX_ID, label: 'Mix of everything' },
];

export function wordPool(packId: string): string[] {
  if (packId === ART_ID) return ART_WORDS;
  if (packId === MIX_ID) return [...new Set([...ART_WORDS, ...PACKS.flatMap((p) => p.words)])];
  return PACKS.find((p) => p.id === packId)?.words ?? ART_WORDS;
}

export interface ImposterOptions {
  pack?: string;
  /** 'each': one round per player; '3': three rounds. */
  rounds?: 'each' | '3';
}

export interface RoundPlan {
  word: string;
  imposter: Seat;
  choices: string[];
}

export type Phase = 'pick' | 'clue' | 'vote' | 'guess' | 'reveal' | 'over';
export type Outcome = 'escaped' | 'stole' | 'caught';

/** Vote values: a seat, or one of these. */
export const NOT_VOTED = -2;
export const ABSTAINED = -1;
/** In a remote view: this seat has voted, but who for stays secret. */
export const VOTE_HIDDEN = -3;

export interface ImposterState {
  players: number;
  /** Server-only in remote play (empty in views). */
  plan: RoundPlan[];
  totalRounds: number;
  round: number;
  phase: Phase;
  turn: Seat;
  characters: (CharacterId | null)[];
  clues: { seat: Seat; text: string; skipped?: boolean }[];
  cluesPerPlayer: number;
  votes: number[];
  /** Who got the most votes this round (null on a tie or no votes). */
  accused: Seat | null;
  /** Public once the imposter is caught or the round ends. */
  revealedImposter: Seat | null;
  /** Public in the guess phase and after. */
  choices: string[];
  /** Public at the end of the round. */
  revealedWord: string | null;
  guess: string | null;
  outcome: Outcome | null;
  scores: number[];
  history: { word: string; imposter: Seat; outcome: Outcome }[];
  /** Only in remote views: this seat's own secret. */
  mine?: { word: string | null; imposter: boolean };
}

export type ImposterMove =
  | { kind: 'pick'; character: CharacterId }
  | { kind: 'clue'; text: string }
  | { kind: 'vote'; target: Seat }
  | { kind: 'guess'; word: string }
  | { kind: 'next' };

export const MAX_CLUE = 30;

function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Lower-case letters and digits only, for comparing words and clues. */
export function normalise(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** A clue as stored: trimmed, single spaces, no control characters, at most MAX_CLUE characters. */
export function cleanClue(text: unknown): string {
  if (typeof text !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_CLUE);
}

/** True if the clue gives the word away (contains it, or one of its main words). */
export function givesAway(clue: string, word: string): boolean {
  const c = ` ${normalise(clue)} `;
  const w = normalise(word);
  if (c.includes(` ${w} `)) return true;
  const keyWords = w.split(' ').filter((x) => x.length >= 4 && !['with', 'nobody', 'trusts', 'full'].includes(x));
  return keyWords.some((k) => c.includes(` ${k} `) || c.includes(` ${k}s `));
}

/** This seat's secret: from the plan on one screen or the server, from `mine` in a remote view. */
export function secretFor(s: ImposterState, seat: Seat): { word: string | null; imposter: boolean } {
  const r = s.plan[s.round];
  if (r) return { word: r.imposter === seat ? null : r.word, imposter: r.imposter === seat };
  return s.mine ?? { word: null, imposter: false };
}

function makePlan(players: number, options: ImposterOptions, rng: Rng): RoundPlan[] {
  const pool = wordPool(options.pack ?? ART_ID);
  const total = options.rounds === '3' ? 3 : players;
  const imposters = shuffle(Array.from({ length: players }, (_, i) => i), rng);
  while (imposters.length < total) imposters.push(Math.floor(rng() * players));
  const words = shuffle(pool, rng);
  return Array.from({ length: total }, (_, i) => {
    const word = words[i % words.length]!;
    const decoys = shuffle(pool.filter((w) => w !== word), rng).slice(0, 5);
    return { word, imposter: imposters[i]!, choices: shuffle([word, ...decoys], rng) };
  });
}

function freshRound(s: ImposterState, round: number): ImposterState {
  return {
    ...s,
    round,
    phase: 'clue',
    turn: round % s.players,
    clues: [],
    votes: Array(s.players).fill(NOT_VOTED),
    accused: null,
    revealedImposter: null,
    choices: [],
    revealedWord: null,
    guess: null,
    outcome: null,
  };
}

function setup(players: number, options: ImposterOptions, rng: Rng): ImposterState {
  const plan = makePlan(players, options, rng);
  return {
    players,
    plan,
    totalRounds: plan.length,
    round: 0,
    phase: 'pick',
    turn: 0,
    characters: Array(players).fill(null),
    clues: [],
    cluesPerPlayer: players >= 6 ? 1 : 2,
    votes: Array(players).fill(NOT_VOTED),
    accused: null,
    revealedImposter: null,
    choices: [],
    revealedWord: null,
    guess: null,
    outcome: null,
    scores: Array(players).fill(0),
    history: [],
  };
}

export function freeCharacters(s: ImposterState): CharacterId[] {
  return CHARACTERS.map((c) => c.id).filter((id) => !s.characters.includes(id));
}

function tally(votes: number[]): Seat | null {
  const counts = new Map<Seat, number>();
  for (const v of votes) if (v >= 0) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: Seat | null = null;
  let top = 0;
  let tie = false;
  for (const [seat, n] of counts) {
    if (n > top) [best, top, tie] = [seat, n, false];
    else if (n === top) tie = true;
  }
  return tie ? null : best;
}

/** Finishes the round with an outcome: reveals word and imposter, scores it. */
function endRound(s: ImposterState, outcome: Outcome, guess: string | null): Transition<ImposterState> {
  const plan = s.plan[s.round]!;
  const scores = s.scores.slice();
  if (outcome === 'caught') scores.forEach((_, i) => i !== plan.imposter && (scores[i] = scores[i]! + 1));
  else scores[plan.imposter] = scores[plan.imposter]! + 2;
  const state: ImposterState = {
    ...s,
    phase: 'reveal',
    turn: 0,
    guess,
    outcome,
    scores,
    revealedImposter: plan.imposter,
    revealedWord: plan.word,
    choices: plan.choices,
    history: [...s.history, { word: plan.word, imposter: plan.imposter, outcome }],
  };
  return { state, events: [{ kind: outcome, seat: plan.imposter }] };
}

function applyMove(s: ImposterState, seat: Seat, move: ImposterMove): Transition<ImposterState> {
  if (s.phase === 'over') throw new Error('match is over');
  if (seat !== s.turn) throw new Error('not your turn');
  const m = move as Partial<ImposterMove> & { kind?: string };

  if (s.phase === 'pick') {
    const character = (m as { character?: unknown }).character;
    if (m.kind !== 'pick' || !freeCharacters(s).includes(character as CharacterId)) throw new Error('pick a free character');
    const characters = s.characters.slice();
    characters[seat] = character as CharacterId;
    const done = seat === s.players - 1;
    const next: ImposterState = { ...s, characters, turn: seat + 1 };
    return { state: done ? freshRound(next, 0) : next, events: [{ kind: done ? 'round' : 'pick', seat }] };
  }

  if (s.phase === 'clue') {
    if (m.kind !== 'clue') throw new Error('give a clue');
    const text = cleanClue((m as { text?: unknown }).text);
    if (!text) throw new Error('clue is empty');
    const plan = s.plan[s.round];
    if (plan && plan.imposter !== seat && givesAway(text, plan.word)) throw new Error('clue gives the word away');
    return addClue(s, seat, text, false);
  }

  if (s.phase === 'vote') {
    const target = (m as { target?: unknown }).target;
    if (m.kind !== 'vote' || typeof target !== 'number' || !Number.isInteger(target) || target < 0 || target >= s.players || target === seat)
      throw new Error('vote for another player');
    return castVote(s, seat, target);
  }

  if (s.phase === 'guess') {
    const word = (m as { word?: unknown }).word;
    if (m.kind !== 'guess' || typeof word !== 'string' || !s.choices.includes(word)) throw new Error('pick one of the choices');
    const plan = s.plan[s.round]!;
    return endRound(s, word === plan.word ? 'stole' : 'caught', word);
  }

  // reveal
  if (m.kind !== 'next') throw new Error('tap Next');
  return nextRound(s);
}

function addClue(s: ImposterState, seat: Seat, text: string, skipped: boolean): Transition<ImposterState> {
  const clues = [...s.clues, skipped ? { seat, text, skipped } : { seat, text }];
  const done = clues.length >= s.players * s.cluesPerPlayer;
  const state: ImposterState = done
    ? { ...s, clues, phase: 'vote', turn: s.round % s.players }
    : { ...s, clues, turn: (seat + 1) % s.players };
  return { state, events: [{ kind: skipped ? 'skip' : 'clue', seat }] };
}

function castVote(s: ImposterState, seat: Seat, target: number): Transition<ImposterState> {
  const votes = s.votes.slice();
  votes[seat] = target;
  const remaining = votes.filter((v) => v === NOT_VOTED).length;
  if (remaining > 0) return { state: { ...s, votes, turn: (seat + 1) % s.players }, events: [{ kind: 'vote', seat }] };
  const accused = tally(votes);
  const plan = s.plan[s.round]!;
  const counted: ImposterState = { ...s, votes, accused };
  if (accused !== plan.imposter) return endRound(counted, 'escaped', null);
  return {
    state: { ...counted, phase: 'guess', turn: plan.imposter, revealedImposter: plan.imposter, choices: plan.choices },
    events: [{ kind: 'unmasked', seat: plan.imposter }],
  };
}

function nextRound(s: ImposterState): Transition<ImposterState> {
  if (s.round + 1 >= s.totalRounds) {
    const winners = winnersOf(s.scores);
    return { state: { ...s, phase: 'over' }, events: [{ kind: 'win', winners }] };
  }
  return { state: freshRound(s, s.round + 1), events: [{ kind: 'round' }] };
}

function winnersOf(scores: number[]): Seat[] {
  const top = Math.max(...scores);
  return scores.flatMap((x, i) => (x === top ? [i] : []));
}

/** A clue the computer can give: generic, and never the word itself. */
const SAFE_CLUES = ['fun', 'colourful', 'everyday', 'classic', 'family', 'outside', 'small', 'loud'];

function chooseMove(s: ImposterState, seat: Seat, _level: AiLevel, rng: Rng): ImposterMove {
  switch (s.phase) {
    case 'pick':
      return { kind: 'pick', character: freeCharacters(s)[0]! };
    case 'clue': {
      const plan = s.plan[s.round];
      const ok = SAFE_CLUES.filter((c) => !plan || !givesAway(c, plan.word));
      return { kind: 'clue', text: ok[Math.floor(rng() * ok.length)] ?? 'hmm' };
    }
    case 'vote': {
      const others = Array.from({ length: s.players }, (_, i) => i).filter((i) => i !== seat);
      return { kind: 'vote', target: others[Math.floor(rng() * others.length)]! };
    }
    case 'guess':
      return { kind: 'guess', word: s.choices[Math.floor(rng() * s.choices.length)]! };
    default:
      return { kind: 'next' };
  }
}

export const imposterRules: GameRules<ImposterState, ImposterMove, ImposterOptions> = {
  id: 'imposter',
  minPlayers: 3,
  maxPlayers: 8,
  setup,
  currentSeat: (s) => (s.phase === 'over' ? null : s.turn),
  legalMoves(s, seat) {
    if (s.phase === 'over' || seat !== s.turn) return [];
    if (s.phase === 'pick') return freeCharacters(s).map((character) => ({ kind: 'pick', character }));
    if (s.phase === 'vote') return Array.from({ length: s.players }, (_, i) => i).filter((i) => i !== seat).map((target) => ({ kind: 'vote', target }));
    if (s.phase === 'guess') return s.choices.map((word) => ({ kind: 'guess', word }));
    if (s.phase === 'reveal') return [{ kind: 'next' }];
    // Clues are free text; this one is always allowed.
    return [{ kind: 'clue', text: 'pass' }];
  },
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout(s, seat): Transition<ImposterState> {
    switch (s.phase) {
      case 'pick':
        return applyMove(s, seat, { kind: 'pick', character: freeCharacters(s)[0]! });
      case 'clue':
        return addClue(s, seat, 'ran out of time', true);
      case 'vote':
        return castVote(s, seat, ABSTAINED);
      case 'guess':
        return endRound(s, 'caught', null);
      case 'reveal':
        return nextRound(s);
      default:
        return { state: s, events: [] };
    }
  },
  status(s): GameStatus {
    return s.phase === 'over' ? { kind: 'won', winners: winnersOf(s.scores) } : { kind: 'playing' };
  },
  chooseMove,
};

/** What one seat may see in a remote room. */
export function redactImposter(s: ImposterState, seat: Seat | null): ImposterState {
  const over = s.phase === 'over';
  return {
    ...s,
    plan: over ? s.plan : [],
    mine: seat === null ? { word: null, imposter: false } : secretFor(s, seat),
    votes: s.phase === 'vote' ? s.votes.map((v, i) => (i === seat || v === NOT_VOTED ? v : VOTE_HIDDEN)) : s.votes,
  };
}
