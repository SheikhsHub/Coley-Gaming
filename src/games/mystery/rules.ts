/**
 * Murder Mystery: a hidden-role deduction game for 4–8 players.
 *
 * Every player is a suspect with public traits (shoes, something they wear,
 * which hand they use). One is secretly the Killer, one the Detective; with
 * seven or more, the Killer has an Accomplice. Everyone else is a Witness.
 *
 * Each round:
 *  - Night (secret, one turn each): search a place for evidence. The Killer
 *    may instead plant fake evidence or, from round 2, silence a player; the
 *    Accomplice may plant; the Detective may instead send one card to the lab
 *    to learn if it is genuine or planted.
 *  - Dawn: a silenced player is revealed, and their evidence goes on the board.
 *  - Talk (one turn each): share a card from your hand and/or make a statement.
 *  - Vote (secret until counted): accuse a player or abstain. The most votes
 *    (no tie, and more than the abstentions) jails that player; their role is
 *    revealed.
 *
 * The town wins by jailing the Killer. The Killer wins if the town is reduced
 * to no more players than the Killer's team, or if the case is still open
 * after the last round.
 *
 * Evidence: genuine trait clues describe the Killer; alibis clear innocent
 * players; red herrings are real but irrelevant; planted clues look exactly
 * like genuine ones. In a remote room, roles, unsearched evidence, other hands
 * and the planted flag never leave the server until the case is closed.
 */
import type { AiLevel, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { CASES, TRAIT_CATS, TRAIT_CLUES, caseById, matchPersonas, type TraitCat } from './cases';

export type Role = 'killer' | 'accomplice' | 'detective' | 'witness';
export type Phase = 'night' | 'talk' | 'vote' | 'verdict' | 'over';
export type Standing = 'in' | 'silenced' | 'jailed';
export type Traits = Record<TraitCat, string>;

export interface Card {
  id: string;
  kind: 'trait' | 'alibi' | 'herring' | 'weapon' | 'lab';
  text: string;
  /** Place index where it was found (null for lab results). */
  place: number | null;
  cat?: TraitCat;
  value?: string;
  /** Server-only until the case closes. */
  planted?: boolean;
  /** Who planted it (server-only, or the planter's own team). */
  by?: Seat;
  /** Lab result: the card tested and whether it is genuine. */
  labOf?: string;
  genuine?: boolean;
}

export interface BoardEntry {
  seat: Seat;
  round: number;
  card?: Card;
  text?: string;
  /** Revealed because the player was silenced. */
  lastWords?: boolean;
}

export interface MysteryState {
  players: number;
  caseId: string;
  scene: number;
  round: number;
  maxRounds: number;
  phase: Phase;
  turn: Seat;
  personas: number[];
  traits: Traits[];
  standing: Standing[];
  /** null in a view = hidden from this seat. */
  roles: (Role | null)[];
  piles: Card[][];
  hands: Card[][];
  /** Sizes, filled in views (where piles and other hands are empty). */
  pileSizes?: number[];
  handSizes?: number[];
  board: BoardEntry[];
  /** Server-only: who the Killer chose tonight. */
  pendingSilence: Seat | null;
  dawn: { round: number; silenced: Seat | null } | null;
  votes: number[];
  verdicts: { round: number; accused: Seat | null; role: Role | null }[];
  /** -1 in a view until the case closes. */
  weapon: number;
  motive: number;
  winner: 'town' | 'killer' | null;
  /** In a view: the seat it was made for. */
  viewer?: Seat | null;
}

export type MysteryMove =
  | { kind: 'search'; place: number }
  | { kind: 'plant'; place: number; cat: TraitCat; value: string }
  | { kind: 'silence'; target: Seat }
  | { kind: 'analyze'; cardId: string }
  | { kind: 'pass' }
  | { kind: 'talk'; cardId?: string; text?: string }
  | { kind: 'vote'; target: number }
  | { kind: 'next' };

export interface MysteryOptions {
  caseId?: string;
  /** Player names, so a player whose name matches a suspect plays that suspect. */
  names?: string[];
}

export const NOT_VOTED = -2;
export const ABSTAIN = -1;
export const VOTE_HIDDEN = -3;
export const MAX_ROUNDS = 5;
export const MAX_STATEMENT = 80;
export const PLACES = 6;
/** First round the Killer may silence: later in small games, so they don’t end too fast. */
export const silenceFrom = (players: number) => (players < 6 ? 3 : 2);

const shuffle = <T>(xs: T[], rng: Rng): T[] => {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};
const pick = <T>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)]!;
const cardId = (rng: Rng) => Math.floor(rng() * 36 ** 8).toString(36).padStart(8, '0');

