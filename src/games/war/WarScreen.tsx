import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, TurnTimer, seatStyle, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { CardBack, CardFace } from '../spades/Cards';
import { WAR_DEAL_MS, warRules, type WarLength } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'flip':
      return 'move';
    case 'war':
      return 'explosion';
    case 'battle':
      return 'capture';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

/** Pause between face-down cards landing on a tie, so each one reads. */
export const DEAL_MS = WAR_DEAL_MS;
/** Reduced motion: no sliding, but the cards still land one at a time. */
export const DEAL_MS_REDUCED = 300;

/**
 * The face-down deal for the current tie. Kept outside the component so a
 * remount (a reconnect or a re-entered room) resumes the deal instead of
 * dealing the same tie again. The deal is only the picture: the cards really
 * move when each player taps to reveal, and the server applies that move.
 */
interface Deal {
  key: string;
  /** Face-down cards per seat for this tie: three, fewer on a short stack. */
  counts: number[];
  /** Face-down cards from earlier ties in the same battle. */
  earlier: number[];
  /** The landing order: one seat per card, a card from each player in turn. */
  order: number[];
  landed: number;
}
let lastDeal: Deal | null = null;

/** Test hook: forget the deal between games. */
export function resetWarDeal() {
  lastDeal = null;
}

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function WarScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  length,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  length: WarLength;
}) {
  const config = useMemo(() => ({ seats, options: { length }, timerOn, turnSeconds, soundFor }), [seats, length, timerOn, turnSeconds]);
  // While the tie's face-down cards are landing, the computer and the turn timer wait.
  const [dealing, setDealing] = useState(false);
  const game = useGame(warRules, config, dealing, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const names = profiles.map((p) => p.name);
  const midRound = s.up.some((u) => u !== null) || s.wars > 0;
  // Between battles, keep the last battle's cards on the table so everyone sees who won.
  const shown = (seat: number) => (midRound ? s.up[seat] : (s.last?.flips.find((f) => f.seat === seat)?.card ?? null));
  const canFlip = game.isHumanTurn && game.seat !== null;

  // A tie: deal three cards face down from each tied player's own stack, one at a time.
  // Online, the room code ties the deal to this game across a reconnect; on one screen, this screen.
  const [instance] = useState(() => online?.code ?? `local-${Math.random().toString(36).slice(2)}`);
  const warKey = s.wars > 0 && !over ? `${instance}:${s.battles}:${s.wars}` : null;
  let deal: Deal | null = null;
  if (warKey) {
    if (lastDeal?.key !== warKey) {
      const sameBattle = lastDeal !== null && lastDeal.key.startsWith(`${instance}:${s.battles}:`);
      const counts = s.piles.map((p, i) => {
        if (!s.contenders.includes(i)) return 0;
        // Already revealed (joined mid-tie): the move took three, or every card left but the one shown.
        if (s.up[i] !== null) return p.length > 0 ? 3 : 0;
        return Math.min(3, Math.max(0, p.length - 1));
      });
      const order: number[] = [];
      for (let r = 0; r < 3; r++) for (const i of s.contenders) if (counts[i]! > r && s.up[i] === null) order.push(i);
      const earlier = s.piles.map((_, i) => (sameBattle ? lastDeal!.earlier[i]! + lastDeal!.counts[i]! : 0));
      lastDeal = { key: warKey, counts, earlier, order, landed: 0 };
    }
    deal = lastDeal;
  }
  // The landed count belongs to one tie, so a new tie never inherits the last one's finished deal.
  const [landed, setLanded] = useState<{ key: string; n: number } | null>(null);
  const shownLanded = deal ? Math.max(landed?.key === deal.key ? landed.n : 0, deal.landed) : 0;
  const stillDealing = deal !== null && shownLanded < deal.order.length;
  useEffect(() => {
    setDealing(stillDealing);
    if (!deal || !stillDealing) return;
    const id = setTimeout(() => {
      deal!.landed = Math.max(deal!.landed, shownLanded + 1);
      setLanded({ key: deal!.key, n: deal!.landed });
    }, reducedMotion() ? DEAL_MS_REDUCED : DEAL_MS);
    return () => clearTimeout(id);
  }, [deal, shownLanded, stillDealing]);
  const faceDown = (seat: number) => {
    if (!deal) return 0;
    if (s.up[seat] !== null) return deal.counts[seat]!;
    return deal.order.slice(0, shownLanded).filter((x) => x === seat).length;
  };

  // The face-down cards come off the player's own stack as they land.
  const stackLeft = (seat: number) => s.piles[seat]!.length - (s.up[seat] === null ? faceDown(seat) : 0);

  // One reveal per tap: rapid taps and a re-sent tap are ignored until the table moves on.
  const moveKey = `${s.battles}:${s.wars}:${s.turn}:${s.up.map((u) => (u ? 1 : 0)).join('')}`;
  const sentFor = useRef<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const flip = () => {
    if (sentFor.current === moveKey || stillDealing || game.seat === null) return;
    sentFor.current = moveKey;
    setSent(moveKey);
    game.humanMove(game.seat, { kind: 'flip' });
  };
  const busy = sent === moveKey;

  // Timed games: a countdown, ticking once a second.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (s.endsAt === null || over) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [s.endsAt, over]);
  const left = s.endsAt === null ? null : Math.max(0, s.endsAt - now);
  const clockText =
    left === null
      ? `Unlimited · battle ${s.battles + 1}`
      : left > 0
        ? `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')} left · battle ${s.battles + 1}`
        : over
          ? "Time's up"
          : "Time's up: last battle!";

  const headline = over
    ? 'Game over'
    : s.wars > 0
      ? `I declare war${s.wars > 1 ? ` ×${s.wars}` : ''}! ${s.pot.length} cards on the line`
      : !midRound && s.last
        ? `${names[s.last.winner]} takes ${s.last.size} cards${s.last.wars ? ' after a war' : ''}`
        : 'Highest card takes them all';

  return (
    <main className="play theme-war">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>I Declare War</h1>
      </div>
      <p className={`wr-count ${left !== null && left < 60_000 && !over ? 'low' : ''}`}>{clockText}</p>
      {/* The turn clock waits during the deal and starts fresh when the tap is due. */}
      <TurnTimer remaining={stillDealing ? null : game.remaining} total={turnSeconds * 1000} />
      <p className={`turn-line ${s.wars > 0 ? 'wr-war' : ''}`} aria-live="polite">
        {headline}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.piles[i]!.length}`).join(' · ')} cards</p>
      </ResultPanel>
      <ul className={`wr-table n${profiles.length}`}>
        {profiles.map((p, i) => {
          const card = shown(i);
          const won = !midRound && s.last?.winner === i;
          const out = s.piles[i]!.length === 0 && !s.contenders.includes(i);
          return (
            <li key={i} className={`wr-seat ${game.seat === i && !over ? 'active' : ''} ${won ? 'won' : ''} ${out ? 'out' : ''} ${s.wars > 0 && !s.contenders.includes(i) ? 'sitout' : ''}`} style={seatStyle(p)}>
              <span className="wr-name">
                <span className="seat-badge small">
                  <Icon id={p.icon} size={18} />
                </span>
                {p.name}
                {game.seat === i && !over && <TurnTag text={turnLabel(i, seats, online?.mySeat)} />}
              </span>
              {deal && (s.contenders.includes(i) || deal.earlier[i]! > 0) && (
                <span className="wr-down" role="img" aria-label={`${faceDown(i) + deal.earlier[i]!} cards face down`}>
                  {Array.from({ length: faceDown(i) }, (_, k) => (
                    <span key={k} className="wr-down-card">
                      <CardBack />
                    </span>
                  ))}
                  {deal.earlier[i]! > 0 && <span className="wr-earlier">+{deal.earlier[i]}</span>}
                </span>
              )}
              <span className="wr-slot">{card ? <CardFace key={card} card={card} className="wr-flip" /> : <span className="wr-empty" aria-hidden />}</span>
              <span className="wr-pile" aria-label={`${stackLeft(i)} cards left`}>
                {stackLeft(i) > 0 && <CardBack />}
                <span>{out ? 'Out' : `${stackLeft(i)} card${stackLeft(i) === 1 ? '' : 's'}`}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {!over && (
        <div className="wr-action">
          {stillDealing ? (
            <p className="note wr-dealing" aria-live="polite">
              Dealing three cards face down…
            </p>
          ) : canFlip ? (
            <button className="primary wr-btn" disabled={busy} onClick={flip}>
              {deal ? `${names[game.seat!]}: tap to reveal ${deal.counts[game.seat!] === 3 ? 'card 4' : 'your deciding card'}` : `${names[game.seat!]}: flip`}
            </button>
          ) : (
            <p className="note">{names[game.seat!]} is {deal ? 'revealing' : 'flipping'}…</p>
          )}
        </div>
      )}
    </main>
  );
}
