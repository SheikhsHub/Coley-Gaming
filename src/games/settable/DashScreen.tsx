import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useOnlineGame, type OnlineHandle } from '../../online/useOnlineGame';
import type { PlayerProfile } from '../../ui/players';
import { play, playDashTick } from '../../ui/sound';
import { Confetti } from '../../ui/Confetti';
import { recordDailyCompletion } from '../../ui/dailyProgress';
import { TableBoard, type TableFrame } from './TableBoard';
import { changesDashBoard, createDash, DASH_DURATION_MS, dashStatus, dashView, expireDash, playDash, type DashPlayer, type DashPlay, type DashRace, type DashView } from './dashRules';
import { lineIndices, takeTurn, type Counts, type Slide } from './rules';
import type { GameStatus } from '../../engine/types';
import { dailyDashSeed } from './dashPuzzles';
import { todayKey } from './puzzles';
import { dailyDashScore, dailyStreak, puzzleLink, saveDailyDash } from './share';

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

type Mode = { kind: 'free' } | { kind: 'daily'; date: string; scored: boolean };
const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

async function shareScore(date: string, tables: number): Promise<string> {
  const url = puzzleLink(date);
  const text = `I set ${tableCount(tables)} in the Daily Dash on All Here. Can you beat it?`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Daily Dash · All Here', text, url });
      return '';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return '';
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    return 'Score and link copied.';
  } catch {
    return `Copy this link: ${url}`;
  }
}

export function SoloDash({ challenge, onCreateRoom }: { challenge?: string; onCreateRoom?: () => void }) {
  const today = todayKey();
  const dailyDate = challenge ?? today;
  const [race, setRace] = useState<DashRace | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'free' });
  const [now, setNow] = useState(0);
  const [best, setBest] = useState(readBest);
  const [bestBefore, setBestBefore] = useState<number | null>(null);
  const [daily, setDaily] = useState(() => dailyDashScore(dailyDate));
  const [streak, setStreak] = useState(() => dailyStreak(today));
  const [note, setNote] = useState('');
  const current = useRef<DashRace | null>(null);
  const modeRef = useRef(mode);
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
      const player = next.players[0]!;
      setBest(saveBest(player));
      recordDailyCompletion('settable');
      const played = modeRef.current;
      if (played.kind === 'daily' && played.scored) {
        setDaily(saveDailyDash(played.date, player.tables));
        setStreak(dailyStreak(today));
      }
      play('timeout', 'settable');
    }, 100);
    return () => window.clearInterval(interval);
  }, [started, finished, today]);

  function begin(next: Mode) {
    const time = Date.now();
    const seed = next.kind === 'daily' ? dailyDashSeed(next.date) : Math.floor(Math.random() * 2 ** 32);
    const race = createDash(1, seed, time + 3000);
    modeRef.current = next;
    current.current = race;
    setMode(next);
    setBestBefore(readBest()?.tables ?? null);
    setNote('');
    setNow(time);
    setRace(race);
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

  async function share(tables: number) {
    setNote(await shareScore(dailyDate, tables));
  }

  const dayLabel = dailyDate === today ? 'Today’s Dash' : `Daily Dash · ${dayFormat.format(new Date(dailyDate + 'T00:00:00Z'))}`;

  if (!race) return (
    <section className="dash-intro">
      <h2>Dine-In Dash</h2>
      <p>Slide rows and columns to serve both seats. Set as many tables as you can before the clock runs out.</p>
      {best === null && <p className="dash-tip">New here? Line up three of something a seat needs. Longer lines add time.</p>}
      <div className="dash-daily">
        <span className="dash-label">{dayLabel}</span>
        {daily === null ? (
          <>
            <strong>Same tables for everyone. One scored try.</strong>
            <button className="primary" onClick={() => begin({ kind: 'daily', date: dailyDate, scored: true })}>Play the Daily Dash</button>
          </>
        ) : (
          <>
            <strong>{tableCount(daily)} set{dailyDate === today && streak > 1 ? ` · ${streak}-day streak` : ''}</strong>
            <div className="table-buttons">
              <button className="secondary" onClick={() => void share(daily)}>Share score</button>
              <button className="secondary" onClick={() => begin({ kind: 'daily', date: dailyDate, scored: false })}>Practise it</button>
            </div>
          </>
        )}
      </div>
      <BonusList />
      {best && <p className="dash-best">Personal best · {tableCount(best.tables)}</p>}
      <div className="table-buttons">
        <button className={daily === null ? 'secondary' : 'primary'} onClick={() => begin({ kind: 'free' })}>{daily === null ? 'Free race' : 'Start a race'}</button>
        {onCreateRoom && <button className="secondary" onClick={onCreateRoom}>Race friends</button>}
      </div>
      {note && <p className="table-note" role="status">{note}</p>}
    </section>
  );

  const label = mode.kind === 'daily' ? `${dayLabel}${mode.scored ? '' : ' · practice'}` : 'Free race';
  const solo: SoloInfo = {
    label,
    bestBefore,
    verdict: (tables) => mode.kind === 'daily' && !mode.scored
      ? `Practice run. Your scored result stays at ${tableCount(daily ?? 0)}.`
      : verdict(tables, bestBefore),
    onShare: mode.kind === 'daily' && mode.scored ? () => void share(daily ?? race.players[0]!.tables) : undefined,
    note,
  };
  return <DashBoard key={race.startsAt} view={dashView(race, 0)} status={dashStatus(race)} now={now} mySeat={0} onMove={move}
    restart={() => begin({ kind: 'free' })} solo={solo} />;
}

