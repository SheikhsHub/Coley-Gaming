import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, TurnTimer, seatStyle, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { CardBack, CardFace } from './Cards';
import { isTableSeat } from '../../online/protocol';
import {
  allowedBids,
  explainTrick,
  cardName,
  countBooks,
  legalCards,
  planCard,
  ruleNow,
  spadesRules,
  teamOf,
  type Card,
  type HandResult,
  type SpadesSettings,
  type SpadesState,
} from './rules';

function soundFor(e: GameEvent): SoundName | null {
  if (e.kind === 'play') return e.cut ? 'capture' : 'move';
  if (e.kind === 'trick') return null;
  if (e.kind === 'win') return 'win';
  return null;
}

/** Where a seat sits on screen, seen from `viewer`: 0 bottom, 1 left, 2 top, 3 right. */
const spot = (seat: Seat, viewer: Seat) => (seat - viewer + 4) % 4;
const SPOT = ['bottom', 'left', 'top', 'right'] as const;

export function teamName(profiles: PlayerProfile[], team: number): string {
  return `${profiles[team]!.name} & ${profiles[team + 2]!.name}`;
}

export function bidText(s: SpadesState, seat: Seat): string {
  const b = s.bids[seat];
  if (!b) return s.phase === 'bidding' ? (s.turn === seat ? 'bidding…' : '') : '';
  return b.nil ? (b.blind ? 'Blind nil' : 'Nil') : `Bid ${b.n}`;
}

