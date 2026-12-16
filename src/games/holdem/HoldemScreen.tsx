import type { AiLevel } from '../../engine/types';
import { OpponentPicker } from '../../ui/ComputerOptions';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { useEffect, useState } from 'react';
import { cryptoRng } from '../../engine/rng';
import { Icon } from '../../ui/Icon';
import { defaultProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { CardBack, CardFace } from '../spades/Cards';
import { actInHoldem, choosePokerAction, BUY_IN, dealHoldem, nextPokerSeat, optionsForPoker, type HoldemState, type PokerAction } from './rules';
import '../experienced.css';

export function HoldemScreen({ onExit }: { onExit: () => void }) {
  const [players, setPlayers] = useState(4);
  const [hand, setHand] = useState<HoldemState | null>(null);
  const [level, setLevel] = useState<AiLevel | null>(null);
  const [lastAction, setLastAction] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const seatName = (seat: number) => level && seat > 0 ? `Computer ${seat}` : `Player ${seat + 1}`;
  const [revealed, setRevealed] = useState(false);
  const start = () => {
    setLastAction('');
    setRevealed(false);
    setHand(dealHoldem(Array.from({ length: players }, () => BUY_IN), 0, cryptoRng()));
  };
  const turn = hand?.turn ?? null;
  const computerTurn = level !== null && turn !== null && turn > 0;
  const act = (action: PokerAction) => {
    if (!hand || turn === null) return;
    const updated = actInHoldem(hand, action);
    if (updated === hand) return;
    play(updated.result ? 'win' : action === 'raise' ? 'capture' : 'move');
    setRevealed(false);
    setLastAction(computerTurn ? `${seatName(turn)} ${{ fold: 'folds', check: 'checks', call: 'calls', raise: 'raises' }[action]}` : '');
    setHand(updated);
  };

  useEffect(() => {
    if (!hand || !level || !computerTurn) return;
    const timer = window.setTimeout(() => act(choosePokerAction(hand, level, cryptoRng())), 480);
    return () => window.clearTimeout(timer);
  }, [hand, level, computerTurn]);

  if (!hand) {
    return (
      <main className="setup strategy-page">
        <div className="play-bar"><button className="re-back" aria-label="Back to games" onClick={onExit}>‹ Games</button><h1>Hold’em</h1></div>
        <section className="strategy-panel strategy-intro">
          <h2>Texas Hold’em</h2>
          <p>Make the best five-card hand from your two private cards and the five shared cards. You also win the pot if everyone else folds.</p>
          <OpponentPicker level={level} onChange={setLevel} />
          <fieldset className="strategy-options"><legend>{level ? 'Total seats' : 'Players sharing this device'}</legend>
            <div className="actions">
              {[2, 3, 4].map((count) => <button key={count} className="chip" aria-pressed={players === count} onClick={() => setPlayers(count)}>{count} players</button>)}
            </div>
          </fieldset>
          <p>Start with <strong>{BUY_IN} play chips each</strong>. {level ? ' Only your hand is shown to you.' : ' Keep your cards hidden as the phone changes hands.'}</p>
          <button className="primary strategy-start" onClick={start}>Deal cards</button>
        </section>
        <details className="strategy-panel poker-rules">
          <summary>Blinds and betting</summary>
          <p>The first two forced bets are 5 and 10 chips. Bets and raises go up by 10 before and on the flop, then by 20 on the turn and river.</p>
          <p>Check to stay in for free when no one has bet. Call to match the current bet. Fold to sit out this hand.</p>
        </details>
      </main>
    );
  }

  const { result, seats, dealer, board, street } = hand;
  const playersWithChips = seats.flatMap((seat, i) => seat.chips > 0 ? [i] : []);
  const gameOver = Boolean(result && playersWithChips.length === 1);
  const pot = (result?.payouts ?? seats.map((seat) => seat.paid)).reduce((sum, amount) => sum + amount, 0);
  const next = () => {
    const nextDealer = nextPokerSeat(dealer, playersWithChips, seats.length);
    if (nextDealer === null) return;
    setLastAction('');
    setRevealed(false);
    setHand(dealHoldem(seats.map((seat) => seat.chips), nextDealer, cryptoRng()));
  };

  return (
    <main className="play strategy-page">
      <div className="play-bar"><button className="re-back" aria-label="Back to Hold’em setup" onClick={() => {
        if (gameOver) setHand(null); else setConfirmLeave(true);
      }}>‹ Setup</button><h1>Hold’em</h1></div>
      {confirmLeave && (
        <ConfirmSheet
          title="Leave this table?"
          message="Your current Hold’em game will end."
          confirmLabel="Leave table"
          cancelLabel="Stay"
          onConfirm={() => { setConfirmLeave(false); setHand(null); }}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
      <section className="strategy-panel poker-table" aria-label="Hold’em table">
        <div className="poker-table-top">
          <strong>{result ? 'Hand complete' : street}</strong>
          <span className="poker-pot">{pot} chips {result ? 'paid out' : 'in the pot'}</span>
        </div>
        <div className="poker-cards" aria-label="Shared cards">
          {Array.from({ length: 5 }, (_, i) => board[i]
            ? <div key={i} className="poker-board-slot"><CardFace card={board[i]!} small /></div>
            : <span key={i} className="poker-empty" aria-hidden />)}
        </div>
        <div className="poker-streets" aria-hidden="true">
          <span className={board.length >= 3 ? 'shown' : ''}>Flop</span>
          <span className={board.length >= 4 ? 'shown' : ''}>Turn</span>
          <span className={board.length >= 5 ? 'shown' : ''}>River</span>
        </div>
        <ul className="poker-seats">
          {seats.map((seat, i) => (
            <li key={i} className={turn === i ? 'current' : ''}>
              <div className="poker-seat-identity">
                <Icon id={defaultProfile(i).icon} size={26} />
                <strong>{seatName(i)}</strong>
                {dealer === i && <abbr className="poker-dealer" title="Dealer" aria-label="Dealer">D</abbr>}
              </div>
              <span className="poker-stack">{seat.chips} chips{seat.folded && (seat.hand.length ? ' · Folded' : ' · Out')}</span>
              {result?.showdown && result.hands[i] && (
                <div className="poker-cards" aria-label={result.hands[i] ?? undefined}>
                  {seat.hand.map((card) => <CardFace card={card} key={card} small />)}
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      {result ? (
        <section className="strategy-panel poker-actions poker-payout" aria-live="polite">
          <h2>{gameOver ? `${seatName(playersWithChips[0]!)} wins the table` : 'Payouts'}</h2>
          <ul>{result.payouts.map((chips, i) => chips > 0 && (
            <li key={i}>{seatName(i)} collects {chips} chips{result.hands[i] ? ` · ${result.hands[i]}` : ''}</li>
          ))}</ul>
          <button className="primary strategy-start" onClick={gameOver ? start : next}>{gameOver ? 'Play again' : 'Deal next hand'}</button>
        </section>
      ) : turn !== null && (
        <section className="strategy-panel poker-actions">
          {lastAction && <p role="status">{lastAction}.</p>}
          {computerTurn ? <p>{seatName(turn)} is deciding…</p> : revealed ? (
            <>
              <div className="poker-private">
                <div><h2>{seatName(turn)}’s turn</h2><p>{level ? 'Choose your action.' : 'Choose an action, then pass the phone.'}</p></div>
                <div className="poker-cards" aria-label="Your private cards">
                  {seats[turn]!.hand.map((card) => <CardFace card={card} key={card} />)}
                </div>
              </div>
              <div className="poker-decisions">
                {optionsForPoker(hand).map(({ action, label }) => (
                  <button key={action} className={action === 'fold' ? 'chip' : action === 'raise' ? 'secondary' : 'primary'} onClick={() => act(action)}>{label}</button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="poker-private">
                <div><h2>{level ? 'Your turn' : `Pass to ${seatName(turn)}`}</h2><p>Your cards are hidden until you’re ready.</p></div>
                <div className="poker-cards" aria-hidden="true"><CardBack small={false} /><CardBack small={false} /></div>
              </div>
              <button className="primary strategy-start" onClick={() => { setRevealed(true); play('move'); }}>Show my hand</button>
            </>
          )}
        </section>
      )}
    </main>
  );
}