/** The end-of-race line that makes the next race feel within reach. */
export function verdict(tables: number, bestBefore: number | null): string {
  if (bestBefore === null) return 'First race done. Now beat it.';
  if (tables > bestBefore) return `New personal best! Up from ${bestBefore}.`;
  if (tables === bestBefore) return 'You tied your best. One more table beats it.';
  const gap = bestBefore - tables;
  return gap === 1 ? 'One table short of your best.' : `${gap} tables short of your best of ${bestBefore}.`;
}

type SoloInfo = {
  label: string;
  bestBefore: number | null;
  verdict: (tables: number) => string;
  onShare?: () => void;
  note: string;
};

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

function DashBoard({ view, status, now, mySeat, onMove, restart, profiles, busy, solo }: {
  view: DashView;
  status: GameStatus;
  now: number;
  mySeat: number;
  onMove: (slide: Slide) => void;
  restart?: () => void;
  profiles?: PlayerProfile[];
  busy?: boolean;
  solo?: SoloInfo;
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
  // Last ten seconds: a tick each second. Passing your best: one cheer.
  const tickSecond = useRef(0);
  const cheered = useRef(false);
  const liveSeconds = player && !player.finished && now >= view.startsAt ? clockSeconds(Math.max(0, player.deadline - now)) : 0;
  useEffect(() => {
    if (liveSeconds > 10 || liveSeconds < 1 || liveSeconds === tickSecond.current) return;
    tickSecond.current = liveSeconds;
    playDashTick(liveSeconds);
  }, [liveSeconds]);
  const beatBest = !!solo && solo.bestBefore !== null && (player?.tables ?? 0) > solo.bestBefore;
  useEffect(() => {
    if (!beatBest || cheered.current) return;
    cheered.current = true;
    play('good', 'settable');
  }, [beatBest]);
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
        <div className="dash-tally">
          <strong key={player.tables} className={player.tables ? 'bump' : undefined}>{player.tables}</strong>
          <span>{player.tables === 1 ? 'table set' : 'tables set'}</span>
          {solo && (beatBest
            ? <b className="dash-newbest" role="status">New best!</b>
            : solo.bestBefore !== null && <small>Best {solo.bestBefore}</small>)}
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
              <span>{tableCount(entry.tables)}</span>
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
          <p className="table-instruction" id="table-instruction">{solo ? `${solo.label} · ` : ''}Table {player.tables + 1}</p>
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
        </>
      )}
      {done && (
        <div className="table-result won dash-result" role="status">
          <Confetti active={Boolean(solo) ? player.tables > 0 : winners.length > 0} />
          {solo ? <span className="dash-label">{solo.label}</span> : <h3>{finishTitle}</h3>}
          <strong className="dash-final">{player.tables}</strong>
          <span className="dash-final-label">{player.tables === 1 ? 'table set' : 'tables set'}{player.bestStreak > 1 ? ` · best streak ${player.bestStreak}` : ''}</span>
          {solo && <p className="dash-verdict">{solo.verdict(player.tables)}</p>}
          {restart ? <button className="primary dash-again" onClick={restart}>Race again</button> : <p>The host can start another race.</p>}
          {solo?.onShare && <button className="secondary" onClick={solo.onShare}>Share score</button>}
          {solo?.note && <p className="table-note">{solo.note}</p>}
        </div>
      )}
    </section>
  );
}
