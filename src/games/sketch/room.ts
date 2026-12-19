/**
 * Sketch It in a remote room. The drawer draws on their phone; everyone else
 * watches the drawing build up on theirs and types guesses. The server checks
 * every guess, so the word never reaches a guesser's browser until the round
 * ends.
 *
 * Built on the one-screen rules (`rules.ts`), with strokes and a guess feed
 * added. Several players act at once while drawing, so this module uses the
 * engine's optional `canMove` and `turnKey` hooks.
 */
import type { GameEvent, GameRules, Rng, Seat, Transition } from '../../engine/types';
import { BRUSHES, INKS } from './Canvas';
import { COUNTDOWN_MS, matchOver, LEGACY_RACE_ID, LEGACY_RACE_TARGET, POINT_RACE_ID, POINT_RACE_TARGET, ROUND_CHOICES, defaultRounds, canSkipWord, createGame, giveUp, guess, nextRound, skipWord, winners, type SketchState, type Stroke } from './rules';
import { EVERYDAY_ID, MIX_ID, SKETCH_PACKS, isShortPrompt, promptKey, sketchPackId, wordsFor } from './words';

/** One pen stroke, or a piece of a long one. Points are x,y pairs in thousandths of the canvas. */
export interface RoomStroke {
  id: number;
  part: number;
  c: string;
  w: number;
  p: number[];
}

export interface FeedItem {
  seat: Seat;
  /** A wrong guess's text; empty for "got it" and "close". */
  text: string;
  kind: 'wrong' | 'close' | 'correct';
}

export interface SketchRoomState extends SketchState {
  strokes: RoomStroke[];
  feed: FeedItem[];
  skipped: boolean;
  /** For guessers' views: the word's shape ("_ _ _   _ _") while they may not see it. */
  shape?: string;
  /** Drawer-only flag for redacted views without the deck. */
  skipAvailable?: boolean;
  /** Set by the server on a round-end view: this was the last round, so the next step ends the match. Views carry no deck, so a phone cannot work this out itself. */
  last?: boolean;
}

export type SketchRoomMove =
  | { type: 'start' }
  | { type: 'skip' }
  | { type: 'stroke'; s: RoomStroke }
  | { type: 'undo' }
  | { type: 'clear' }
  | { type: 'guess'; text: string }
  | { type: 'giveUp' }
  | { type: 'next' };

export interface SketchRoomOptions {
  pack: string;
  promptHistory?: readonly string[];
  /** 10 or 12; missing means the default for the player count. */
  rounds?: number;
  /** Point Race mode: first player to reach this score wins. */
  targetScore?: number;
}

export const MAX_POINTS = 140;
export const MAX_STROKES = 600;
export const MAX_GUESS = 40;
const FEED_KEEP = 30;
/** Colours older iOS builds still send. Yellow was #f59e0b before it became #facc15. */
export const LEGACY_INK_IDS: readonly string[] = ['#f59e0b'];
const INK_IDS: string[] = [...INKS.map((i) => i.id), ...LEGACY_INK_IDS];
const BRUSH_WIDTHS: number[] = BRUSHES.map((b) => b.width);

/** Custom words stay on one screen. Use the default pack for unsupported room selections. */
export function sketchRoomOptions(variant: string | undefined, promptHistory?: readonly string[], rounds?: string): SketchRoomOptions {
  const pack = sketchPackId(variant);
  const validPack = pack !== undefined && (pack === MIX_ID || SKETCH_PACKS.some((p) => p.id === pack));
  const isRace = rounds === POINT_RACE_ID;
  const isLegacyRace = rounds === LEGACY_RACE_ID;
  const n = Number(rounds);
  return {
    pack: validPack ? pack : EVERYDAY_ID,
    ...(promptHistory ? { promptHistory } : {}),
    ...(isRace ? { targetScore: POINT_RACE_TARGET } : isLegacyRace ? { targetScore: LEGACY_RACE_TARGET } : (ROUND_CHOICES as readonly number[]).includes(n) ? { rounds: n } : {}),
  };
}

/** "Game Boy" → "_ _ _ _   _ _ _" so guessers know the shape of the answer. */
export function blanks(word: string): string {
  return word
    .split(/\s+/)
    .map((w) => [...w].map((ch) => (/[\p{L}\p{N}]/u.test(ch) ? '_' : ch)).join(' '))
    .join('   ');
}

export function toStroke(s: RoomStroke): Stroke {
  const points = [];
  for (let i = 0; i + 1 < s.p.length; i += 2) points.push({ x: s.p[i]! / 1000, y: s.p[i + 1]! / 1000 });
  return { colour: s.c, width: s.w, points };
}

