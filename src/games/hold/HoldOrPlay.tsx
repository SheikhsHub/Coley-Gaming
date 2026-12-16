import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { AiLevel } from '../../engine/types';
import { cryptoRng } from '../../engine/rng';
import { Icon } from '../../ui/Icon';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { colourHex, defaultProfile, type PlayerProfile } from '../../ui/players';
import { CardBack, CardFace } from '../spades/Cards';
import { cardName, type Card } from '../spades/rules';
import { canPress, chooseHoldCard, pressHoldPile, dealMatch, HAND_SIZE, lockCard, nextRound, resolveRound, strength, type HoldPlayers, type HoldRounds, type Showdown } from './rules';
import './hold.css';

type Phase =
  | { kind: 'deal' }
  | { kind: 'pass'; seat: number; preparing: boolean }
  | { kind: 'prepare'; seat: number; deadline: number }
  | { kind: 'pick'; seat: number }
  | { kind: 'reveal' }
  | { kind: 'result'; result: Showdown }
  | { kind: 'finish'; scores: number[] };

type Order = 'dealt' | 'high' | 'low';
const PREP_MS = 15_000;

function finishPrep(seat: number, players: HoldPlayers): Phase {
  return seat + 1 < players
    ? { kind: 'pass', seat: seat + 1, preparing: true }
    : { kind: 'pass', seat: 0, preparing: false };
}

function SeatBadge({ profile, size = 24 }: { profile: PlayerProfile; size?: number }) {
  return (
    <span className="seat-badge small hp-badge-avatar" style={{ '--seat': colourHex(profile.colour) } as CSSProperties} aria-hidden>
      <Icon id={profile.icon} size={size} />
    </span>
  );
}

function Hand({ cards, selected, onSelect }: { cards: Card[]; selected?: Card | null; onSelect?: (card: Card) => void }) {
  return (
    <div className="hp-hand" role="group" aria-label="Your private hand">
      {cards.map((card) => onSelect ? (
        <button
          key={card}
          type="button"
          className={`hp-card-btn ${selected === card ? 'is-selected' : ''}`}
          aria-label={cardName(card)}
          aria-pressed={selected === card}
          onClick={() => onSelect(card)}
        >
          <CardFace card={card} small />
          {selected === card && <span className="hp-card-tag" aria-hidden>Lock</span>}
        </button>
      ) : (
        <span key={card} className="hp-card-slot">
          <CardFace card={card} small />
        </span>
      ))}
    </div>
  );
}

