import { useState, type CSSProperties } from 'react';
import { cryptoRng } from '../../engine/rng';
import { canPlace, cardLabel, isRed, solitaireRules, SUITS, type SolitaireCard, type SolitaireState, type Source, type Target } from './rules';
import { Confetti } from '../../ui/Confetti';
import '../sprint-games.css';

const deal = () => solitaireRules.setup(1, {}, cryptoRng());
function matching(a: Source | null, b: Source) {
  return a?.pile === b.pile && (a.pile === 'waste' || (b.pile === 'tableau' && a.column === b.column && a.index === b.index));
}

export function SolitaireScreen({ onExit }: { onExit: () => void }) {
  const [history, setHistory] = useState<SolitaireState[]>(() => [deal()]);
  const [selected, setSelected] = useState<Source | null>(null);
  const s = history.at(-1)!;
  const won = solitaireRules.currentSeat(s) === null;
  const apply = (move: Parameters<typeof solitaireRules.applyMove>[2]) => {
    setHistory([...history, solitaireRules.applyMove(s, 0, move, cryptoRng()).state]);
    setSelected(null);
  };
  const target = (to: Target) => {
    if (!won && selected && canPlace(s, selected, to)) {
      apply({ kind: 'move', from: selected, to });
      return true;
    }
    return false;
  };
  const choose = (from: Source) => {
    if (won) return;
    if (from.pile === 'tableau' && target({ pile: 'tableau', column: from.column })) return;
    setSelected(matching(selected, from) ? null : from);
  };
  const cardButton = (card: SolitaireCard, source: Source, label: string, style?: CSSProperties, key?: number) => (
    <button key={key} className={'solo-card' + (isRed(card) ? ' solo-red' : '')} style={style}
      aria-label={label + ', ' + cardLabel(card)} aria-pressed={matching(selected, source)}
      onClick={() => choose(source)}>{cardLabel(card)}</button>
  );
  return (
    <main className="play theme-gofish sprint-game solo-game">
      <div className="play-bar"><button className="ghost" onClick={onExit}>← Games</button><h1>Solitaire</h1></div>
      <div className="sprint-controls">
        <button className="secondary" disabled={history.length < 2} onClick={() => { setHistory(history.slice(0, -1)); setSelected(null); }}>Undo</button>
        <button className="secondary" onClick={() => { setHistory([deal()]); setSelected(null); }}>New deal</button>
      </div>
      <Confetti active={won} />
      {won && <section className="result" role="status"><h2>You cleared the table</h2><p>All 52 cards reached the foundations.</p></section>}
      <p className="note">Tap a card or run, then tap its destination. Build each suit from ace to king.</p>
      <section className="solo-top" aria-label="Stock, waste and foundations">
        <button className="solo-card solo-back" aria-label={s.stock.length ? 'Draw card' : 'Recycle waste'} disabled={won || (!s.stock.length && !s.waste.length)}
          onClick={() => apply({ kind: 'draw' })}>{s.stock.length || '↻'}</button>
        {s.waste.length ? cardButton(s.waste.at(-1)!, { pile: 'waste' }, 'Waste') : <span className="solo-card solo-empty" aria-label="Empty waste">—</span>}
        <span aria-hidden="true" />
        {s.foundations.map((pile, column) => <button key={column} className={'solo-card solo-foundation' + (column % 2 ? ' solo-red' : '')}
          aria-label={'Foundation ' + SUITS[column] + (pile.length ? ', ' + cardLabel(pile.at(-1)!) : ', empty')}
          disabled={!selected || !canPlace(s, selected, { pile: 'foundation', column })}
          onClick={() => target({ pile: 'foundation', column })}>{pile.length ? cardLabel(pile.at(-1)!) : SUITS[column]}</button>)}
      </section>
      <section className="solo-table" aria-label="Tableau">
        {s.tableau.map((pile, column) => <div key={column} className="solo-column" role="group" aria-label={'Column ' + (column + 1)}
          style={{ '--down': pile.filter(card => !card.up).length, '--up': pile.filter(card => card.up).length } as CSSProperties}>
          {!pile.length && <button className="solo-card solo-empty" aria-label={'Empty column ' + (column + 1)} onClick={() => target({ pile: 'tableau', column })}>K</button>}
          {pile.map((card, index) => {
            const down = pile.filter(card => !card.up).length;
            const style = { top: index < down ? index * 12 : down * 12 + (index - down) * 25 };
            return card.up
              ? cardButton(card, { pile: 'tableau', column, index }, 'Column ' + (column + 1), style, index)
              : <span key={index} style={style} className="solo-card solo-back" aria-label="Face down" />;
          })}
        </div>)}
      </section>
      <details className="sprint-panel"><summary>How to play</summary>
        <p>Build the columns down in alternating colors. Only a king or a run starting with a king can fill an empty column.</p>
        <p>Draw one card at a time. The top waste card is playable. Recycle the waste when the stock is empty.</p>
      </details>
    </main>
  );
}
