import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { recordDailyCompletion } from '../../ui/dailyProgress';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle, useNewMatch } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import { colourHex, type PlayerProfile } from '../../ui/players';
import { playChime, type SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { REVEALED, atOf, canMove, cellsOf, clean, crossWordsRules, duelDurationMs, entriesOf, isDuelMode, openCount, puzzleOf, seatSolvedCount, shownLetters, type Entry } from './rules';
import type { CrossMode } from '../options';
import './crosswords.css';

export function soundFor(e: GameEvent): SoundName | null {
  // A found word plays the suite's chime with its wave (see the screen), so no extra sound here.
  return e.kind === 'miss' ? 'timeout' : e.kind === 'win' ? 'win' : null;
}

const key = (x: number, y: number) => y * 1000 + x;
const BEST_KEY = 'allhere.crosswise.best';
const clock = (ms: number) => {
  const t = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
function readBest(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

export function CrossWordsScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  puzzle,
  mode = 'shared',
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  puzzle: string;
  mode?: CrossMode;
}) {
  const names = profiles.map((p) => p.name);
  const duelMs = duelDurationMs(mode);
  const effectiveTimerOn = duelMs !== undefined ? true : timerOn;
  const effectiveTurnSeconds = duelMs !== undefined ? Math.round(duelMs / 1000) : turnSeconds;
  const config = useMemo(
    () => ({ seats, options: { puzzle, mode }, timerOn: effectiveTimerOn, turnSeconds: effectiveTurnSeconds, soundFor }),
    [seats, puzzle, mode, effectiveTimerOn, effectiveTurnSeconds],
  );
  const game = useGame(crossWordsRules, config, false, online);
  const s = game.session.game;
  const duel = isDuelMode(s);
  const over = game.session.status.kind !== 'playing';
  const p = puzzleOf(s);
  const entries = useMemo(() => entriesOf(p), [p]);
  const width = p.grid[0]!.length;

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const viewerSeat: Seat = online ? online.mySeat : (humans[0] ?? 0);
  const myBoard = duel ? (s.boards?.[viewerSeat] ?? entries.map(() => false)) : null;
  const isEntrySolved = (i: number): boolean => (duel ? Boolean(myBoard?.[i]) : s.solved[i] !== null);
  const shown = useMemo(() => shownLetters(s, duel ? viewerSeat : undefined), [s, duel, viewerSeat]);

  const [sel, setSel] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const input = useRef<HTMLInputElement>(null);
  // The finish clock: starts with the board, stops when the last word falls.
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [finish, setFinish] = useState<{ ms: number; best: number; record: boolean } | null>(null);
  useNewMatch(over, () => {
    setSel(null);
    setDrafts({});
    setStartedAt(Date.now());
    setFinish(null);
  });
  useEffect(() => {
    if (over) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [over]);
  useEffect(() => {
    if (!over || finish) return;
    recordDailyCompletion('crosswords');
    const ms = Date.now() - startedAt;
    const bests = readBest();
    const prev = bests[p.id];
    const record = prev === undefined || ms < prev;
    if (record) {
      try {
        localStorage.setItem(BEST_KEY, JSON.stringify({ ...bests, [p.id]: ms }));
      } catch {
        /* storage blocked */
      }
    }
    setFinish({ ms, best: record ? ms : prev!, record: record && prev !== undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);
  const best = readBest()[p.id];

  // The stadium wave: when a word falls, its letters rise one after another and settle.
  const trackedSolved = duel ? myBoard!.map((done) => (done ? viewerSeat : null)) : s.solved;
  const prevSolved = useRef(trackedSolved);
  const [waves, setWaves] = useState<Map<number, 'found' | 'revealed'>>(new Map());
  useEffect(() => {
    const before = prevSolved.current;
    prevSolved.current = trackedSolved;
    if (before.length !== trackedSolved.length) return;
    const fresh = new Map<number, 'found' | 'revealed'>();
    trackedSolved.forEach((by, i) => {
      if (by !== null && before[i] === null) fresh.set(i, by === REVEALED ? 'revealed' : 'found');
    });
    if (!fresh.size) return;
    if ([...fresh.values()].includes('found')) playChime('crosswords');
    setWaves((w) => new Map([...w, ...fresh]));
    const t = setTimeout(() => setWaves((w) => {
      const next = new Map(w);
      fresh.forEach((_, i) => next.delete(i));
      return next;
    }), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.solved, s.boards]);
  const waveAt = new Map<number, { i: number; kind: 'found' | 'revealed' }>();
  waves.forEach((kind, e) => cellsOf(entries[e]!).forEach(([x, y], i) => waveAt.set(key(x, y), { i, kind })));

  const actor: Seat | null = online
    ? (canMove(s, online.mySeat) ? online.mySeat : null)
    : duel
      ? (canMove(s, viewerSeat) ? viewerSeat : null)
      : game.isHumanTurn && game.seat !== null
        ? game.seat
        : null;
  const shared = !online && !duel && humans.length > 1;
  const me = online?.mySeat;
  const at = atOf(s);
  const mySolvedCount = duel ? seatSolvedCount(s, viewerSeat) : entries.length - openCount(s);

  // A word that has fallen can't stay selected: move on to the next open one.
  useEffect(() => {
    if (sel !== null && isEntrySolved(sel)) setSel(nextOpen(sel));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, mySolvedCount]);

  const nextOpen = (from: number, step = 1): number | null => {
    for (let k = 1; k <= entries.length; k++) {
      const i = (((from + k * step) % entries.length) + entries.length) % entries.length;
      if (!isEntrySolved(i)) return i;
    }
    return null;
  };

  const entriesAt = (x: number, y: number) => entries.flatMap((e, i) => (cellsOf(e).some(([cx, cy]) => cx === x && cy === y) ? [i] : []));
  const tapCell = (x: number, y: number) => {
    const here = entriesAt(x, y);
    if (!here.length) return;
    const open = here.filter((i) => !isEntrySolved(i));
    const pool = open.length ? open : here;
    // Tapping inside the selected word again flips to the crossing word, if there is one.
    const pick = sel !== null && pool.includes(sel) ? (pool.find((i) => i !== sel) ?? sel) : pool[0]!;
    setSel(pick);
    input.current?.focus({ preventScroll: true });
  };

  const selEntry: Entry | null = sel !== null ? entries[sel]! : null;
  const selCells = new Set(selEntry ? cellsOf(selEntry).map(([x, y]) => key(x, y)) : []);
  const draft = sel !== null ? (drafts[sel] ?? '') : '';
  const typedAt = new Map<number, string>();
  if (selEntry) cellsOf(selEntry).forEach(([x, y], k) => draft[k] && typedAt.set(key(x, y), draft[k]!));
  const numbers = new Map(entries.map((e) => [key(e.x, e.y), e.n]));
  const solverOf = new Map<number, Seat>();
  entries.forEach((e, i) => {
    const by = duel ? (myBoard?.[i] ? viewerSeat : null) : s.solved[i];
    if (by !== null && by !== undefined && by !== REVEALED) cellsOf(e).forEach(([x, y]) => solverOf.set(key(x, y), by));
  });

  const done = mySolvedCount;
  const line = over
    ? 'Game over'
    : duel
      ? actor !== null
        ? `Head-to-Head · Solve as many words as you can before the clock hits 0:00`
        : `Board complete! Waiting for the others or the clock.`
      : actor !== null
        ? `${shared ? `${names[actor]}: ` : ''}pick a clue and type the answer`
        : me !== undefined && s.locked.includes(me)
          ? 'Not that one. You sit out until a word falls.'
          : `${names[s.turn]} is solving…`;

  const type = (raw: string) => {
    if (sel === null || !selEntry) return;
    setDrafts((d) => ({ ...d, [sel]: clean(raw).slice(0, selEntry.answer.length) }));
  };
  const check = () => {
    if (actor === null || sel === null || !selEntry || draft.length !== selEntry.answer.length) return;
    game.humanMove(actor, { kind: 'word', e: sel, text: draft, at });
    setDrafts((d) => ({ ...d, [sel]: '' }));
  };

  const clueList = (dir: 'a' | 'd') =>
    entries
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.dir === dir)
      .sort((a, b) => a.e.n - b.e.n)
      .map(({ e, i }) => {
        const by = duel ? (myBoard?.[i] ? viewerSeat : null) : (s.solved[i] ?? null);
        return (
          <li key={i}>
            <button className={`cw-clue ${sel === i ? 'on' : ''} ${by !== null ? 'done' : ''}`} onClick={() => setSel(i)}>
              <b>{e.n}</b>
              <span>
                {e.clue} <em>({e.answer.length})</em>
                {by !== null && (
                  <small>
                    {e.answer} · {by === REVEALED ? 'revealed' : names[by]}
                  </small>
                )}
              </span>
            </button>
          </li>
        );
      });

  return (
    <main className="play theme-crosswords cw-page">
      <div className="play-bar">
        <button className="re-back" onClick={onExit}>
          ‹ {online ? 'Room' : 'Games'}
        </button>
        <h1>{duel ? `Crosswise · Head-to-Head` : 'Crosswise'}</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((pr, i) => (
          <li key={i} className={`dm-seat ${!over && (duel ? i === viewerSeat : online ? canMove(s, i) && i === me : game.seat === i) ? 'active' : ''}`} style={seatStyle(pr)}>
            <span className="seat-badge small">
              <Icon id={pr.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{pr.name}</span>
              <span className="chip-sub">
                {duel ? `${seatSolvedCount(s, i)}/${entries.length} words · ${s.scores[i]} pts` : s.scores[i]}
                {!over && !duel && s.locked.includes(i) ? ' · sitting out' : ''}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <TurnTimer remaining={game.remaining} total={effectiveTurnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart ? () => game.restart?.() : undefined} onExit={onExit}>
        <p className="result-sub">
          {profiles
            .map((pr, i) => (duel ? `${pr.name} ${seatSolvedCount(s, i)}/${entries.length} words (${s.scores[i]} pts)` : `${pr.name} ${s.scores[i]}`))
            .join(' · ')}
        </p>
        {finish && !duel && (
          <p className="cw-finish">
            {finish.record ? 'New best! ' : ''}Finished in <b>{clock(finish.ms)}</b>
            {!finish.record && ` · Best ${clock(finish.best)}`}
          </p>
        )}
      </ResultPanel>

      <p className="cw-meta">
        {p.title} · {done} of {entries.length} words{duel && game.remaining !== null ? ` · ${clock(game.remaining)} left` : ` · ${clock((over && finish ? finish.ms : now - startedAt))}`}
        {!duel && best !== undefined && ` · best ${clock(best)}`}
      </p>
      <div className="cw-grid" style={{ '--cols': width } as CSSProperties} role="grid" aria-label={`${p.title} crossword`}>
        {p.grid.flatMap((row, y) =>
          Array.from(row, (ch, x) => {
            const k = key(x, y);
            if (ch === '#') return <span key={k} className="cw-block" aria-hidden />;
            const letter = shown.get(k) ?? typedAt.get(k) ?? '';
            const by = solverOf.get(k);
            const wave = waveAt.get(k);
            const style = { ...(by !== undefined ? { '--fill': colourHex(profiles[by]!.colour) } : {}), ...(wave ? { '--i': wave.i } : {}) } as CSSProperties;
            const cls = ['cw-cell', shown.has(k) ? (by !== undefined ? 'solved' : 'revealed') : typedAt.has(k) ? 'typed' : '', selCells.has(k) ? 'sel' : '', wave ? `wave ${wave.kind}` : ''].join(' ');
            return (
              <button key={k} className={cls} style={style} onClick={() => tapCell(x, y)} aria-label={`Row ${y + 1}, column ${x + 1}${letter ? `, ${letter}` : ''}`}>
                {numbers.has(k) && <i>{numbers.get(k)}</i>}
                {letter}
              </button>
            );
          }),
        )}
      </div>

      {!over && (
        <section className="cw-bar" aria-live="polite">
          {selEntry && sel !== null ? (
            <>
              <div className="cw-barhead">
                <button className="cw-step" aria-label="Previous clue" onClick={() => setSel(nextOpen(sel, -1))}>
                  ‹
                </button>
                <span>
                  {selEntry.n} {selEntry.dir === 'a' ? 'Across' : 'Down'} · {selEntry.answer.length} letters
                </span>
                <button className="cw-step" aria-label="Next clue" onClick={() => setSel(nextOpen(sel))}>
                  ›
                </button>
              </div>
              <p className="cw-cluetext">{selEntry.clue}</p>
              <div className="cw-boxes" aria-hidden onClick={() => input.current?.focus()}>
                {cellsOf(selEntry).map(([x, y], k) => {
                  const hint = shown.get(key(x, y));
                  return (
                    <span key={k} className={draft[k] ? 'filled' : hint ? 'hint' : ''}>
                      {draft[k] ?? hint ?? ''}
                    </span>
                  );
                })}
              </div>
              <div className="cw-entry">
                <input
                  ref={input}
                  value={draft}
                  onChange={(ev) => type(ev.target.value)}
                  onKeyDown={(ev) => ev.key === 'Enter' && check()}
                  placeholder="Type the answer"
                  aria-label={`Answer for ${selEntry.n} ${selEntry.dir === 'a' ? 'Across' : 'Down'}`}
                  autoCapitalize="characters"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={actor === null}
                />
                <button className="primary" disabled={actor === null || draft.length !== selEntry.answer.length} onClick={check}>
                  Check
                </button>
              </div>
            </>
          ) : (
            <p className="cw-cluetext">Tap a square or a clue to start.</p>
          )}
          {actor !== null && !duel && (
            <button className="secondary cw-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at })}>
              Pass
            </button>
          )}
        </section>
      )}

      <div className="cw-lists">
        <section>
          <h2>Across</h2>
          <ol>{clueList('a')}</ol>
        </section>
        <section>
          <h2>Down</h2>
          <ol>{clueList('d')}</ol>
        </section>
      </div>
    </main>
  );
}
