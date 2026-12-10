import type { CSSProperties } from 'react';
import { SUIT_SYMBOL, cardName, rankOf, suitOf, type Card } from './rules';

const red = (c: Card) => c === 'BJ' || ['H', 'D'].includes(suitOf(c));

export function CardFace({
  card,
  small = false,
  className = '',
  style,
}: {
  card: Card;
  small?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const joker = card === 'BJ' || card === 'LJ';
  return (
    <span className={`sp-card ${small ? 'small' : ''} ${red(card) ? 'red' : ''} ${joker ? 'joker' : ''} ${className}`} style={style} aria-label={cardName(card)} role="img">
      {joker ? (
        <>
          <span className="sp-corner">★</span>
          <span className="sp-joker">{card === 'BJ' ? 'BIG' : 'LITTLE'}<br />JOKER</span>
        </>
      ) : (
        <>
          <span className="sp-corner">
            {rankOf(card)}
            <br />
            {SUIT_SYMBOL[suitOf(card)]}
          </span>
          <span className="sp-pip">{SUIT_SYMBOL[suitOf(card)]}</span>
        </>
      )}
    </span>
  );
}

export function CardBack({ small = true }: { small?: boolean }) {
  return <span className={`sp-card back ${small ? 'small' : ''}`} aria-hidden />;
}