export const isBad = (r: Role | null) => r === 'killer' || r === 'accomplice';
export const traitKey = (t: Traits) => TRAIT_CATS.map((c) => t[c.id]).join('|');

export function traitClue(value: string, variant: number, placeName: string): string {
  const pair = TRAIT_CLUES[value] ?? ['Something strange in the {place}.', 'Something strange in the {place}.'];
  return pair[variant % 2]!.replace('{place}', placeName.toLowerCase());
}

function setup(players: number, options: MysteryOptions, rng: Rng): MysteryState {
  const file = options.caseId && options.caseId !== 'random' ? caseById(options.caseId) : pick(CASES, rng);
  const seats = shuffle(Array.from({ length: players }, (_, i) => i), rng);
  const roles: Role[] = Array(players).fill('witness');
  roles[seats[0]!] = 'killer';
  roles[seats[1]!] = 'detective';
  if (players >= 7) roles[seats[2]!] = 'accomplice';
  const killer = seats[0]!;

  const randomTraits = (): Traits => Object.fromEntries(TRAIT_CATS.map((c) => [c.id, pick(c.values, rng)])) as Traits;
  const traits = Array.from({ length: players }, randomTraits);
  // The Killer's full description is unique, so the evidence can solve the case.
  for (let i = 0; i < players; i++) {
    while (i !== killer && traitKey(traits[i]!) === traitKey(traits[killer]!)) traits[i] = randomTraits();
  }

  const scene = Math.floor(rng() * PLACES);
  const weapon = Math.floor(rng() * file.weapons.length);
  const motive = Math.floor(rng() * file.motives.length);
  const others = Array.from({ length: PLACES }, (_, i) => i).filter((i) => i !== scene);
  const piles: Card[][] = Array.from({ length: PLACES }, () => []);
  const add = (place: number, c: Omit<Card, 'id' | 'place'>) => piles[place]!.push({ ...c, id: cardId(rng), place });

  // Genuine trait clues: two per trait, one at the scene.
  for (const c of TRAIT_CATS) {
    const value = traits[killer]![c.id];
    [scene, pick(others, rng)].forEach((place, v) => add(place, { kind: 'trait', cat: c.id, value, text: traitClue(value, v, file.places[place]!.name) }));
  }
  // Alibis clear the innocent (the Accomplice was not the one who did it, either).
  const names = Array.from({ length: players }, (_, i) => (typeof options.names?.[i] === 'string' ? options.names[i]! : ''));
  const personas = matchPersonas(file, names, shuffle(file.personas.map((_, i) => i), rng));
  for (let s = 0; s < players; s++) {
    if (s === killer) continue;
    const where = file.places[pick(others, rng)]!.name;
    add(pick(others, rng), { kind: 'alibi', text: `${file.personas[personas[s]!]!.name} was seen at the ${where.toLowerCase()} at the time of death.` });
  }
  // Red herrings everywhere, and the weapon at the scene.
  file.places.forEach((p, place) => p.herrings.forEach((text) => add(place, { kind: 'herring', text })));
  add(scene, { kind: 'weapon', text: `The ${file.weapons[weapon]} — wiped down, but out of place.` });

  return {
    players,
    caseId: file.id,
    scene,
    round: 1,
    maxRounds: MAX_ROUNDS,
    phase: 'night',
    turn: 0,
    personas,
    traits,
    standing: Array(players).fill('in'),
    roles,
    piles: piles.map((p) => shuffle(p, rng)),
    hands: Array.from({ length: players }, () => []),
    board: [],
    pendingSilence: null,
    dawn: null,
    votes: Array(players).fill(NOT_VOTED),
    verdicts: [],
    weapon,
    motive,
    winner: null,
  };
}

const alive = (s: MysteryState) => s.standing.flatMap((st, i) => (st === 'in' ? [i] : []));

/** First seat still in, starting from the round's rotating first seat. */
function firstIn(s: MysteryState): Seat {
  const order = alive(s);
  return order[(s.round - 1) % order.length]!;
}
/** Turn order this round: alive seats, rotated so a different player goes first each round. */
function order(s: MysteryState): Seat[] {
  const a = alive(s);
  const k = (s.round - 1) % a.length;
  return [...a.slice(k), ...a.slice(0, k)];
}
function after(s: MysteryState, seat: Seat): Seat | null {
  const o = order(s);
  const i = o.indexOf(seat);
  return i >= 0 && i + 1 < o.length ? o[i + 1]! : null;
}

