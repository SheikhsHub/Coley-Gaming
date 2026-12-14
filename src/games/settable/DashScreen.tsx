import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useOnlineGame, type OnlineHandle } from '../../online/useOnlineGame';
import type { PlayerProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { TableBoard, type TableFrame } from './TableBoard';
import { changesDashBoard, createDash, DASH_DURATION_MS, dashStatus, dashView, expireDash, playDash, type DashPlayer, type DashPlay, type DashRace, type DashView } from './dashRules';
import { lineIndices, takeTurn, type Counts, type Slide } from './rules';
import type { GameStatus } from '../../engine/types';

const BEST_KEY = 'all-here.dine-in-dash.best';
const clockSeconds = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const tableCount = (count: number) => `${count} ${count === 1 ? 'table' : 'tables'}`;
type Best = { tables: number; points: number };

function readBest(): Best | null {
  try {
    const data = JSON.parse(localStorage.getItem(BEST_KEY) ?? 'null') as Best | null;
    if (data && Number.isSafeInteger(data.tables) && data.tables >= 0 &&
        Number.isSafeInteger(data.points) && data.points >= 0) return data;
  } catch { /* Private or unavailable storage. */ }
  return null;
}

function saveBest(player: DashPlayer): Best {
  const best = readBest();
  if (best && (best.tables > player.tables || (best.tables === player.tables && best.points >= player.points))) return best;
  const next = { tables: player.tables, points: player.points };
  try { localStorage.setItem(BEST_KEY, JSON.stringify(next)); } catch { /* The result is still shown. */ }
  return next;
}

function announceMove(player: DashPlayer) {
  const last = player.last;
  if (last) play(last.served ? 'win' : last.seconds ? 'good' : last.tiles ? 'capture' : 'move', 'settable');
}

export function SoloDash({ onCreateRoom }: { onCreateRoom?: () => void }) {
  const [race, setRace] = useState<DashRace | null>(null);
  const [now, setNow] = useState(0);
  const [best, setBest] = useState(readBest);
  const current = useRef<DashRace | null>(null);
  const finished = race?.players[0]?.finished ?? false;
  const started = race !== null;

  useEffect(() => {
    if (!started || finished) return;
    const interval = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      const active = current.current;
      if (!active || time < active.players[0]!.deadline) return;
      const next = expireDash(active, time);
      current.current = next;
      setRace(next);
      setBest(saveBest(next.players[0]!));
      play('timeout', 'settable');
    }, 100);
    return () => window.clearInterval(interval);
  }, [started, finished]);

  function begin() {
    const time = Date.now();
    const seed = Math.floor(Math.random() * 2 ** 32);
    const next = createDash(1, seed, time + 3000);
    current.current = next;
    setNow(time);
    setRace(next);
  }

  function move(slide: Slide) {
    const active = current.current;
    if (!active) return;
    const next = playDash(active, 0, { slide, sequence: active.players[0]!.sequence, startsAt: active.startsAt }, Date.now());
    if (!next) return;
    current.current = next;
    setRace(next);
    announceMove(next.players[0]!);
  }

  if (!race) return (
    <section className="dash-intro">
      <h2>Dine-In Dash</h2>
      <p>Set as many tables as you can before time runs out.</p>
      <BonusList />
      {best && <p className="dash-best">Personal best · {tableCount(best.tables)} · {best.points} pts</p>}
      <div className="table-buttons">
        <button className="primary" onClick={begin}>Start solo</button>
        {onCreateRoom && <button className="secondary" onClick={onCreateRoom}>Race friends</button>}
      </div>
    </section>
  );

  return <DashBoard key={race.startsAt} view={dashView(race, 0)} status={dashStatus(race)} now={now} mySeat={0} onMove={move} restart={begin} best={best} />;
}

export function DashRoomScreen({ profiles, online, onExit }: { profiles: PlayerProfile[]; online: OnlineHandle; onExit: () => void }) {
  const room = useOnlineGame<DashView, DashPlay>(online, () => null);
  const view = room.session.game;
  const player = view?.player;
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const heard = useRef(player?.sequence ?? 0);
  const lastStart = useRef(view?.startsAt);
  useEffect(() => {
    if (!player) return;
    if (view.startsAt !== lastStart.current) {
      lastStart.current = view.startsAt;
      heard.current = 0;
    }
    if (player.sequence > heard.current) announceMove(player);
    heard.current = player.sequence;
  }, [player, view?.startsAt]);

  function move(slide: Slide) {
    if (pending.current || !player || room.now < view.startsAt || room.now >= player.deadline) return;
    pending.current = true;
    setBusy(true);
    void room.humanMove(online.mySeat, { startsAt: view.startsAt, sequence: player.sequence, slide })?.finally(() => {
      pending.current = false;
      setBusy(false);
    });
  }

  return (
    <main className="play table-screen theme-settable">
      <header className="table-header">
        <button className="ghost" onClick={onExit}>← Room</button>
        <h1>Set the Table</h1>
      </header>
      {view && <DashBoard key={view.startsAt} view={view} status={room.session.status} now={room.now} mySeat={online.mySeat}
        onMove={move} restart={room.restart} profiles={profiles} busy={busy} />}
    </main>
  );
}

