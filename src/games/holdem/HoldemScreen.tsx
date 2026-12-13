import { useState } from 'react';
import { cryptoRng } from '../../engine/rng';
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
        <section className="strategy-panel">
          <p>Make the best five-card hand using your two private cards and the five shared cards, or win the pot when everyone else folds.</p>
          <fieldset className="strategy-options"><legend>Players on this device</legend>
            <div className="actions">
              {[2, 3, 4].map((count) => <button key={count} className="chip" aria-pressed={players === count} onClick={() => setPlayers(count)}>{count} players</button>)}
            </div>
          </fieldset>
          <p>Pass the screen on each turn. Everyone starts with 200 play chips. Blinds are 5 and 10. Bets and raises are fixed at 10 before and on the flop, then 20 on the turn and river.</p>
          <button className="primary strategy-start" onClick={start}>Deal cards</button>
        </section>
      </main>
    );
  }

  const { turn, result, seats, dealer, board, street } = hand;
  const playersWithChips = seats.flatMap((seat, i) => seat.chips > 0 ? [i] : []);
  const gameOver = Boolean(result && playersWithChips.length === 1);
  const pot = (result?.payouts ?? seats.map((seat) => seat.paid)).reduce((sum, amount) => sum + amount, 0);
  const act = (action: PokerAction) => {
    setRevealed(false);
    setHand((current) => current ? actInHoldem(current, action) : current);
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
        <p className="poker-pot"><strong>{result ? 'Hand complete' : street}</strong> <span>{pot} chips in the pot</span></p>
        <div className="poker-cards" aria-label="Shared cards">
          {Array.from({ length: 5 }, (_, i) => board[i]
            ? <CardFace key={i} card={board[i]!} small />
            : <span key={i} className="poker-empty" aria-hidden />)}
        </div>
        <ul className="poker-seats">
          {seats.map((seat, i) => (
            <li key={i} className={turn === i ? 'current' : ''}>
              <strong>Player {i + 1}{dealer === i && ' · Dealer'}</strong>
              <span>{seat.chips} chips{seat.folded && (seat.hand.length ? ' · Folded' : ' · Out')}</span>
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
        <section className="strategy-panel poker-actions">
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
              <h2>Player {turn + 1}’s turn</h2>
              <div className="poker-cards" aria-label="Your private cards">
                {seats[turn]!.hand.map((card) => <CardFace card={card} key={card} small />)}
              </div>
              <div className="actions">
                {optionsForPoker(hand).map(({ action, label }) => <button key={action} className={action === 'fold' ? 'chip' : 'primary'} onClick={() => act(action)}>{label}</button>)}
              </div>
            </>
          ) : (
            <>
              <h2>Pass to Player {turn + 1}</h2>
              <div className="poker-cards"><CardBack /><CardBack /></div>
              <button className="primary strategy-start" onClick={() => setRevealed(true)}>Show my hand</button>
            </>
          )}
        </section>
      )}
    </main>
  );
}