/** Killer wins when the town still in is no bigger than the Killer's team still in. */
function killerAhead(s: MysteryState): boolean {
  const a = alive(s);
  const bad = a.filter((i) => isBad(s.roles[i]!)).length;
  return s.roles.some((r, i) => r === 'killer' && s.standing[i] === 'in') && a.length - bad <= bad;
}

function cleanText(text: unknown): string {
  if (typeof text !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_STATEMENT);
}

function endNight(s: MysteryState): Transition<MysteryState> {
  let next = s;
  const silenced = s.pendingSilence;
  if (silenced !== null && s.standing[silenced] === 'in') {
    const standing = s.standing.slice();
    standing[silenced] = 'silenced';
    const lastWords = s.hands[silenced]!.filter((c) => c.kind !== 'lab').map((card) => ({ seat: silenced, round: s.round, card, lastWords: true }));
    const hands = s.hands.slice();
    hands[silenced] = [];
    next = { ...s, standing, hands, board: [...s.board, ...lastWords] };
  }
  next = { ...next, pendingSilence: null, dawn: { round: s.round, silenced: silenced ?? null } };
  if (killerAhead(next)) return { state: { ...next, phase: 'over', winner: 'killer' }, events: [{ kind: 'dawn', seat: silenced ?? undefined }, { kind: 'win', team: 'killer' }] };
  const talk = { ...next, phase: 'talk' as const };
  return { state: { ...talk, turn: firstIn(talk) }, events: [{ kind: 'dawn', seat: silenced ?? undefined }] };
}

function afterNightAction(s: MysteryState, seat: Seat, events: Transition<MysteryState>['events']): Transition<MysteryState> {
  const n = after(s, seat);
  if (n !== null) return { state: { ...s, turn: n }, events };
  const t = endNight(s);
  return { state: t.state, events: [...events, ...t.events] };
}

function count(s: MysteryState): Transition<MysteryState> {
  const tally = new Map<number, number>();
  let abstain = 0;
  for (const v of s.votes) {
    if (v >= 0) tally.set(v, (tally.get(v) ?? 0) + 1);
    else if (v === ABSTAIN) abstain++;
  }
  let accused: Seat | null = null;
  let top = 0;
  let tie = false;
  for (const [seat, n] of tally) {
    if (n > top) [accused, top, tie] = [seat, n, false];
    else if (n === top) tie = true;
  }
  if (tie || top <= abstain) accused = null;
  const standing = s.standing.slice();
  if (accused !== null) standing[accused] = 'jailed';
  const role = accused === null ? null : s.roles[accused]!;
  let next: MysteryState = { ...s, standing, phase: 'verdict', verdicts: [...s.verdicts, { round: s.round, accused, role }] };
  if (role === 'killer') next = { ...next, winner: 'town' };
  else if (killerAhead(next) || s.round >= s.maxRounds) next = { ...next, winner: 'killer' };
  return { state: { ...next, turn: alive(next)[0] ?? 0 }, events: [{ kind: accused === null ? 'hung' : 'jailed', seat: accused ?? undefined, role }] };
}

