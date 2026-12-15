import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer } from '../../ui/GameChrome';
import { colourHex, type PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { shuffle } from '../../engine/rng';
import { MAX_ASSUMPTIONS, entangled } from './game';
import { LINK_POINTS, atOf, canMove, puzzleOf, redHerringFamilyRules } from './family';
import { LEVELS } from './puzzles';
import { Fish, Glyph } from './RedHerringScreen';
import './redherring.css';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'link' ? 'good' : e.kind === 'bait' || e.kind === 'miss' || e.kind === 'close' ? 'timeout' : e.kind === 'win' ? 'win' : null;
}

type Note = { tone: 'good' | 'trap' | 'info'; title: string; text: string } | null;

export function RedHerringFamilyScreen({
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
  const names = profiles.map((p) => p.name);
  const config = useMemo(() => ({ seats, options: {}, timerOn, turnSeconds, soundFor }), [seats, timerOn, turnSeconds]);
  const game = useGame(redHerringFamilyRules, config, false, online);
  const s = game.session.game;
  const puzzle = puzzleOf(s);
  const over = game.session.status.kind !== 'playing';
  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const me = online?.mySeat;
  const actor: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  const shared = !online && humans.length > 1;

  // Each phone keeps its own tile order; Shuffle only changes yours.
  const [order, setOrder] = useState<string[]>(s.order);
  useEffect(() => {
    setOrder((cur) => {
      const kept = cur.filter((w) => s.order.includes(w));
      return kept.length === s.order.length ? kept : s.order;
    });
  }, [s.order]);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => setPicked((cur) => cur.filter((w) => s.order.includes(w))), [s.order]);
  const pulls = useMemo(() => entangled(puzzle, picked, order), [puzzle, picked, order]);
  const tiles = useMemo(() => new Map(puzzle.tiles.map((t) => [t.w, t])), [puzzle]);

  // What just happened: everyone sees a Link taken; only you see your own misses and traps.
  const [note, setNote] = useState<Note>(null);
  const last = game.session.lastEvents ?? [];
  useEffect(() => {
    for (const e of last) {
      const seat = e.seat as Seat | undefined;
      const mine = online ? seat === me : true;
      const who = seat !== undefined ? names[seat] : '';
      if (e.kind === 'link') setNote({ tone: 'good', title: `${who} locked a Link`, text: puzzle.links[e.link as number]!.title });
      else if (e.kind === 'bait' && mine) {
        const b = puzzle.baits[e.bait as number]!;
        setNote({ tone: 'trap', title: `${shared ? `${who}: ` : ''}Red Herring, ${b.title}`, text: b.why });
      } else if (e.kind === 'close' && mine) setNote({ tone: 'info', title: `${shared ? `${who}: ` : ''}Three of these share a Link`, text: 'One word belongs somewhere else.' });
      else if (e.kind === 'miss' && mine) setNote({ tone: 'info', title: `${shared ? `${who}: ` : ''}False assumption`, text: e.timeout ? 'Time ran out.' : 'Those four don’t form a Link.' });
      else if (e.kind === 'repeat' && mine) setNote({ tone: 'info', title: 'Already tried', text: 'That four didn’t cost you again.' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);

  const tap = (w: string) => {
    if (over || actor === null) return;
    setPicked((cur) => (cur.includes(w) ? cur.filter((x) => x !== w) : cur.length < 4 ? [...cur, w] : cur));
  };
  const commit = () => {
    if (actor === null || picked.length !== 4) return;
    game.humanMove(actor, { kind: 'commit', words: picked, at: atOf(s) });
  };

  const line = over
    ? 'Game over'
    : actor !== null
      ? `${shared ? `${names[actor]}: ` : ''}find a Link`
      : me !== undefined && !canMove(s, me)
        ? 'Out of Assumptions. Watch the rest.'
        : `${names[s.turn]} is choosing…`;

  return (
    <main className="rh-page rh-family">
      <header className="rh-top">
        <button className="rh-icon rh-back" onClick={onExit} aria-label={online ? 'Back to the room' : 'Back to games'}>
          <span aria-hidden>‹</span>
        </button>
        <div className="rh-brand">
          <span className="rh-mark">
            <Fish />
          </span>
          <span className="rh-word">
            Red <b>Herring</b>
          </span>
        </div>
        <span className="rh-mode">Family</span>
      </header>

      <div className="rh-main">
        <div className="rh-meta">
          <span className="rh-id">{puzzle.id}</span>
          <span className="rh-title">{puzzle.title}</span>
          <span className={`rh-level l${puzzle.level}`}>{LEVELS[puzzle.level]}</span>
        </div>

        <ul className="rh-players">
          {profiles.map((pr, i) => (
            <li key={i} className={`rh-player ${!over && (online ? i === me : game.seat === i) ? 'on' : ''} ${s.left[i] === 0 ? 'out' : ''}`} style={{ '--seat': colourHex(pr.colour) } as CSSProperties}>
              <span className="rh-pname">{pr.name}</span>
              <span className="rh-pscore">{s.scores[i]}</span>
              <span className="rh-pips small" aria-label={`${s.left[i]} of ${MAX_ASSUMPTIONS} Assumptions left`}>
                {Array.from({ length: MAX_ASSUMPTIONS }, (_, k) => (
                  <i key={k} className={k < s.left[i]! ? '' : 'spent'} />
                ))}
              </span>
            </li>
          ))}
        </ul>
        <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
        <p className="rh-line" aria-live="polite">
          {line}
        </p>

        <div className={`rh-banner ${note ? `show ${note.tone}` : ''}`} role="status" aria-live="polite">
          {note && (
            <>
              <b>{note.title}</b> {note.text}
            </>
          )}
        </div>

        <div className="rh-solved">
          {s.found.map(({ link, by }) => {
            const l = puzzle.links[link]!;
            return (
              <div key={link} className={`rh-link t${link + 1} ${by === null ? 'missed' : ''}`}>
                <b>{l.title}</b>
                <span>{l.words.join(' · ')}</span>
                <small>{by === null ? 'Shown at the end' : `${names[by]} · +${LINK_POINTS[link]}`}</small>
              </div>
            );
          })}
        </div>

        {order.length > 0 && (
          <div className="rh-grid" key={puzzle.id}>
            {order.map((w) => {
              const t = tiles.get(w)!;
              const sel = picked.includes(w);
              const by = pulls.get(w);
              const flipped = !!t.g && sel;
              const glyph = t.g ? t.g[flipped ? 1 : 0] : null;
              const sense = t.s ? t.s[flipped ? 1 : 0] : '';
              const cls = ['rh-tile', sel ? 'sel' : '', by ? 'tangled' : '', flipped ? 'flip' : '', t.g ? 'anchor' : ''].join(' ');
              return (
                <button key={w} className={cls} onClick={() => tap(w)} aria-pressed={sel} disabled={actor === null} aria-label={`${w}${sense ? `, ${sense}` : ''}${by ? `, entangled with ${by}` : ''}`}>
                  <span className="rh-glyph">{by ? <Glyph id="spark" size={16} /> : glyph ? <Glyph id={glyph} /> : null}</span>
                  <span className="rh-tw">{w}</span>
                  <span className="rh-sense">{by ? `↔ ${by}` : sense}</span>
                </button>
              );
            })}
          </div>
        )}

        {!over && (
          <div className="rh-controls">
            <button className="rh-btn" onClick={() => setOrder((o) => shuffle(o, Math.random))}>
              Shuffle
            </button>
            <button className="rh-btn" disabled={!picked.length} onClick={() => setPicked([])}>
              Deselect
            </button>
            <button className="rh-btn rh-primary" disabled={actor === null || picked.length !== 4} onClick={commit}>
              Commit Link <span className="rh-count">{picked.length}/4</span>
            </button>
          </div>
        )}

        <div className="rh-result">
          <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart ? () => game.restart?.() : undefined} onExit={onExit}>
            <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</p>
          </ResultPanel>
        </div>
        {over &&
          puzzle.baits.map((b) => (
            <div key={b.title} className="rh-trap">
              <b>Red Herring: {b.title}</b>
              <span>{b.words.join(' · ')}</span>
              <p>{b.why}</p>
            </div>
          ))}
      </div>
    </main>
  );
}