/** Splits a drawn stroke into room strokes small enough to send as moves. */
export function fromStroke(s: Stroke, id: number): RoomStroke[] {
  const flat = s.points.flatMap((pt) => [Math.round(pt.x * 1000), Math.round(pt.y * 1000)]);
  const out: RoomStroke[] = [];
  const step = MAX_POINTS * 2;
  // Each piece repeats the last point of the one before, so the line has no gaps.
  for (let at = 0, part = 0; ; at += step - 2, part++) {
    out.push({ id, part, c: s.colour, w: s.width, p: flat.slice(at, at + step) });
    if (at + step >= flat.length) break;
  }
  return out;
}

function validStroke(s: unknown): s is RoomStroke {
  const r = s as RoomStroke;
  return (
    !!r &&
    Number.isInteger(r.id) && r.id >= 0 && r.id < 1_000_000 &&
    Number.isInteger(r.part) && r.part >= 0 && r.part < 100 &&
    INK_IDS.includes(r.c) &&
    BRUSH_WIDTHS.includes(r.w) &&
    Array.isArray(r.p) && r.p.length >= 2 && r.p.length <= MAX_POINTS * 2 && r.p.length % 2 === 0 &&
    r.p.every((v) => Number.isInteger(v) && v >= 0 && v <= 1000)
  );
}

const order = (a: RoomStroke, b: RoomStroke) => a.id - b.id || a.part - b.part;

/**
 * A room saved before the one-or-two-word rule may still hold long prompts in its deck.
 * Drop them before the next prompt is dealt, and top the deck up from Everyday things
 * (a saved room does not remember its pack) if that leaves too few to finish the match.
 */
export function shortDeck(s: SketchRoomState): SketchRoomState {
  if (s.deck.every(isShortPrompt)) return s;
  const deck = s.deck.filter(isShortPrompt);
  // Every remaining round (a Point Race has up to totalRounds of them) plus one spare per round for skips.
  const remaining = Math.max(0, s.totalRounds - s.round);
  const need = Math.max(deck.length, remaining * 2 + 1);
  if (deck.length < need) {
    const used = new Set([...(s.promptHistory ?? []), promptKey(s.word), ...deck.map(promptKey)]);
    for (const w of wordsFor(EVERYDAY_ID)) {
      if (deck.length >= need) break;
      if (!used.has(promptKey(w))) deck.push(w);
    }
  }
  return { ...s, deck };
}

function newRound(): Pick<SketchRoomState, 'strokes' | 'feed' | 'skipped'> {
  return { strokes: [], feed: [], skipped: false };
}