function applyMove(s: MysteryState, seat: Seat, move: MysteryMove, rng: Rng): Transition<MysteryState> {
  if (s.phase === 'over') throw new Error('case closed');
  if (seat !== s.turn) throw new Error('not your turn');
  const m = (move ?? {}) as Partial<MysteryMove> & Record<string, unknown>;
  const role = s.roles[seat]!;

  if (s.phase === 'night') {
    if (m.kind === 'pass') return afterNightAction(s, seat, [{ kind: 'act', seat }]);
    if (m.kind === 'search') {
      const place = m.place;
      if (typeof place !== 'number' || !Number.isInteger(place) || place < 0 || place >= PLACES) throw new Error('search a place');
      const piles = s.piles.slice();
      const pile = piles[place]!.slice();
      const card = pile.shift();
      piles[place] = pile;
      const hands = s.hands.slice();
      if (card) hands[seat] = [...hands[seat]!, card];
      return afterNightAction({ ...s, piles, hands }, seat, [{ kind: 'act', seat }]);
    }
    if (m.kind === 'plant') {
      if (!isBad(role)) throw new Error('only the killer’s team can plant');
      const { place, cat, value } = m as { place?: unknown; cat?: unknown; value?: unknown };
      const c = TRAIT_CATS.find((x) => x.id === cat);
      const killer = s.roles.indexOf('killer');
      if (typeof place !== 'number' || !Number.isInteger(place) || place < 0 || place >= PLACES) throw new Error('plant in a place');
      if (!c || !(c.values as readonly string[]).includes(value as string) || s.traits[killer]![c.id] === value) throw new Error('plant a false trait');
      const file = caseById(s.caseId);
      const card: Card = { id: cardId(rng), kind: 'trait', cat: c.id, value: value as string, place, planted: true, by: seat, text: traitClue(value as string, Math.floor(rng() * 2), file.places[place]!.name) };
      const piles = s.piles.slice();
      const pile = piles[place]!.slice();
      pile.splice(Math.floor(rng() * (pile.length + 1)), 0, card);
      piles[place] = pile;
      return afterNightAction({ ...s, piles }, seat, [{ kind: 'act', seat }]);
    }
    if (m.kind === 'silence') {
      const target = m.target;
      if (role !== 'killer' || s.round < silenceFrom(s.players)) throw new Error('the killer cannot silence yet');
      if (typeof target !== 'number' || s.standing[target] !== 'in' || target === seat || isBad(s.roles[target]!)) throw new Error('silence another player');
      return afterNightAction({ ...s, pendingSilence: target }, seat, [{ kind: 'act', seat }]);
    }
    if (m.kind === 'analyze') {
      if (role !== 'detective') throw new Error('only the detective');
      const id = m.cardId;
      const card = [...s.hands[seat]!, ...s.board.flatMap((b) => (b.card ? [b.card] : []))].find((c) => c.id === id && c.kind !== 'lab');
      if (!card) throw new Error('analyze one of your cards or one on the board');
      const genuine = !card.planted;
      const short = card.text.length > 60 ? `${card.text.slice(0, 57)}…` : card.text;
      const lab: Card = { id: cardId(rng), kind: 'lab', place: null, labOf: card.id, genuine, text: `Lab result: “${short}” is ${genuine ? 'GENUINE' : 'PLANTED — fake evidence'}.` };
      const hands = s.hands.slice();
      hands[seat] = [...hands[seat]!, lab];
      return afterNightAction({ ...s, hands }, seat, [{ kind: 'act', seat }]);
    }
    throw new Error('choose a night action');
  }

  if (s.phase === 'talk') {
    if (m.kind !== 'talk') throw new Error('share or speak');
    const text = cleanText(m.text);
    const hands = s.hands.slice();
    let card: Card | undefined;
    if (m.cardId !== undefined) {
      card = hands[seat]!.find((c) => c.id === m.cardId);
      if (!card) throw new Error('share a card from your hand');
      hands[seat] = hands[seat]!.filter((c) => c.id !== m.cardId);
    }
    const board = card || text ? [...s.board, { seat, round: s.round, ...(card ? { card } : {}), ...(text ? { text } : {}) }] : s.board;
    const next = { ...s, hands, board };
    const n = after(s, seat);
    if (n !== null) return { state: { ...next, turn: n }, events: [{ kind: card ? 'share' : 'talk', seat }] };
    return { state: { ...next, phase: 'vote', turn: order(s)[0]!, votes: Array(s.players).fill(NOT_VOTED) }, events: [{ kind: card ? 'share' : 'talk', seat }, { kind: 'vote-open' }] };
  }

  if (s.phase === 'vote') {
    const target = m.target;
    if (m.kind !== 'vote' || typeof target !== 'number' || !(target === ABSTAIN || (s.standing[target] === 'in' && target !== seat))) throw new Error('accuse a player or abstain');
    const votes = s.votes.slice();
    votes[seat] = target;
    const next = { ...s, votes };
    const n = after(s, seat);
    if (n !== null) return { state: { ...next, turn: n }, events: [{ kind: 'vote', seat }] };
    return count(next);
  }

  // verdict
  if (m.kind !== 'next') throw new Error('tap Next');
  if (s.winner) return { state: { ...s, phase: 'over' }, events: [{ kind: 'win', team: s.winner }] };
  const night: MysteryState = { ...s, phase: 'night', round: s.round + 1, dawn: null, votes: Array(s.players).fill(NOT_VOTED) };
  return { state: { ...night, turn: firstIn(night) }, events: [{ kind: 'night' }] };
}

function team(s: MysteryState, winner: 'town' | 'killer'): Seat[] {
  return s.roles.flatMap((r, i) => ((winner === 'killer') === isBad(r) ? [i] : []));
}

