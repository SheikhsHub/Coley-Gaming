import { useState } from 'react';
import { cryptoRng } from '../../engine/rng';
import { Icon } from '../../ui/Icon';
import { defaultProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { CardBack, CardFace } from '../spades/Cards';
import { actInHoldem, BUY_IN, dealHoldem, nextPokerSeat, optionsForPoker, type HoldemState, type PokerAction } from './rules';
import '../experienced.css';

export function HoldemScreen({ onExit }: { onExit: () => void }) {
  const [players, setPlayers] = useState(4);
  const [hand, setHand] = useState<HoldemState | null>(null);
  const [revealed, setRevealed] = useState(false);
  const start = () => {
    setRevealed(false);
    setHand(dealHoldem(Array.from({ length: players }, () => BUY_IN), 0, cryptoRng()));
  };
  if (!hand) {
    return (
      <main className="setup strategy-page">
        <div className="play-bar"><button className="re-back" onClick={onExit}>‹ Games</button><h1>Hold’em</h1></div>
        <section className="strategy-panel strategy-intro">
          <h2>Texas Hold’em</h2>
          <p>Make the best five-card hand from your two private cards and the five shared cards. You also win the pot if everyone else folds.</p>
          <fieldset className="strategy-options"><legend>Players sharing this device</legend>
            <div className="actions">
              {[2, 3, 4].map((count) => <button key={count} className="chip" aria-pressed={players === count} onClick={() => setPlayers(count)}>{count} players</button>)}
            </div>
          </fieldset>
          <p>Start with <strong>{BUY_IN} play chips each</strong>. Keep your cards hidden as the phone changes hands.</p>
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

  const { turn, result, seats, dealer, board, street } = hand;
  const playersWithChips = seats.flatMap((seat, i) => seat.chips > 0 ? [i] : []);
  const gameOver = Boolean(result && playersWithChips.length === 1);
  const pot = (result?.payouts ?? seats.map((seat) => seat.paid)).reduce((sum, amount) => sum + amount, 0);
  const act = (action: PokerAction) => {
    const updated = actInHoldem(hand, action);
    if (updated === hand) return;
    play(updated.result ? 'win' : action === 'raise' ? 'capture' : 'move');
    setRevealed(false);
    setHand(updated);
  };
  const next = () => {
    const nextDealer = nextPokerSeat(dealer, playersWithChips, seats.length);
    if (nextDealer === null) return;
    setRevealed(false);
    setHand(dealHoldem(seats.map((seat) => seat.chips), nextDealer, cryptoRng()));
  };

  return (
    <main className="play strategy-page">
      <div className="play-bar"><button className="re-back" onClick={() => {
        if (gameOver || window.confirm('Leave this table?')) setHand(null);
      }}>‹ Setup</button><h1>Hold’em</h1></div>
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
                <strong>Player {i + 1}</strong>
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
          <h2>{gameOver ? `Player ${playersWithChips[0]! + 1} wins the table` : 'Payouts'}</h2>
          <ul>{result.payouts.map((chips, i) => chips > 0 && (
            <li key={i}>Player {i + 1} collects {chips} chips{result.hands[i] ? ` · ${result.hands[i]}` : ''}</li>
          ))}</ul>
          <button className="primary strategy-start" onClick={gameOver ? start : next}>{gameOver ? 'Play again' : 'Deal next hand'}</button>
        </section>
      ) : turn !== null && (
        <section className="strategy-panel poker-actions">
          {revealed ? (
            <>
              <div className="poker-private">
                <div><h2>Player {turn + 1}’s turn</h2><p>Choose an action, then pass the phone.</p></div>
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
                <div><h2>Pass to Player {turn + 1}</h2><p>Your cards are hidden until you’re ready.</p></div>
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