function Scores({
  scores,
  profiles,
  pressed,
  stakeSeat,
}: {
  scores: number[];
  profiles: PlayerProfile[];
  pressed: boolean[];
  stakeSeat?: number | null;
}) {
  const high = Math.max(...scores);
  return (
    <dl className="hp-scores" aria-label="Cards banked">
      {scores.map((score, seat) => {
        const leading = high > 0 && score === high;
        return (
          <div key={seat} className={`hp-score-card ${leading ? 'is-leading' : ''}`}>
            <dt>
              <SeatBadge profile={profiles[seat]!} size={24} />
              <span>{profiles[seat]!.name}</span>
              {leading && <span className="hp-lead-tag">Lead</span>}
            </dt>
            <dd>
              <strong>{score} banked</strong>
              <span className="hp-press-meta">
                {stakeSeat === seat ? 'Press live' : pressed[seat] ? 'Press used' : 'Press ready'}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function HoldOrPlay({ players, rounds, level = null, onExit }: { players: HoldPlayers; rounds: HoldRounds; level?: AiLevel | null; onExit: () => void }) {
  const profiles = useMemo(() => Array.from({ length: players }, (_, seat) => ({
    ...defaultProfile(seat),
    name: level && seat > 0 ? `Computer ${seat}` : `Player ${seat + 1}`,
  })), [players, level]);
  const name = (seat: number) => profiles[seat]!.name;
  const afterPrep = (seat: number): Phase => level ? { kind: 'pass', seat: 0, preparing: false } : finishPrep(seat, players);
  const [match, setMatch] = useState(() => dealMatch(players, rounds, cryptoRng()));
  const [phase, setPhase] = useState<Phase>({ kind: 'deal' });
  const [dealt, setDealt] = useState(0);
  const [orders, setOrders] = useState<Order[]>(() => Array.from({ length: players }, () => 'dealt'));
  const [selected, setSelected] = useState<Card | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [confirmLeave, setConfirmLeave] = useState(false);

  useEffect(() => {
    if (phase.kind !== 'deal') return;
    const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => {
      if (dealt < players * HAND_SIZE) setDealt(dealt + 1);
      else setPhase({ kind: 'pass', seat: 0, preparing: true });
    }, reduced ? 15 : 33);
    return () => window.clearTimeout(timer);
  }, [dealt, phase, players]);

  useEffect(() => {
    if (phase.kind !== 'prepare') return;
    const ticker = window.setInterval(() => setNow(Date.now()), 150);
    const timeout = window.setTimeout(() => {
      setPhase(afterPrep(phase.seat));
    }, Math.max(0, phase.deadline - Date.now()));
    return () => {
      window.clearInterval(ticker);
      window.clearTimeout(timeout);
    };
  }, [phase, players, level]);

  function lock(seat: number, card: Card) {
    const updated = lockCard(match, seat, card);
    setMatch(updated);
    setSelected(null);
    setPhase(updated.picks.every((pick) => pick !== null)
      ? { kind: 'reveal' }
      : { kind: 'pass', seat: (seat + 1) % players, preparing: false });
  }

  useEffect(() => {
    if (!level || phase.kind !== 'pass' || phase.preparing || phase.seat === 0) return;
    const timer = window.setTimeout(() => {
      lock(phase.seat, chooseHoldCard(match, phase.seat, level, cryptoRng()));
    }, 320);
    return () => window.clearTimeout(timer);
  }, [phase, level, match]);

  function sortedHand(seat: number): Card[] {
    const cards = match.hands[seat]!;
    const order = orders[seat];
    return order === 'dealt' ? cards : [...cards].sort((a, b) => (order === 'high' ? -1 : 1) * (strength(a) - strength(b)));
  }

  function next(result: Showdown, press = false) {
    if (result.final) {
      setPhase({ kind: 'finish', scores: result.scores });
      return;
    }
    const upcoming = nextRound(match, result, press);
    setMatch(upcoming);
    setPhase({ kind: 'pass', seat: (upcoming.round - 1) % players, preparing: false });
  }

  function restart() {
    setMatch(dealMatch(players, rounds, cryptoRng()));
    setOrders(Array.from({ length: players }, () => 'dealt'));
    setSelected(null);
    setDealt(0);
    setPhase({ kind: 'deal' });
  }

  const totalOnLine = players + match.carry + (match.stake?.cards ?? 0);
  const decision = phase.kind === 'result' && canPress(match, phase.result);
  const scores = phase.kind === 'result'
    ? phase.result.scores.map((score, seat) => decision && seat === phase.result.winner
        ? score - phase.result.pot
        : score)
    : match.scores;

  let content;
  switch (phase.kind) {
    case 'deal':
      content = (
        <>
          <div className="hp-stage-head">
            <span className="hp-badge butter">Face-down deal</span>
            <h2>Dealing the table</h2>
            <p className="hp-note">
              13 private cards each, with one randomized Joker per hand.
              {players === 3 ? ' The remaining 13 cards stay face down.' : ''}
            </p>
          </div>
          <div className="hp-dealer" aria-hidden>
            <CardBack />
            <span>Dealer · {players * HAND_SIZE - dealt} left</span>
          </div>
          <div className="hp-table" aria-label="Face-down deal">
            {match.hands.map((_, seat) => {
              const count = Math.floor((dealt + players - 1 - seat) / players);
              return (
                <div key={seat} className="hp-seat">
                  <div className="hp-seat-head">
                    <SeatBadge profile={profiles[seat]!} size={24} />
                    <strong>{name(seat)}</strong>
                  </div>
                  <div className="hp-dealt-slot">
                    {count > 0 && <div className="hp-arrival" key={count}><CardBack /></div>}
                  </div>
                  <span className="hp-seat-sub">{count} of {HAND_SIZE} cards</span>
                </div>
              );
            })}
          </div>
          <button className="secondary" onClick={() => setPhase({ kind: 'pass', seat: 0, preparing: true })}>
            Skip deal
          </button>
        </>
      );
      break;

    case 'pass': {
      if (level && !phase.preparing && phase.seat > 0) {
        content = <div className="hp-stage-head" role="status">
          <h2>{name(phase.seat)} is choosing</h2>
          <p className="hp-note">Their card stays hidden until the reveal.</p>
        </div>;
        break;
      }
      const lockedCount = match.picks.filter((c) => c !== null).length;
      content = (
        <div className="hp-handoff" data-privacy-curtain="true">
          <div className="hp-privacy-shield" aria-hidden>
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="11" width="16" height="10" rx="3" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </div>
          <span className="hp-badge blush">
            {phase.preparing ? `Private sort · ${phase.seat + 1} of ${players}` : `Round ${match.round} · Private pick`}
          </span>
          <div className="hp-handoff-who">
            <SeatBadge profile={profiles[phase.seat]!} size={30} />
            <h2>{level ? 'Your hand' : `Pass to ${name(phase.seat)}`}</h2>
          </div>
          <p className="hp-note">
            {phase.preparing
              ? 'Everyone else look away. You have up to 15 seconds to sort your private hand.'
              : 'Everyone else look away. Keep your screen private until your card is locked face down.'}
          </p>
          {!phase.preparing && (
            <ul className="hp-lock-strip" aria-label="Round lock progress">
              {match.picks.map((pick, seat) => (
                <li key={seat} className={`hp-lock-dot ${pick !== null ? 'locked' : seat === phase.seat ? 'next' : ''}`}>
                  <span>{name(seat)}</span>
                  <b>{pick !== null ? '🔒 Locked' : seat === phase.seat ? 'Up now' : 'Waiting'}</b>
                </li>
              ))}
            </ul>
          )}
          {!phase.preparing && lockedCount > 0 && (
            <p className="hp-privacy-note">{lockedCount} of {players} cards sealed face down.</p>
          )}
          <button
            className="primary hp-start-btn"
            onClick={() => {
              if (phase.preparing) {
                const start = Date.now();
                setNow(start);
                setPhase({ kind: 'prepare', seat: phase.seat, deadline: start + PREP_MS });
              } else {
                setPhase({ kind: 'pick', seat: phase.seat });
              }
            }}
          >
            Show my hand
          </button>
        </div>
      );
      break;
    }

    case 'prepare': {
      const seat = phase.seat;
      const msLeft = Math.max(0, phase.deadline - now);
      const secsLeft = Math.ceil(msLeft / 1000);
      const frac = Math.max(0, Math.min(1, msLeft / PREP_MS));
      content = (
        <>
          <div className="hp-heading">
            <div className="hp-seat-head">
              <SeatBadge profile={profiles[seat]!} size={24} />
              <h2>{name(seat)}, sort your hand</h2>
            </div>
            <span className={`hp-timer-pill ${secsLeft <= 5 ? 'low' : ''}`} role="timer" aria-label={`${secsLeft} seconds left`}>
              {secsLeft}s
            </span>
          </div>
          <div className="hp-timer-bar" aria-hidden>
            <span style={{ transform: `scaleX(${frac})` }} className={secsLeft <= 5 ? 'low' : ''} />
          </div>
          <div className="hp-segment hp-sort" role="group" aria-label="Sort order">
            {(['dealt', 'high', 'low'] as const).map((order) => (
              <button
                key={order}
                type="button"
                className="chip"
                aria-pressed={orders[seat] === order}
                onClick={() => setOrders((saved) => saved.map((old, i) => (i === seat ? order : old)))}
              >
                {orders[seat] === order ? '✓ ' : ''}
                {{ dealt: 'As dealt', high: 'High → low', low: 'Low → high' }[order]}
              </button>
            ))}
          </div>
          <Hand cards={sortedHand(seat)} />
          <button className="primary hp-start-btn" onClick={() => setPhase(afterPrep(seat))}>
            Ready
          </button>
        </>
      );
      break;
    }

    case 'pick': {
      const seat = phase.seat;
      content = (
        <>
          <div className="hp-heading">
            <div className="hp-seat-head">
              <SeatBadge profile={profiles[seat]!} size={24} />
              <h2>{name(seat)}, pick a card</h2>
            </div>
            <span className="hp-badge butter">{totalOnLine} on the line</span>
          </div>
          <p className="hp-note">
            {selected
              ? `Selected: ${cardName(selected)}. Tap Lock my card to seal it face down.`
              : 'Tap one card from your hand. Big Joker > Little Joker > Ace. Suits are equal.'}
          </p>
          <Hand cards={sortedHand(seat)} selected={selected} onSelect={setSelected} />
          <button
            className="primary hp-start-btn"
            disabled={selected === null}
            onClick={() => {
              if (selected === null) return;
              lock(seat, selected);
            }}
          >
            {selected ? `Lock ${cardName(selected)}` : 'Lock my card'}
          </button>
        </>
      );
      break;
    }

    case 'reveal':
      content = (
        <>
          <div className="hp-stage-head">
            <span className="hp-badge butter">Group reveal</span>
            <h2>All cards are in</h2>
            <p className="hp-note">Put the phone where everyone can see before flipping the locked cards.</p>
          </div>
          <div className="hp-table hp-table-reveal" data-seats={players} aria-label="Locked cards">
            {match.picks.map((_, seat) => (
              <div key={seat} className="hp-seat hp-seat-locked">
                <div className="hp-seat-head">
                  <SeatBadge profile={profiles[seat]!} size={24} />
                  <strong>{name(seat)}</strong>
                </div>
                <div className="hp-locked-wrap" aria-label={`${name(seat)} card locked face down`}>
                  <CardBack />
                  <span className="hp-lock-seal" aria-hidden>🔒 Locked</span>
                </div>
              </div>
            ))}
          </div>
          <button className="primary hp-start-btn" onClick={() => setPhase({ kind: 'result', result: resolveRound(match) })}>
            Reveal cards
          </button>
        </>
      );
      break;

    case 'result': {
      const result = phase.result;
      const computerWinner = level !== null && result.winner !== null && result.winner > 0;
      const computerPress = computerWinner && decision && pressHoldPile(match, result, result.winner!, level);
      let transferText = `${result.pot} cards carry into Round ${match.round + 1}`;
      if (result.winner === null && result.final) transferText = `Final tie · ${result.pot} cards unclaimed`;
      if (result.winner !== null && decision) {
        transferText = result.settled
          ? `${result.settled.cards} pressed cards banked. Decide on the new pile.`
          : `${result.pot} cards waiting to bank or press`;
      }
      if (result.winner !== null && !decision) {
        transferText = `${name(result.winner)} banks ${result.pot + (result.settled?.cards ?? 0)} cards`;
      }
      content = (
        <>
          <div className="hp-stage-head">
            <span className={`hp-badge ${result.winner !== null ? 'butter' : 'blush'}`}>
              {result.winner === null ? 'Tied high card' : `Round ${match.round} winner`}
            </span>
            <h2>{result.winner === null ? 'Tie for highest' : `${name(result.winner)} takes ${result.pot} cards`}</h2>
          </div>
          <p className="hp-transfer-banner" role="status">
            {transferText}
          </p>
          <div className="hp-table hp-table-reveal is-revealed" data-seats={players} aria-label="Revealed cards">
            {result.cards.map((card, seat) => (
              <div key={seat} className={`hp-seat ${seat === result.winner ? 'hp-winner' : ''}`}>
                <div className="hp-seat-head">
                  <SeatBadge profile={profiles[seat]!} size={24} />
                  <strong>{name(seat)}</strong>
                </div>
                <CardFace card={card} small />
                {seat === result.winner && <span className="hp-winner-pill">High card</span>}
              </div>
            ))}
          </div>
          {result.settled && result.winner === null && (
            <p className="hp-note hp-settled-note">
              {name(result.settled.seat)} gets their {result.settled.cards}-card pressed pile back.
            </p>
          )}
          {decision && computerWinner ? (
            <button className="primary hp-start-btn" onClick={() => next(result, computerPress)}>
              {name(result.winner!)} {computerPress ? 'presses' : 'banks'} {result.pot} cards · Next round
            </button>
          ) : decision ? (
            <div className="hp-press-box">
              <p className="hp-note">
                <strong>{name(result.winner!)} decides.</strong> Bank the pile to keep it. Press it and the next winner takes both piles.
              </p>
              <div className="actions">
                <button className="primary" onClick={() => next(result)}>Bank {result.pot} cards</button>
                <button className="secondary hp-press-btn" onClick={() => next(result, true)}>Press {result.pot} cards</button>
              </div>
            </div>
          ) : (
            <button className="primary hp-start-btn" onClick={() => next(result)}>
              {result.final ? 'See final scores' : 'Next round'}
            </button>
          )}
        </>
      );
      break;
    }

    case 'finish': {
      const high = Math.max(...phase.scores);
      const winners = phase.scores.flatMap((score, seat) => (score === high ? [seat] : []));
      const standings = phase.scores
        .map((score, seat) => ({ seat, score }))
        .sort((a, b) => b.score - a.score);
      content = (
        <div className="hp-finish">
          {winners.length === 1 && (
            <div className="hp-finish-avatar">
              <SeatBadge profile={profiles[winners[0]!]!} size={38} />
            </div>
          )}
          <h2>{winners.length === 1 ? `${name(winners[0]!)} wins!` : `${winners.map(name).join(' and ')} tie`}</h2>
          <p className="hp-note">Most banked cards after {rounds} rounds.</p>
          <ol className="hp-standings" aria-label="Final standings">
            {standings.map(({ seat, score }, idx) => (
              <li key={seat} className={score === high ? 'is-winner' : ''}>
                <span className="hp-rank">{idx + 1}</span>
                <SeatBadge profile={profiles[seat]!} size={24} />
                <span className="hp-standing-name">{name(seat)}</span>
                <strong>{score} cards</strong>
              </li>
            ))}
          </ol>
          <div className="actions">
            <button className="primary" onClick={restart}>Play again</button>
            <button className="secondary" onClick={onExit}>Change players</button>
          </div>
        </div>
      );
      break;
    }
  }

  return (
    <main className="play hp-page">
      <div className="play-bar hp-topbar">
        <button className="re-back" aria-label="Back to setup" onClick={() => { if (phase.kind === 'finish') onExit(); else setConfirmLeave(true); }}>‹ Setup</button>
        <h1>Hold or Play</h1>
      </div>
      {confirmLeave && (
        <ConfirmSheet
          title="Leave this match?"
          message="Your current Hold or Play game will end."
          confirmLabel="Leave match"
          cancelLabel="Stay"
          onConfirm={() => { setConfirmLeave(false); onExit(); }}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
      {phase.kind !== 'finish' && (
        <div className="hp-roundbar">
          <span className="hp-round">Round {match.round} of {rounds}</span>
          <span className="hp-pot-pill">
            {players + match.carry} in play{match.stake ? ` + ${match.stake.cards} pressed` : ''}
          </span>
        </div>
      )}
      <section className="hp-panel" aria-label="Table">{content}</section>
      {(phase.kind !== 'deal' && phase.kind !== 'prepare' && phase.kind !== 'pick' && phase.kind !== 'finish') && (
        <Scores
          scores={scores}
          profiles={profiles}
          pressed={match.pressed}
          stakeSeat={phase.kind === 'result' ? null : match.stake?.seat}
        />
      )}
    </main>
  );
}