function chooseMove(s: MysteryState, seat: Seat, _level: AiLevel, rng: Rng): MysteryMove {
  const role = s.roles[seat];
  switch (s.phase) {
    case 'night': {
      if (role === 'killer' && s.round >= silenceFrom(s.players)) {
        const targets = alive(s).filter((i) => i !== seat && !isBad(s.roles[i]!));
        if (targets.length) return { kind: 'silence', target: pick(targets, rng) };
      }
      if (role === 'detective') {
        const tested = new Set(s.hands[seat]!.map((c) => c.labOf));
        const cards = [...s.hands[seat]!, ...s.board.flatMap((b) => (b.card ? [b.card] : []))].filter((c) => c.kind === 'trait' && !tested.has(c.id));
        if (cards.length && rng() < 0.5) return { kind: 'analyze', cardId: pick(cards, rng).id };
      }
      const places = s.piles.flatMap((p, i) => (p.length ? [i] : []));
      return places.length ? { kind: 'search', place: pick(places, rng) } : { kind: 'pass' };
    }
    case 'talk': {
      const share = s.hands[seat]!.find((c) => (isBad(role!) ? c.kind === 'herring' : c.kind === 'trait' || c.kind === 'alibi'));
      return share ? { kind: 'talk', cardId: share.id } : { kind: 'talk' };
    }
    case 'vote': {
      const others = alive(s).filter((i) => i !== seat);
      return { kind: 'vote', target: rng() < 0.3 ? ABSTAIN : pick(others, rng) };
    }
    default:
      return { kind: 'next' };
  }
}

export const mysteryRules: GameRules<MysteryState, MysteryMove, MysteryOptions> = {
  id: 'mystery',
  minPlayers: 4,
  maxPlayers: 8,
  setup,
  currentSeat: (s) => (s.phase === 'over' ? null : s.turn),
  legalMoves(s, seat) {
    if (s.phase === 'over' || seat !== s.turn) return [];
    if (s.phase === 'night') return [...s.piles.flatMap((p, place) => (p.length ? [{ kind: 'search' as const, place }] : [])), { kind: 'pass' }];
    if (s.phase === 'talk') return [{ kind: 'talk' }];
    if (s.phase === 'vote') return [...alive(s).filter((i) => i !== seat).map((target) => ({ kind: 'vote' as const, target })), { kind: 'vote', target: ABSTAIN }];
    return [{ kind: 'next' }];
  },
  applyMove,
  onTimeout(s, seat): Transition<MysteryState> {
    switch (s.phase) {
      case 'night':
        return afterNightAction(s, seat, [{ kind: 'timeout-act', seat }]);
      case 'talk':
        return applyMove(s, seat, { kind: 'talk' }, () => 0);
      case 'vote':
        return applyMove(s, seat, { kind: 'vote', target: ABSTAIN }, () => 0);
      case 'verdict':
        return applyMove(s, seat, { kind: 'next' }, () => 0);
      default:
        return { state: s, events: [] };
    }
  },
  status(s): GameStatus {
    return s.phase === 'over' && s.winner ? { kind: 'won', winners: team(s, s.winner) } : { kind: 'playing' };
  },
  chooseMove,
};

/** Strips server-only details from a card for a view. */
function hideCard(c: Card, keepBy: (by: Seat | undefined) => boolean): Card {
  const { planted, by, ...rest } = c;
  return keepBy(by) ? { ...rest, planted, by } : rest;
}

/** What one seat may see in a remote room. */
export function redactMystery(s: MysteryState, seat: Seat | null): MysteryState {
  if (s.phase === 'over') return { ...s, viewer: seat };
  const myRole = seat === null ? null : s.roles[seat]!;
  const roles = s.roles.map((r, i) => (i === seat || s.standing[i] !== 'in' || (isBad(myRole) && isBad(r)) ? r : null));
  const keepBy = (by: Seat | undefined) => by !== undefined && seat !== null && (by === seat || (isBad(myRole) && isBad(s.roles[by]!)));
  return {
    ...s,
    roles,
    piles: s.piles.map(() => []),
    pileSizes: s.piles.map((p) => p.length),
    hands: s.hands.map((h, i) => (i === seat ? h.map((c) => hideCard(c, keepBy)) : [])),
    handSizes: s.hands.map((h) => h.length),
    board: s.board.map((b) => (b.card ? { ...b, card: hideCard(b.card, keepBy) } : b)),
    pendingSilence: null,
    votes: s.phase === 'vote' ? s.votes.map((v, i) => (i === seat || v === NOT_VOTED ? v : VOTE_HIDDEN)) : s.votes,
    weapon: -1,
    motive: -1,
    viewer: seat,
  };
}