export const sketchRoomRules: GameRules<SketchRoomState, SketchRoomMove, SketchRoomOptions> = {
  id: 'sketch',
  minPlayers: 2,
  maxPlayers: 4,

  setup(players: number, options: SketchRoomOptions, rng: Rng): SketchRoomState {
    const words = wordsFor(sketchRoomOptions(options.pack).pack);
    const game = createGame(players, words, rng, undefined, options.promptHistory, options.rounds ?? defaultRounds(players), options.targetScore);
    return { ...game, ...newRound() };
  },

  currentSeat(s) {
    return s.phase === 'over' ? null : s.drawer;
  },

  canMove(s, seat) {
    if (s.phase === 'over' || seat < 0 || seat >= s.players) return false;
    // Anyone can move the game on after a round, so nobody waits on the drawer.
    return s.phase === 'drawing' || s.phase === 'roundEnd' || seat === s.drawer;
  },

  turnKey(s) {
    return `${s.round}:${s.phase}`;
  },

  legalMoves(s, seat) {
    if (s.phase === 'reveal' && seat === s.drawer) return s.skipped || !canSkipWord(shortDeck(s)) ? [{ type: 'start' }] : [{ type: 'start' }, { type: 'skip' }];
    if (s.phase === 'drawing') return seat === s.drawer ? [{ type: 'undo' }, { type: 'clear' }, { type: 'giveUp' }] : [{ type: 'guess', text: '' }];
    if (s.phase === 'roundEnd') return [{ type: 'next' }];
    return [];
  },

  applyMove(s, seat, move, _rng, ctx): Transition<SketchRoomState> {
    const now = ctx?.now ?? 0;
    const drawer = seat === s.drawer;
    const bad = (): never => {
      throw new Error('illegal move');
    };
    switch (move?.type) {
      case 'start':
        if (!drawer || s.phase !== 'reveal') bad();
        return { state: { ...s, phase: 'drawing', endsAt: null, startedAt: now + COUNTDOWN_MS }, events: [{ kind: 'start', seat }] };
      case 'skip':
        if (!drawer || s.skipped || !canSkipWord(shortDeck(s))) bad();
        return { state: { ...s, ...skipWord(shortDeck(s)), skipped: true }, events: [] };
      case 'stroke': {
        if (!drawer || s.phase !== 'drawing' || !validStroke(move.s) || s.strokes.length >= MAX_STROKES) bad();
        const st = move.s;
        if (s.strokes.some((x) => x.id === st.id && x.part === st.part)) return { state: s, events: [] };
        const clean: RoomStroke = { id: st.id, part: st.part, c: st.c, w: st.w, p: st.p.slice() };
        return { state: { ...s, strokes: [...s.strokes, clean].sort(order) }, events: [] };
      }
      case 'undo': {
        if (!drawer || s.phase !== 'drawing') bad();
        const last = s.strokes.at(-1)?.id;
        return { state: { ...s, strokes: s.strokes.filter((x) => x.id !== last) }, events: [] };
      }
      case 'clear':
        if (!drawer || s.phase !== 'drawing') bad();
        return { state: { ...s, strokes: [] }, events: [] };
      case 'guess': {
        if (drawer || s.phase !== 'drawing' || s.correct.some((c) => c.seat === seat)) bad();
        const text = typeof move.text === 'string' ? move.text.replace(/\s+/g, ' ').trim().slice(0, MAX_GUESS) : '';
        if (!text) bad();
        const r = guess(s, seat, text, ctx?.now ?? (s.startedAt ?? 0) + 60_000);
        const item: FeedItem = r.result === 'yes' ? { seat, text: '', kind: 'correct' } : r.result === 'close' ? { seat, text: '', kind: 'close' } : { seat, text, kind: 'wrong' };
        const next: SketchRoomState = { ...s, ...r.state, strokes: s.strokes, feed: [...s.feed, item].slice(-FEED_KEEP), skipped: s.skipped };
        const events: GameEvent[] = [{ kind: item.kind, seat }];
        if (next.phase === 'roundEnd') events.push({ kind: 'roundEnd' });
        return { state: next, events };
      }
      case 'giveUp':
        if (!drawer || s.phase !== 'drawing') bad();
        return { state: { ...s, ...giveUp(s), strokes: s.strokes, feed: s.feed, skipped: s.skipped }, events: [{ kind: 'roundEnd' }] };
      case 'next': {
        if (s.phase !== 'roundEnd') bad();
        const n = nextRound(shortDeck(s));
        if (n.phase === 'over') return { state: { ...s, phase: 'over' }, events: [{ kind: 'win' }] };
        return { state: { ...n, ...newRound() }, events: [{ kind: 'round' }] };
      }
      default:
        return bad();
    }
  },

  onTimeout(s, _seat, now) {
    if (s.phase === 'reveal') return { state: { ...s, phase: 'drawing', endsAt: null, startedAt: (now ?? 0) + COUNTDOWN_MS }, events: [{ kind: 'start' }] };
    if (s.phase === 'drawing') return { state: { ...s, phase: 'roundEnd', endsAt: null, ended: 'time' }, events: [{ kind: 'roundEnd' }] };
    if (s.phase === 'roundEnd') {
      const n = nextRound(shortDeck(s));
      if (n.phase === 'over') return { state: { ...s, phase: 'over' }, events: [{ kind: 'win' }] };
      return { state: { ...n, ...newRound() }, events: [{ kind: 'round' }] };
    }
    return { state: s, events: [] };
  },

  status(s) {
    return s.phase === 'over' ? { kind: 'won', winners: winners(s) } : { kind: 'playing' };
  },

  chooseMove() {
    throw new Error('Sketch It is for people only');
  },
};

/**
 * What one seat may see. The upcoming words never leave the server, and the
 * current word reaches only the drawer until the round ends.
 */
export function redactSketch(s: SketchRoomState, seat: Seat | null): SketchRoomState {
  const open = s.phase === 'roundEnd' || s.phase === 'over' || seat === s.drawer;
  const { promptHistory: _history, ...visible } = s;
  return { ...visible, deck: [], word: open ? s.word : '', shape: blanks(s.word), skipAvailable: seat === s.drawer && canSkipWord(s), last: s.phase === 'roundEnd' ? matchOver(s) : undefined };
}