function BonusList() {
  return (
    <ul className="dash-bonuses" aria-label="Extra time for matches">
      <li><strong>4</strong> in a row <b>+10s</b></li>
      <li><strong>5</strong> in a row <b>+15s</b></li>
      <li><strong>6</strong> in a row <b>+30s</b></li>
    </ul>
  );
}

/** Bonus flourish: the seconds fly from the board to the clock, then the clock counts up by them. */
export const FLY_MS = 560;
export const COUNT_MS = 700;
const FLOURISH_MS = FLY_MS + COUNT_MS + 250;
const RUN_NAME: Record<number, string> = { 4: 'Four in a row', 5: 'Five in a row', 6: 'Six in a row!' };
type Flourish = { key: number; seconds: number; longest: number; at: number };

/** Seconds of a fresh bonus not yet shown on the clock, `elapsed` ms after it landed. */
export function heldBack(seconds: number, elapsed: number): number {
  if (elapsed < FLY_MS) return seconds;
  if (elapsed >= FLY_MS + COUNT_MS) return 0;
  return Math.ceil(seconds * (1 - (elapsed - FLY_MS) / COUNT_MS));
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Watches the player's moves and runs the flourish clock while one plays. */
function useFlourish(player: DashPlayer | null | undefined) {
  const [flourish, setFlourish] = useState<Flourish | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const seen = useRef(player?.sequence ?? 0);
  const sequence = player?.sequence ?? 0;
  const bonus = player?.last?.seconds ?? 0;
  const longest = player?.last?.longest ?? 0;
  useEffect(() => {
    if (sequence === seen.current) return;
    seen.current = sequence;
    if (bonus > 0 && !reducedMotion()) {
      setFlourish({ key: sequence, seconds: bonus, longest, at: performance.now() });
      setElapsed(0);
    }
  }, [sequence, bonus, longest]);
  useEffect(() => {
    if (!flourish) return;
    let frame = 0;
    const step = () => {
      const t = performance.now() - flourish.at;
      if (t >= FLOURISH_MS) { setFlourish(null); return; }
      setElapsed(t);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [flourish]);
  return { flourish, elapsed, held: flourish ? heldBack(flourish.seconds, elapsed) : 0 };
}

function DashBoard({ view, status, now, mySeat, onMove, restart, profiles, busy, best }: {
  view: DashView;
  status: GameStatus;
  now: number;
  mySeat: number;
  onMove: (slide: Slide) => void;
  restart?: () => void;
  profiles?: PlayerProfile[];
  busy?: boolean;
  best?: Best | null;
}) {
  const [selected, setSelected] = useState(14);
  const player = view.player;
  const { flourish, elapsed, held } = useFlourish(player);
  const runRef = useRef<HTMLElement>(null);
  const clockRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState<CSSProperties>({});
  // Slide animation, as in the puzzle modes: the line glides, matches clear, new pieces drop.
  const [frame, setFrame] = useState<TableFrame | null>(null);
  const frameGoals = useRef<Counts[] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    const run = runRef.current?.getBoundingClientRect();
    const clock = clockRef.current?.getBoundingClientRect();
    const board = boardRef.current?.getBoundingClientRect();
    if (!flourish || !run || !clock || !board) return;
    const fromX = board.left + board.width / 2 - run.left;
    const fromY = board.top + board.height * 0.42 - run.top;
    setPath({
      left: fromX, top: fromY,
      '--fly-x': `${clock.left + clock.width / 2 - run.left - fromX}px`,
      '--fly-y': `${clock.top + clock.height / 2 - run.top - fromY}px`,
    } as CSSProperties);
  }, [flourish]);
  if (!player) return null;
  const table = player.table;

  function animate(slide: Slide) {
    const turn = takeTurn(table, slide, { unlimited: true });
    if (!turn || reducedMotion()) return;
    const size = Math.sqrt(table.board.length);
    const later = (ms: number, next: () => void) => { timer.current = window.setTimeout(next, ms); };
    const end = () => { frameGoals.current = null; setFrame(null); };
    frameGoals.current = player!.goals;
    const motion: Record<number, CSSProperties> = {};
    for (const i of lineIndices(slide, size)) {
      motion[i] = { '--table-from-x': slide.axis === 'row' ? `${-slide.delta * 112}%` : '0%', '--table-from-y': slide.axis === 'column' ? `${-slide.delta * 112}%` : '0%' } as CSSProperties;
    }
    window.clearTimeout(timer.current);
    setFrame({ board: turn.moved, needs: table.needs, motion, key: 1 });
    const { cascades, moved } = turn;
    function showCascade(i: number) {
      const step = cascades[i];
      if (!step || i >= 5) return end();
      setFrame({ board: cascades[i - 1]?.board ?? moved, needs: step.needs, clearing: step.matched, key: i * 2 + 2 });
      later(135, () => {
        const drops = Object.fromEntries(Object.entries(step.drops).map(([index, distance]) => [index, { '--table-from-y': `${-distance * 112}%` } as CSSProperties]));
        setFrame({ board: step.board, needs: step.needs, motion: drops, key: i * 2 + 3 });
        later(175, () => showCascade(i + 1));
      });
    }
    later(150, () => showCascade(0));
  }
  const countdown = clockSeconds(view.startsAt - now);
  // During a flourish the clock holds back the new seconds until they arrive, then counts them on.
  const remainingMs = countdown ? DASH_DURATION_MS : Math.max(0, player.deadline - now - held * 1000);
  const seconds = player.finished ? 0 : clockSeconds(remainingMs);
  const boosting = !!flourish && elapsed >= FLY_MS;
  const done = status.kind !== 'playing';
  const racing = !countdown && !done && seconds > 0;
  const last = player.last;
  const winners = status.kind === 'won' ? status.winners : [];
  const finishTitle = profiles
    ? winners.length > 1 ? 'Tie for first' : `${profiles[winners[0]!]?.name ?? 'Player'} wins!`
    : 'Time’s up!';
  const bonusSeconds = racing ? last?.seconds ?? 0 : 0;
  const feedback = last?.served ? 'Table set!' : last?.longest ? `${last.longest} in a row` : '';

  return (
    <section className="dash-run" aria-label="Dine-In Dash" ref={runRef}>
      <div className="dash-score">
        <div>
          <h2>Dine-In Dash</h2>
          <p>{tableCount(player.tables)} set · {player.points} pts</p>
        </div>
        <div ref={clockRef} className={`table-moves dash-clock${seconds > 0 && seconds <= 10 && !boosting ? ' last' : ''}${boosting ? ' boost' : ''}${flourish ? ` tier-${flourish.seconds}` : ''}`} role="timer" aria-label="Time remaining">
          <strong>{clockText(seconds)}</strong><span>Time left</span>
        </div>
      </div>
      <div className="dash-meter">
        <progress className="dash-progress" aria-label="Time remaining" value={Math.min(DASH_DURATION_MS, player.finished ? 0 : remainingMs)} max={DASH_DURATION_MS} />
        <span className="dash-meter-feedback" role="status">
          {bonusSeconds > 0 && <b className="dash-bonus-pop" key={player.sequence} aria-label={`Plus ${bonusSeconds} seconds`}>+{bonusSeconds}s</b>}
        </span>
      </div>
      {profiles && (
        <ul className="dash-standings" aria-label="Race scores">
          {view.standings.map((entry, i) => (
            <li key={i} className={i === mySeat ? 'dash-self' : undefined} aria-current={i === mySeat ? 'true' : undefined}>
              <strong>{i === mySeat ? 'You' : profiles[i]?.name ?? `Player ${i + 1}`}</strong>
              <span>{tableCount(entry.tables)} · {entry.points} pts</span>
              {(entry.finished || now >= entry.deadline) && <span>Finished</span>}
            </li>
          ))}
        </ul>
      )}
      {countdown > 0 && (
        <div className="dash-countdown" role="status">
          <span>Get ready</span>
          <strong>{countdown}</strong>
        </div>
      )}
      {!countdown && !done && (
        <>
          <p className="table-instruction" id="table-instruction">Table {player.tables + 1} · Slide rows or columns to serve both seats.</p>
          <div className="dash-feedback" role="status">
            <span>{!racing ? 'Your time is up. Waiting for the race to finish.' : feedback}</span>
            {racing && player.streak > 1 && <span>{player.streak} matches in a row</span>}
          </div>
          {racing && <div ref={boardRef}><TableBoard board={frame?.board ?? player.table.board} goals={frame && frameGoals.current ? frameGoals.current : player.goals} needs={frame?.needs ?? player.table.needs}
            frame={frame} selected={selected} setSelected={setSelected} busy={busy} onMove={(slide) => {
              if (frame || !changesDashBoard(player.table.board, slide)) return;
              animate(slide);
              onMove(slide);
            }} /></div>}
          {racing && flourish && elapsed < FLY_MS + 80 && (
            <div key={flourish.key} className={`dash-flourish tier-${flourish.seconds}`} style={path} aria-hidden="true">
              <span>{RUN_NAME[flourish.longest] ?? `${flourish.longest} in a row`}</span>
              <strong>+{flourish.seconds}s</strong>
            </div>
          )}
          <BonusList />
        </>
      )}
      {done && (
        <div className="table-result won dash-result" role="status">
          <h3>{finishTitle}</h3>
          <p>{tableCount(player.tables)} set · {player.points} pts · Best streak {player.bestStreak}</p>
          {best && <p>Personal best · {tableCount(best.tables)} · {best.points} pts</p>}
          {restart ? <button className="primary" onClick={restart}>Race again</button> : <p>The host can start another race.</p>}
        </div>
      )}
    </section>
  );
}
