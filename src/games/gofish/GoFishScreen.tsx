import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, TurnTimer, seatStyle, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { CardBack, CardFace } from '../spades/Cards';
import { goFishRules, legalMoves, rankName, rankOf, type Ask } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'give':
    case 'lucky':
      return 'capture';
    case 'fish':
      return 'move';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

function describe(a: Ask, names: string[]): string {
  const asked = `${names[a.seat]} asked ${names[a.target]} for ${rankName(a.rank)}`;
  if (a.got > 0) return `${asked} and got ${a.got === 1 ? 'one' : a.got}.`;
  return a.lucky ? `${asked}. Go fish! Caught one from the pond.` : `${asked}. Go fish!`;
}

export function GoFishScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
}) {
  const [curtainFor, setCurtainFor] = useState<Seat | null>(null);
  const config = useMemo(() => ({ seats, options: {}, timerOn, turnSeconds, soundFor }), [seats, timerOn, turnSeconds]);
  const game = useGame(goFishRules, config, curtainFor !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const names = profiles.map((p) => p.name);
  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  // Several people on one screen take turns behind a pass-the-device curtain.
  const shared = !online && humans.length > 1;
  const [viewer, setViewer] = useState<Seat>(online ? online.mySeat : (humans[0] ?? 0));
  const lastViewer = useRef<Seat | null>(shared ? null : viewer);
  useEffect(() => {
    if (online || !game.isHumanTurn || game.seat === null) return;
    if (game.seat !== lastViewer.current) {
      if (shared) setCurtainFor(game.seat);
      else setViewer(game.seat);
      if (!shared) lastViewer.current = game.seat;
    }
  }, [game.isHumanTurn, game.seat, shared, online]);

  const myTurn = game.isHumanTurn && game.seat === viewer && curtainFor === null;
  const moves = myTurn ? legalMoves(s, viewer) : [];
  const [rank, setRank] = useState<string | null>(null);
  useEffect(() => setRank(null), [s.turn, viewer]);
  const targets = rank ? moves.filter((m) => m.rank === rank).map((m) => m.target) : [];

  // The hand, grouped by rank so asking is one tap per rank.
  const hand = s.hands[viewer] ?? [];
  const groups: { rank: string; cards: string[] }[] = [];
  for (const c of hand) {
    const g = groups[groups.length - 1];
    if (g && g.rank === rankOf(c)) g.cards.push(c);
    else groups.push({ rank: rankOf(c), cards: [c] });
  }
  const recent = s.log.slice(-3).reverse();
  const hideHand = curtainFor !== null || (shared && lastViewer.current === null);

  return (
    <main className="play theme-gofish">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Go Fish</h1>
      </div>
      <ul className="gf-seats">
        {profiles.map((p, i) => {
          const canAsk = targets.includes(i);
          return (
            <li key={i}>
              <button
                className={`gf-seat ${game.seat === i && !over ? 'active' : ''} ${canAsk ? 'can' : ''} ${i === viewer ? 'me' : ''}`}
                style={seatStyle(p)}
                disabled={!canAsk}
                onClick={() => {
                  if (!rank) return;
                  setRank(null);
                  game.humanMove(viewer, { target: i, rank });
                }}
                aria-label={canAsk ? `Ask ${p.name} for ${rankName(rank!)}` : `${p.name}: ${s.hands[i]!.length} cards, ${s.books[i]!.length} books`}
              >
                <span className="seat-badge small">
                  <Icon id={p.icon} size={20} />
                </span>
                <span className="gf-seat-text">
                  <span className="chip-name">{canAsk ? `Ask ${p.name}` : p.name}</span>
                  <span className="chip-sub">
                    {s.hands[i]!.length} cards · {s.books[i]!.length} {s.books[i]!.length === 1 ? 'book' : 'books'}
                  </span>
                  {game.seat === i && !over && <TurnTag text={turnLabel(i, seats, online?.mySeat)} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Game over'
          : curtainFor !== null
            ? `Pass the device to ${names[curtainFor]}`
            : myTurn
              ? rank
                ? `Now tap who to ask for ${rankName(rank)}`
                : `${names[viewer]}, tap a card to choose what to ask for`
              : game.isHumanTurn
                ? `${names[game.seat!]}'s turn`
                : `${names[game.seat!]} is thinking…`}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.books[i]!.length}`).join(' · ')} books</p>
      </ResultPanel>

      {!over && s.log.length > 0 && (() => {
        const a = s.log[s.log.length - 1]!;
        return (
          <p key={s.log.length} className={`gf-splash ${a.got > 0 ? 'got' : 'fish'}`} aria-hidden="true">
            {a.got > 0 ? `${names[a.target]} hands over ${a.got === 1 ? 'one' : a.got}!` : a.lucky ? 'Go fish… and it’s a match!' : 'Go fish!'}
          </p>
        );
      })()}
      <section className="gf-pond" aria-label={`${s.pond.length} cards in the pond`}>
        <span className="gf-pond-pile">
          <CardBack small={false} />
          <span className="sp-count">{s.pond.length}</span>
        </span>
        <ul className="gf-log" aria-live="polite">
          {recent.length === 0 ? <li>No one has asked yet.</li> : recent.map((a, k) => <li key={s.log.length - k}>{describe(a, names)}</li>)}
        </ul>
      </section>

      {curtainFor !== null && (
        <section className="sk-card sp-curtain">
          <h2>Pass the device to {names[curtainFor]}</h2>
          <p>Everyone else, look away from the screen.</p>
          <button
            className="primary"
            onClick={() => {
              setViewer(curtainFor);
              lastViewer.current = curtainFor;
              setCurtainFor(null);
            }}
          >
            I'm {names[curtainFor]} — show my cards
          </button>
        </section>
      )}

      {!hideHand && (
        <section className="gf-mine">
          <h2 className="gf-h">
            {shared || online ? `${names[viewer]}'s hand` : 'Your hand'} · {hand.length}
          </h2>
          {hand.length === 0 ? (
            <p className="note">No cards right now.</p>
          ) : (
            <div className="gf-hand">
              {groups.map((g) => {
                const can = moves.some((m) => m.rank === g.rank);
                return (
                  <button
                    key={g.rank}
                    className={`gf-group ${rank === g.rank ? 'up' : ''} ${can ? 'legal' : ''}`}
                    disabled={!can}
                    onClick={() => setRank(rank === g.rank ? null : g.rank)}
                    aria-label={`${g.cards.length} ${rankName(g.rank)}`}
                    aria-pressed={rank === g.rank}
                  >
                    {g.cards.map((c, k) => (
                      <CardFace key={c} card={c} style={{ marginLeft: k ? -40 : 0 }} />
                    ))}
                  </button>
                );
              })}
            </div>
          )}
          {s.books[viewer]!.length > 0 && (
            <p className="gf-books">
              Books: {s.books[viewer]!.map(rankName).join(', ')}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
