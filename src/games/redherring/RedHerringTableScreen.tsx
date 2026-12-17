import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel } from '../../ui/GameChrome';
import { colourHex, type PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { shuffle } from '../../engine/rng';
import { MAX_ASSUMPTIONS, displayPuzzleId, revealsLeftForLevel, secondMeaning } from './game';
import { LINKS_TO_WIN, canMove, puzzleOf, redHerringTableRules, type TableLevel } from './table';
import { LEVELS } from './puzzles';
import { Fish, Glyph } from './RedHerringScreen';
import { glyphForTile } from './wordGlyph';
import './redherring.css';

/** Your own solves and misses sound for you; the end-of-round reveal sounds on every screen. */
export function soundFor(e: GameEvent, me?: Seat): SoundName | null {
  if (e.kind === 'reveal') return (e.fell as Seat[]).length ? 'surprise' : 'win';
  if (e.seat !== me) return null;
  return e.kind === 'link' ? 'good' : e.kind === 'miss' ? 'timeout' : null;
}

type Note = { tone: 'good' | 'trap' | 'info'; title: string; text: string } | null;

export function RedHerringTableScreen({
  profiles,
  seats,
  level,
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  level: TableLevel;
  onExit: () => void;
  online?: OnlineHandle;
}) {
  const names = profiles.map((p) => p.name);
  // On one device there is a single person; the other seats are computers.
  const me: Seat = online ? online.mySeat : Math.max(0, seats.findIndex((c) => c.kind === 'human'));
  const config = useMemo(() => ({ seats, options: { level }, timerOn: false, turnSeconds: 0, soundFor: (e: GameEvent) => soundFor(e, me) }), [seats, level, me]);
  const game = useGame(redHerringTableRules, config, false, online);
  const s = game.session.game;
  const puzzle = puzzleOf(s);
  const over = game.session.status.kind !== 'playing';
  const mine = s.boards[me]!;
  const actor: Seat | null = canMove(s, me) ? me : null;

  // Each phone keeps its own tile order; Shuffle only changes yours.
  const [order, setOrder] = useState<string[]>(mine.order);
  useEffect(() => {
    setOrder((cur) => {
      const kept = cur.filter((w) => mine.order.includes(w));
      return kept.length === mine.order.length ? kept : mine.order;
    });
  }, [mine.order]);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => setPicked((cur) => cur.filter((w) => mine.order.includes(w))), [mine.order]);
  // Reveals are private to your phone: 1 in Apprentice, 2 in Tactician, 3 in Grandmaster; spending one only ever changes the tile you tap.
  const [used, setUsed] = useState<string[]>([]);
  const [revealing, setRevealing] = useState(false);
  useEffect(() => {
    setUsed([]);
    setRevealing(false);
  }, [puzzle.id]);
  const reveals = revealsLeftForLevel(puzzle.level, used.length, mine.solved.length);
  const tiles = useMemo(() => new Map(puzzle.tiles.map((t) => [t.w, t])), [puzzle]);

  // Only your own commits speak: the note comes from your own board.
  const [note, setNote] = useState<Note>(null);
  useEffect(() => {
    const n = mine.note;
    if (!n) return;
    if (n.kind === 'link') {
      const unlocked = mine.solved.length === 1 ? ' · Reveal unlocked!' : '';
      setNote({ tone: 'good', title: 'Link locked', text: `${puzzle.links[n.link]!.title}${unlocked}` });
    } else if (n.kind === 'bait') setNote({ tone: 'trap', title: `Double Take, ${puzzle.baits[n.bait]!.title}`, text: puzzle.baits[n.bait]!.why });
    else if (n.kind === 'close') setNote({ tone: 'info', title: 'Three of these share a Link', text: 'One word belongs somewhere else.' });
    else if (n.kind === 'repeat') setNote({ tone: 'info', title: 'Already tried', text: 'That four didn’t cost you again.' });
    else setNote({ tone: 'info', title: 'False assumption', text: 'Those four don’t form a Link.' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine.moves]);

  const tap = (w: string) => {
    if (over || actor === null) return;
    if (revealing) {
      setRevealing(false);
      if (used.includes(w) || reveals < 1) return void setNote({ tone: 'info', title: 'Already checked', text: 'That word has been revealed. No reveal was spent.' });
      setUsed((u) => [...u, w]);
      const two = !!secondMeaning(tiles.get(w)!);
      setNote(two ? { tone: 'info', title: 'Two meanings', text: 'The tile shows its second one.' } : { tone: 'info', title: 'One meaning', text: 'This word has no second meaning. The reveal is used up.' });
      return;
    }
    setPicked((cur) => (cur.includes(w) ? cur.filter((x) => x !== w) : cur.length < 4 ? [...cur, w] : cur));
  };
  const commit = () => {
    if (actor === null || picked.length !== 4) return;
    game.humanMove(actor, { kind: 'commit', words: picked });
  };

  // No Links, words or baits: only who won and how far everyone got.
  const winners = game.session.status.kind === 'won' ? game.session.status.winners : [];
  const shareText = `Double Take at the table: ${winners.map((w) => names[w]).join(' & ') || 'nobody'} won.\n${profiles.map((pr, i) => `${pr.name} ${s.boards[i]!.solved.length}/${LINKS_TO_WIN} Links`).join(' · ')}`;

  const line = over
    ? 'Round over'
    : actor !== null
      ? 'Find a Link'
      : mine.solved.length >= LINKS_TO_WIN
        ? 'All four Links! Waiting for the others.'
        : 'Out of Assumptions. Watch the rest.';

  return (
    <main className="rh-page rh-family rh-table">
      <header className="rh-top">
        <button className="rh-icon rh-back" onClick={onExit} aria-label={online ? 'Back to the room' : 'Back to games'}>
          <span aria-hidden>‹</span>
        </button>
        <div className="rh-brand">
          <span className="rh-mark">
            <Fish />
          </span>
          <span className="rh-word">
            Double <b>Take</b>
          </span>
        </div>
        <span className="rh-mode">Table</span>
      </header>

      <div className="rh-main">
        <div className="rh-meta">
          <span className="rh-id">{displayPuzzleId(puzzle.id)}</span>
          <span className="rh-title">{over ? puzzle.title : ''}</span>
          <span className={`rh-level l${puzzle.level}`}>{LEVELS[puzzle.level]}</span>
        </div>

        <ul className="rh-players">
          {profiles.map((pr, i) => {
            const b = s.boards[i]!;
            return (
              <li key={i} className={`rh-player ${i === me ? 'on' : ''} ${b.left === 0 ? 'out' : ''}`} style={{ '--seat': colourHex(pr.colour) } as CSSProperties}>
                <span className="rh-pname">{pr.name}</span>
                <span className="rh-pscore">
                  {b.solved.length}/{LINKS_TO_WIN}
                </span>
                <span className="rh-prog" role="img" aria-label={`${b.solved.length} of ${LINKS_TO_WIN} Links solved`}>
                  {Array.from({ length: LINKS_TO_WIN }, (_, k) => (
                    <i key={k} className={k < b.solved.length ? 'on' : ''} />
                  ))}
                </span>
                <span className="rh-pips small" aria-label={`${b.left} of ${MAX_ASSUMPTIONS} Assumptions left`}>
                  {Array.from({ length: MAX_ASSUMPTIONS }, (_, k) => (
                    <i key={k} className={k < b.left ? '' : 'spent'} />
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="rh-line" aria-live="polite">
          {line}
        </p>

        <div className="rh-bar">
          <span className="rh-label">
            Assumptions left
            <span className="rh-pips" aria-label={`${mine.left} of ${MAX_ASSUMPTIONS} assumptions left`}>
              {Array.from({ length: MAX_ASSUMPTIONS }, (_, i) => (
                <i key={i} className={i < mine.left ? '' : 'spent'} />
              ))}
            </span>
          </span>
          <span className={`rh-status ${reveals > 0 ? 'on' : ''}`}>
            {mine.solved.length < 1 ? 'Solve 1st Link for Reveal' : `Reveals left: ${reveals}`}
          </span>
        </div>

        <div className={`rh-banner ${note && !over ? `show ${note.tone}` : ''}`} role="status" aria-live="polite">
          {note && !over && (
            <>
              <b>{note.title}</b> {note.text}
            </>
          )}
        </div>

        <div className="rh-solved">
          {over
            ? puzzle.links.map((l, i) => (
                <div key={i} className={`rh-link t${i + 1} ${mine.solved.includes(i) ? '' : 'missed'}`}>
                  <b>{l.title}</b>
                  <span>{l.words.join(' · ')}</span>
                  <small>{mine.solved.includes(i) ? 'You solved it' : 'Shown at the end'}</small>
                </div>
              ))
            : mine.solved.map((link) => {
                const l = puzzle.links[link]!;
                return (
                  <div key={link} className={`rh-link t${link + 1}`}>
                    <b>{l.title}</b>
                    <span>{l.words.join(' · ')}</span>
                  </div>
                );
              })}
        </div>

        {!over && order.length > 0 && (
          <div className="rh-grid" key={puzzle.id}>
            {order.map((w) => {
              const t = tiles.get(w)!;
              const sel = picked.includes(w);
              const second = used.includes(w) ? secondMeaning(t) : null;
              const glyphId = glyphForTile(t, !!second);
              const cls = ['rh-tile', sel ? 'sel' : '', second ? 'revealed' : '', revealing ? 'aimed' : ''].join(' ');
              return (
                <button key={w} className={cls} onClick={() => tap(w)} aria-pressed={sel} disabled={actor === null} aria-label={`${w}${second ? `, also: ${second.text}` : ''}`}>
                  <span className="rh-glyph"><Glyph id={glyphId} size={22} /></span>
                  <span className="rh-tw">{w}</span>
                  <span className="rh-sense">{second ? second.text : ''}</span>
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
            <button
              className={`rh-btn ${revealing ? 'armed' : ''}`}
              aria-pressed={revealing}
              disabled={actor === null || (reveals < 1 && !revealing)}
              title={mine.solved.length < 1 ? 'Solve your first Link to unlock Reveal' : undefined}
              onClick={() => setRevealing((r) => !r)}
            >
              Reveal <span className="rh-count">{mine.solved.length < 1 ? '🔒' : reveals}</span>
            </button>
            <button className="rh-btn rh-primary" disabled={actor === null || picked.length !== 4} onClick={commit}>
              Verify <span className="rh-count">{picked.length}/4</span>
            </button>
          </div>
        )}

        <div className="rh-result">
          <ResultPanel shareText={shareText} status={game.session.status} profiles={profiles} onAgain={game.restart ? () => game.restart?.() : undefined} onExit={onExit}>
            <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.boards[i]!.solved.length}/${LINKS_TO_WIN} Links · ${s.boards[i]!.left} left`).join(' · ')}</p>
          </ResultPanel>
        </div>

        {over && (
          <section className="rh-reveal" aria-label="Who fell for the decoy">
            <h3>Who fell for the decoy</h3>
            <ul>
              {profiles.map((pr, i) => {
                const fell = s.boards[i]!.fell;
                return (
                  <li key={i} className={fell.length ? 'fell' : 'clear'} style={{ '--seat': colourHex(pr.colour) } as CSSProperties}>
                    <b>{names[i]}</b>
                    <span>{fell.length ? `fell for ${fell.map((k) => puzzle.baits[k]!.title).join(' and ')}` : 'saw through it'}</span>
                  </li>
                );
              })}
            </ul>
            {puzzle.baits.map((b) => (
              <div key={b.title} className="rh-trap">
                <b>Double Take: {b.title}</b>
                <span>{b.words.join(' · ')}</span>
                <p>{b.why}</p>
              </div>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
