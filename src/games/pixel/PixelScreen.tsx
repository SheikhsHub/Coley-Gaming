import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { BLOCKS, CARDS, STEPS, atOf, canMove, cardOf, pixelRules, pointsAt, type PixelCat, type PixelResult } from './rules';
import { PIXEL_CATS } from './pictures';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'miss' ? 'timeout' : e.kind === 'sharpen' ? 'move' : e.kind === 'solved' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

const catName = (id: string) => PIXEL_CATS.find(([c]) => c === id)?.[1] ?? id;

/** The picture drawn as `blocks` big squares across (0 = the full picture). */
function Pixelated({ src, blocks }: { src: string; blocks: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    setImg(null);
    const im = new Image();
    im.onload = () => setImg(im);
    im.src = src;
  }, [src]);
  useEffect(() => {
    const c = ref.current;
    if (!c || !img) return;
    const w = 320;
    const h = Math.round((img.naturalHeight / img.naturalWidth) * w) || w;
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) return;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    if (!blocks) {
      g.imageSmoothingEnabled = true;
      g.drawImage(img, 0, 0, w, h);
      return;
    }
    const sw = blocks;
    const sh = Math.max(1, Math.round((h / w) * blocks));
    const tmp = document.createElement('canvas');
    tmp.width = sw;
    tmp.height = sh;
    const t = tmp.getContext('2d');
    if (!t) return;
    t.fillStyle = '#fff';
    t.fillRect(0, 0, sw, sh);
    t.drawImage(img, 0, 0, sw, sh);
    g.imageSmoothingEnabled = false;
    g.drawImage(tmp, 0, 0, w, h);
  }, [img, blocks]);
  return <canvas ref={ref} className="px-canvas" role="img" aria-label={blocks ? 'Blurry picture' : 'The picture'} />;
}

export function PixelScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  pictures,
  cat,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  pictures: number;
  cat: PixelCat;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<PixelResult | null>(null);
  const [text, setText] = useState('');
  const config = useMemo(() => ({ seats, options: { pictures, cat }, timerOn, turnSeconds, soundFor }), [seats, pictures, cat, timerOn, turnSeconds]);
  const game = useGame(pixelRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.last.card}:${s.idx}:${s.result.kind}` : null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (s.last && lastKey !== seen.current) {
      seen.current = lastKey;
      setShown(s.last);
    }
  }, [s.last, lastKey]);
  useEffect(() => {
    if (!online || !shown || over) return;
    const t = setTimeout(() => setShown(null), 3500);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  // Load the next picture early.
  useEffect(() => {
    const next = CARDS[s.deck[s.idx + 1] ?? -1];
    if (next) new Image().src = next.img;
  }, [s.deck, s.idx]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const actor: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  useEffect(() => setText(''), [s.idx, actor]);
  const card = cardOf(s);
  const shared = !online && humans.length > 1;
  const me = online?.mySeat;
  const status = (i: number) => (s.out.includes(i) ? 'out ✗' : s.passed.includes(i) ? 'wants sharper' : 'looking…');

  const line = over
    ? 'Game over'
    : shown
      ? shown.winner === null
        ? 'Nobody got it'
        : `${names[shown.winner]} got it!`
      : actor !== null
        ? `${shared ? `${names[actor]}: ` : ''}name it now for ${pointsAt(s.step)}, or ask for sharper`
        : me !== undefined && s.out.includes(me)
          ? 'Wrong answer. You sit out this picture.'
          : me !== undefined && s.passed.includes(me)
            ? 'Waiting for the others before it sharpens…'
            : 'Looking…';

  const submit = () => {
    if (actor === null || !text.trim()) return;
    game.humanMove(actor, { kind: 'answer', text, at: atOf(s) });
    setText('');
  };

  const shownCard = shown ? CARDS[shown.card]! : null;

  return (
    <main className="play theme-pixel">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Pixel Rewind</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((p, i) => (
          <li key={i} className={`dm-seat ${!over && !shown && canMove(s, i) ? 'active' : ''}`} style={seatStyle(p)}>
            <span className="seat-badge small">
              <Icon id={p.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{p.name}</span>
              <span className="chip-sub">
                {s.scores[i]}
                {over || shown ? '' : ` · ${status(i)}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {shown && shownCard ? (
        <section className="ff-card px-card reveal" aria-live="polite">
          <p className="ff-kicker">{catName(shownCard.cat)}</p>
          <img className="px-full" src={shownCard.img} alt={shownCard.a} />
          <p className="rm-stamp">{shownCard.a}</p>
          <ul className="ff-results">
            {shown.winner !== null && (
              <li className="ok">
                {names[shown.winner]} on step {shown.step + 1} +{shown.gain}
              </li>
            )}
            {shown.misses.map((m, i) => (
              <li key={i} className="no">
                {names[m.seat]} said “{m.guess}”
              </li>
            ))}
          </ul>
          {!over && !online && (
            <button className="primary" onClick={() => setShown(null)}>
              Next picture
            </button>
          )}
        </section>
      ) : (
        !over && (
          <>
            <section className="ff-card px-card">
              <p className="ff-kicker">
                Picture {s.idx + 1} of {s.total} · {catName(card.cat)} · step {s.step + 1} of {STEPS}
              </p>
              <Pixelated src={card.img} blocks={BLOCKS[s.step]!} />
              {s.step >= 3 && card.hint && <p className="px-hint">Hint: {card.hint}</p>}
              <p className="ff-stakes">Right now: +{pointsAt(s.step)} · wrong: you sit out this picture</p>
              {s.misses.length > 0 && (
                <ul className="rm-misses">
                  {s.misses.map((m, i) => (
                    <li key={i}>
                      {names[m.seat]}: “{m.guess}” ✗
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {actor !== null && (
              <form
                className="rm-answer"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder="What is it?" aria-label="Your answer" maxLength={60} autoComplete="off" autoCapitalize="off" />
                <div className="rm-buttons">
                  <button type="submit" className="primary" disabled={!text.trim()}>
                    Answer
                  </button>
                  <button type="button" className="rm-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at: atOf(s) })}>
                    {s.step < STEPS - 1 ? 'Sharper' : 'Give up'}
                  </button>
                </div>
              </form>
            )}
          </>
        )
      )}
    </main>
  );
}