/** A finished hand's score, written out like a worked example. */
export function HandSummary({ r, profiles }: { r: HandResult; profiles: PlayerProfile[] }) {
  return (
    <div className="sp-summary">
      {[0, 1].map((t) => (
        <section key={t} className={`sp-sum-team t${t}`}>
          <h3>{teamName(profiles, t)}</h3>
          <p className="sp-sum-books">
            {[t, t + 2].map((p) => `${profiles[p]!.name}: ${r.bids[p]!.nil ? (r.bids[p]!.blind ? 'blind nil' : 'nil') : `bid ${r.bids[p]!.n}`}, took ${r.books[p]}`).join(' · ')}
          </p>
          <ul>
            {r.lines[t]!.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
          <p className="sp-sum-total">
            This hand: <b>{r.points[t]! >= 0 ? '+' : ''}{r.points[t]}</b> → score <b>{r.scores[t]}</b> · bags {r.bags[t]}
          </p>
        </section>
      ))}
    </div>
  );
}

const TIPS_KEY = 'coley-gaming.spades-tips';
function readTips(): boolean {
  try {
    return localStorage.getItem(TIPS_KEY) === '1'; // off until a player turns it on: the table stays clean
  } catch {
    return false;
  }
}

export function SpadesScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  settings,
  onExit,
  online,
  coach = false,
  seed,
  guided,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  settings: Partial<SpadesSettings>;
  onExit: () => void;
  /** Remote room: the server referees and this device is one seat. */
  online?: OnlineHandle;
  coach?: boolean;
  seed?: number;
  /** Tutorial mode: every trick waits for Next with an explanation; the first hand's score goes to `onHandDone`. */
  guided?: { onHandDone: (r: HandResult) => void };
}) {
  const [pause, setPause] = useState<'trick' | 'hand' | null>(null);
  // The guided hand is dealt by East so you bid first.
  const config = useMemo(() => ({ seats, options: { settings, seed, dealer: guided ? 3 : undefined }, timerOn, turnSeconds, soundFor }), [seats, settings, seed, guided, timerOn, turnSeconds]);
  const game = useGame(spadesRules, config, pause !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  // Hands stay private: online each phone shows only its own hand, and a shared
  // table screen shows none. On one device only solo practice is allowed; Setup
  // sends two or more people to a room, and this refuses to deal if not.
  const table = !!online && isTableSeat(online.mySeat);
  const sharedDevice = !online && humans.length > 1;
  const viewer: Seat = online ? (table ? 0 : online.mySeat) : (humans[0] ?? 0);

  // Pause briefly on every finished trick, and on the score after each hand.
  const handsSeen = useRef(s.history.length);
  useEffect(() => {
    const ev = game.session.lastEvents;
    if (ev.some((e) => e.kind === 'hand') && s.history.length > handsSeen.current) {
      handsSeen.current = s.history.length;
      if (guided) guided.onHandDone(s.history[s.history.length - 1]!);
      else if (!over) {
        setPause('hand');
        // Online the next hand starts on the server's schedule; the summary closes itself.
        if (online) {
          const id = setTimeout(() => setPause((p) => (p === 'hand' ? null : p)), 7500);
          return () => clearTimeout(id);
        }
      }
      return;
    }
    if (ev.some((e) => e.kind === 'trick') && guided) {
      setPause('trick');
      return;
    }
    if (ev.some((e) => e.kind === 'trick')) {
      setPause('trick');
      const id = setTimeout(() => setPause((p) => (p === 'trick' ? null : p)), 1400);
      return () => clearTimeout(id);
    }
  }, [game.session.lastEvents, s.history.length, over]);

  // Tips: the coach panel in any game, per device; on until the player turns it off.
  const [tips, setTipsState] = useState(() => readTips());
  const setTips = (on: boolean) => {
    setTipsState(on);
    try {
      localStorage.setItem(TIPS_KEY, on ? '1' : '0');
    } catch {
      /* private mode */
    }
  };
  const showCoach = coach || !!guided || tips;

  const [selected, setSelected] = useState<Card | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [showHand, setShowHand] = useState(true);
  useEffect(() => {
    setSelected(null);
    setWhy(null);
  }, [s.turn, s.played.length, s.phase]);
  useEffect(() => setShowHand(true), [s.handNo, viewer]);

  const myTurn = !table && game.isHumanTurn && game.seat === viewer && !pause;
  const legal = myTurn && s.phase === 'playing' ? legalCards(s, viewer) : [];
  const hand = s.hands[viewer]!;
  const trickShown = pause === 'trick' && s.lastTrick ? s.lastTrick.cards : s.trick;
  const trickWinnerSeat = pause === 'trick' ? s.lastTrick?.winner : undefined;
  const lastHand = s.history[s.history.length - 1];

  const play = (card: Card) => {
    if (!legal.includes(card)) return;
    if (selected !== card) {
      setSelected(card);
      return;
    }
    game.humanMove(viewer, { kind: 'play', card });
  };

  const seatBox = (seat: Seat) => (
    <div key={seat} className={`sp-seat ${SPOT[spot(seat, viewer)]} ${game.seat === seat && !over ? 'active' : ''} t${teamOf(seat)}`} style={seatStyle(profiles[seat]!)}>
      <span className="seat-badge small">
        <Icon id={profiles[seat]!.icon} size={18} />
      </span>
      <span className="sp-seat-text">
        <b>{profiles[seat]!.name}</b>
        <span>
          {bidText(s, seat)}
          {s.phase === 'playing' ? ` · ${s.books[seat]} book${s.books[seat] === 1 ? '' : 's'}` : ''}
        </span>
        {game.seat === seat && !over && <TurnTag text={turnLabel(seat, seats, online?.mySeat)} />}
      </span>
      {(table || spot(seat, viewer) !== 0) && (
        <span className="sp-backs" aria-label={`${s.hands[seat]!.length} cards`}>
          <CardBack />
          <span className="sp-count">{s.hands[seat]!.length}</span>
        </span>
      )}
    </div>
  );

  const allowed = s.phase === 'bidding' && myTurn ? allowedBids(s, viewer) : null;

  if (sharedDevice)
    return (
      <main className="play theme-spades sp-play">
        <div className="play-bar">
          <button className="ghost" onClick={onExit}>
            ← Games
          </button>
          <h1>Spades</h1>
        </div>
        <section className="sk-card sp-private">
          <h2>Each player needs their own phone</h2>
          <p>Spades hands are secret, so two or more people can’t share one screen. Create a room instead: everyone joins on their own phone, and a TV or tablet can join as the table screen.</p>
          <button className="primary" onClick={onExit}>
            Back
          </button>
        </section>
      </main>
    );

  return (
    <main className="play theme-spades sp-play">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← {coach ? 'Back' : 'Games'}
        </button>
        <h1>{coach ? 'Practice game' : table ? 'Spades · table' : 'Spades'}</h1>
        {!coach && !guided && !table && (
          <button className={`chip tips-toggle ${tips ? 'on' : ''}`} aria-pressed={tips} aria-label={tips ? 'Tips on' : 'Tips off'} onClick={() => setTips(!tips)}>
            💡 Tips
          </button>
        )}
      </div>

      <div className="sp-scoreboard">
        {[0, 1].map((t) => (
          <div key={t} className={`sp-team t${t}`}>
            <span className="sp-team-name">{teamName(profiles, t)}</span>
            <span className="sp-team-score">{s.scores[t]}</span>
            <span className="sp-team-sub">
              bags {s.bags[t]} · {s.phase === 'playing' ? `${s.books[t]! + s.books[t + 2]!} books` : 'bidding'}
            </span>
          </div>
        ))}
        <div className="sp-meta">
          Hand {s.handNo} · to {s.settings.target}
          {s.spadesBroken ? ' · ♠ broken' : ''}
        </div>
      </div>
      <TurnTimer remaining={pause ? null : game.remaining} total={turnSeconds * 1000} />

      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">
          {teamName(profiles, 0)} {s.scores[0]} · {teamName(profiles, 1)} {s.scores[1]}
        </p>
        {lastHand && <HandSummary r={lastHand} profiles={profiles} />}
      </ResultPanel>

      <div className="sp-table">
        {[0, 1, 2, 3].map(seatBox)}
        <div className="sp-trick" aria-live="polite">
          {trickShown.map((t) => (
            <CardFace key={t.card} card={t.card} className={`from-${SPOT[spot(t.seat, viewer)]} ${trickWinnerSeat === t.seat ? 'won' : ''}`} />
          ))}
          {pause === 'trick' && s.lastTrick && !guided && (
            <span className="sp-trick-note">{profiles[s.lastTrick.winner]!.name} wins the book</span>
          )}
        </div>
      </div>

      {guided && pause === 'trick' && s.lastTrick && (
        <section className="coach" aria-live="polite">
          <h2>Book {s.played.length / 4 || 13}</h2>
          <p>{explainTrick(s.lastTrick, profiles.map((p) => p.name))}</p>
          <button className="primary" onClick={() => setPause(null)}>
            Next
          </button>
        </section>
      )}

      {pause === 'hand' && lastHand && (
        <section className="sk-card sp-hand-over">
          <h2>Hand {lastHand.handNo} scored</h2>
          <HandSummary r={lastHand} profiles={profiles} />
          <button className="primary" onClick={() => setPause(null)}>
            Deal the next hand
          </button>
        </section>
      )}

      {!over && pause !== 'hand' && (
        <>
          <p className="turn-line">
            {game.seat === null
              ? ''
              : myTurn
                ? s.phase === 'bidding'
                  ? 'Your bid'
                  : selected
                    ? `Tap ${cardName(selected)} again to play it`
                    : 'Your turn — tap a card'
                : game.seat === viewer && !table
                  ? 'Your turn is next…'
                  : `${profiles[game.seat]!.name} is ${s.phase === 'bidding' ? 'bidding' : 'playing'}…`}
          </p>

          {showCoach && myTurn && showHand && (
            <section className="coach small" aria-live="polite">
              <h2>{coach || guided ? 'Coach' : 'Tip'}</h2>
              <p>{ruleNow(s, viewer)}</p>
              {s.phase === 'bidding' && (
                <p className="sp-why">
                  Count your books: {countBooks(hand).lines.join('; ')}. That is about {Math.round(countBooks(hand).estimate)}. Bid what you expect to win — your partner adds theirs.
                </p>
              )}
              {why && <p className="sp-why">{why}</p>}
              {s.phase === 'playing' && (
                <button
                  className="sk-btn"
                  onClick={() => {
                    const p = planCard(s, viewer);
                    setSelected(p.card);
                    setWhy(`Try ${cardName(p.card)}. ${p.why}`);
                  }}
                >
                  Suggest a card
                </button>
              )}
            </section>
          )}

          {allowed && (
            <section className="sp-bids">
              {!showHand ? null : (
                <div className="sp-bid-grid" role="group" aria-label="Bid">
                  {allowed.nil && (
                    <button className="chip wide" onClick={() => game.humanMove(viewer, { kind: 'bid', n: 0 })}>
                      Nil
                    </button>
                  )}
                  {allowed.numbers.map((n) => (
                    <button key={n} className="chip" onClick={() => game.humanMove(viewer, { kind: 'bid', n })}>
                      {n}
                    </button>
                  ))}
                </div>
              )}
              {allowed.blindNil && (
                <p className="sp-blind">
                  {showHand ? (
                    <button className="sk-btn" onClick={() => setShowHand(false)}>
                      Hide my cards to bid Blind Nil (±200)
                    </button>
                  ) : (
                    <>
                      <button className="primary" onClick={() => game.humanMove(viewer, { kind: 'bid', n: 0, blind: true })}>
                        Bid Blind Nil
                      </button>
                      <button className="secondary" onClick={() => setShowHand(true)}>
                        Show my cards
                      </button>
                    </>
                  )}
                </p>
              )}
            </section>
          )}
        </>
      )}

      {table && <p className="note sp-table-note">Table screen · everyone’s cards stay on their own phones</p>}
      {!table && (
        <div className={`sp-hand ${showHand ? '' : 'hidden'}`} role="group" aria-label="Your hand" style={{ '--n': hand.length } as CSSProperties}>
          {hand.map((c, i) =>
            showHand ? (
              <button
                key={c}
                className={`sp-hand-card ${legal.includes(c) ? 'legal' : myTurn && s.phase === 'playing' ? 'dim' : ''} ${selected === c ? 'up' : ''}`}
                style={{ zIndex: i }}
                onClick={() => play(c)}
                disabled={!myTurn || s.phase !== 'playing'}
                aria-label={`${cardName(c)}${legal.includes(c) ? '' : myTurn && s.phase === 'playing' ? ' (not allowed now)' : ''}`}
              >
                <CardFace card={c} />
              </button>
            ) : (
              <span key={c} className="sp-hand-card">
                <CardBack small={false} />
              </span>
            ),
          )}
        </div>
      )}
    </main>
  );
}
