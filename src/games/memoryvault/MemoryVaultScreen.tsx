import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { pcLeft, pcRunning } from '../../engine/pauseClock';
import { seededRng } from '../../engine/rng';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import { playLb } from '../lowbattery/audio';
import type { LbSound } from '../lowbattery/rules';
import { MV_TIER, MV_TYPES, act, answerOf, catTitle, createState, picSrc, recover, studying, valueOf, type MvAction, type MvPic, type MvSound, type MvState } from './rules';

const SHAPES = ['◆', '●', '▲'];
const BUZZ_KEYS = ['a', 'l', 'j'];
/** The original arcade sounds, played with the Party Pack synth. */
export const MV_SOUND: Record<MvSound, LbSound> = { whoosh: 'whoosh', rewind: 'drain', buzz: 'buzz', correct: 'stamp', wrong: 'wrong', drumroll: 'drumroll', fanfare: 'startup' };
const play = (names: MvSound[]) => playLb(names.map((n) => MV_SOUND[n]));

export function MemoryVaultScreen({
  profiles,
  timerOn,
  turnSeconds,
  onExit,
  cards,
  study,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  cards: number;
  study: number;
}) {
  const names = profiles.map((p) => p.name);
  const rng = useMemo(() => seededRng(Date.now() >>> 0), []);
  const ctx = useCallback((now = Date.now()) => ({ rng, now }), [rng]);
  // The study clock always runs (it is the game); timer off only removes the answer clock.
  const fresh = () => createState(profiles.length, { cards, study, sec: timerOn ? turnSeconds : 24 * 3600 }, ctx());
  const [s, setS] = useState<MvState>(fresh);
  const undo = useRef<MvState[]>([]);
  const [peek, setPeek] = useState(false);
  const [, force] = useState(0);

  const run = useCallback(
    (a: MvAction) => {
      setS((cur) => {
        const r = act(cur, a, ctx());
        if (!r.ok) return r.state;
        if (a.kind !== 'tick') {
          undo.current.push(cur);
          if (undo.current.length > 30) undo.current.shift();
        }
        play(r.sounds);
        return r.state;
      });
    },
    [ctx],
  );

  useEffect(() => {
    if (!pcRunning(s.timer)) return;
    const id = setInterval(() => {
      force((n) => n + 1);
      run({ kind: 'tick' });
    }, 250);
    return () => clearInterval(id);
  }, [s.timer, run]);

  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    const back = recover(prev, Date.now());
    setS({ ...back, notice: back.phase === 'paused' ? 'Undid the last step. Paused: tap Resume to continue.' : 'Undid the last step.' });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); run({ kind: 'space' }); }
      else if (BUZZ_KEYS.indexOf(k) >= 0 && BUZZ_KEYS.indexOf(k) < s.n) run({ kind: 'buzz', seat: BUZZ_KEYS.indexOf(k) });
      else if (k === 'c') run({ kind: 'correct' });
      else if (k === 'x') run({ kind: 'wrong' });
      else if (k === 'n') run({ kind: 'next' });
      else if (k === 'u') doUndo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const now = Date.now();
  const t = MV_TYPES[s.cur.type];
  const v = valueOf(s);
  const over = s.phase === 'done';
  const head = s.sudden ? 'Sudden death' : `Card ${s.idx + 1} of ${s.types.length}`;
  const left = Math.ceil(pcLeft(s.timer, now) / 1000);
  const showClock = s.phase === 'study' || (s.phase === 'paused') || ((s.phase === 'quiz' || s.phase === 'buzz') && timerOn);
  const status =
    s.phase === 'ready'
      ? `${head}: ${t.title} Everyone gets ${s.study} seconds to study.`
      : s.phase === 'study'
        ? 'Study time. The vault closes when the clock hits zero.'
        : s.phase === 'paused'
          ? 'Paused.'
          : s.phase === 'quiz'
            ? s.steal ? `Steal chance for +${v / 2}.` : `${t.ask} Wait for a buzz.`
            : s.phase === 'buzz'
              ? `${names[s.buzz!]} ${s.steal ? 'is stealing' : 'buzzed'}.`
              : s.phase === 'reveal'
                ? s.won !== null ? `${names[s.won]} got it.` : 'Nobody got it.'
                : '';

  return (
    <main className="play theme-memoryvault">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Memory Vault</h1>
      </div>

      <ul className="dm-seats">
        {profiles.map((pr, i) => {
          const hot = s.phase === 'buzz' && s.buzz === i;
          const out = s.locked[i] && /^(quiz|buzz|paused)$/.test(s.phase);
          return (
            <li key={i} className={`dm-seat lb-seat ${hot && !over ? 'active' : ''} ${out ? 'out' : ''}`} style={seatStyle(pr)}>
              <span className="seat-badge small">
                <Icon id={pr.icon} size={18} />
              </span>
              <span className="dm-seat-text">
                <span className="chip-name">
                  {SHAPES[i]} {pr.name}
                </span>
                <span className="chip-sub">{s.scores[i]}</span>
                {!over && hot && <TurnTag text={s.steal ? 'Stealing' : 'Answering'} />}
                {!over && !hot && out && <span className="lb-tag">Locked out</span>}
              </span>
            </li>
          );
        })}
      </ul>

      <ResultPanel status={over ? { kind: 'won', winners: [s.winner!] } : { kind: 'playing' }} profiles={profiles} onAgain={() => { undo.current = []; setS(fresh()); }} onExit={onExit}>
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {!over && (
        <>
          <Vault s={s} names={names} />
          <p className="turn-line lb-status" aria-live="polite">
            {status}
            {showClock && s.phase !== 'ready' && <span className={`lb-clock ${left <= 5 ? 'low' : ''}`}> {pcRunning(s.timer) ? `${left}s` : `${left}s ⏸`}</span>}
          </p>
          {s.notice && <p className="lb-notice" role="status">{s.notice}</p>}

          <section className="lb-gm" aria-label="Game Master controls">
            <div className="lb-gmhead">
              <span className="ff-kicker">
                {head} · {catTitle(s.cur.cat)} · {t.title} · {MV_TIER[v]} {v}
              </span>
              <button
                className={`lb-peek ${peek ? 'on' : ''}`}
                onPointerDown={() => setPeek(true)}
                onPointerUp={() => setPeek(false)}
                onPointerLeave={() => setPeek(false)}
                onKeyDown={(e) => e.key === 'Enter' && setPeek((x) => !x)}
                aria-label="Hold to show the answer to the Game Master"
              >
                {peek ? answerOf(s.cur) : 'Hold to peek at the answer'}
              </button>
            </div>

            {s.phase === 'ready' && (
              <div className="lb-row">
                <button className="primary lb-big" onClick={() => run({ kind: 'space' })}>▶ Open the vault</button>
              </div>
            )}
            {(s.phase === 'study' || s.phase === 'paused') && (
              <div className="lb-row lb-tools">
                <button onClick={() => run({ kind: 'space' })}>{s.phase === 'paused' ? 'Resume' : 'Pause'}</button>
              </div>
            )}
            {(s.phase === 'quiz' || (s.phase === 'paused' && s.resumeTo === 'quiz')) && (
              <div className="lb-buzz">
                {profiles.map((pr, i) => (
                  <button key={i} className="lb-buzzbtn" style={seatStyle(pr)} disabled={s.locked[i]} onClick={() => run({ kind: 'buzz', seat: i })}>
                    {SHAPES[i]} {pr.name} buzzed
                  </button>
                ))}
              </div>
            )}
            {s.phase === 'quiz' && (
              <div className="lb-row lb-tools">
                <button onClick={() => run({ kind: 'space' })}>Pause</button>
              </div>
            )}
            {s.phase === 'buzz' && (
              <>
                <div className="lb-row">
                  <button className="lb-good lb-big" onClick={() => run({ kind: 'correct' })}>✓ Correct +{s.steal ? v / 2 : v}</button>
                  <button className="lb-bad lb-big" onClick={() => run({ kind: 'wrong' })}>✗ Wrong −{v / 2}</button>
                </div>
                {s.cur.type === 'swap' && <p className="lb-meta">They must name both swapped pictures.</p>}
              </>
            )}
            {s.phase === 'reveal' && (
              <div className="lb-row">
                <button className="primary lb-big" onClick={() => run({ kind: 'next' })}>
                  {s.sudden ? 'Continue' : s.idx + 1 >= s.types.length ? 'Finish match' : 'Next card'}
                </button>
              </div>
            )}
            <div className="lb-row lb-tools">
              <button onClick={doUndo} disabled={!undo.current.length}>Undo</button>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

export function Pic({ p, cls }: { p: MvPic; cls?: string }) {
  return (
    <div className={`mv-t ${cls ?? ''}`}>
      <div className="mv-i">
        <img src={picSrc(p)} alt={p[2]} loading="eager" />
      </div>
      <div className="mv-c">{p[2]}</div>
    </div>
  );
}
export function Blank({ cls, label }: { cls?: string; label: string | number }) {
  return (
    <div className={`mv-t shut ${cls ?? ''}`}>
      <div className="mv-i">
        <b>{label}</b>
      </div>
      <div className="mv-c">&nbsp;</div>
    </div>
  );
}

/** The players' view: the nine-picture vault. */
function Vault({ s, names }: { s: MvState; names: string[] }) {
  const c = s.cur;
  const t = MV_TYPES[c.type];
  const v = valueOf(s);
  if (s.phase === 'ready') {
    return (
      <div className="mv-splash">
        <div className="mv-k">
          {s.sudden ? '⚡ Sudden death' : `Card ${s.idx + 1} of ${s.types.length}`} · {catTitle(c.cat)}
        </div>
        <div className="mv-big">🧠 {t.title}</div>
        <div className="mv-sub">
          Study nine pictures for {s.study} seconds · worth {v}
        </div>
        {/* Preload the pictures so the vault opens all at once. */}
        <div className="mv-preload" aria-hidden="true">
          {c.pics.map((p) => (
            <img key={p[1]} src={picSrc(p)} alt="" />
          ))}
        </div>
      </div>
    );
  }
  let cells: ReactNode[];
  if (studying(s)) cells = c.pics.map((p) => <Pic key={p[1]} p={p} />);
  else if (s.phase === 'reveal') cells = c.pics.map((p, i) => <Pic key={p[1]} p={p} cls={i === c.k || (c.type === 'swap' && i === c.k2) ? 'hit' : 'dim'} />);
  else if (c.type === 'missing') cells = c.perm!.map((i) => <Pic key={c.pics[i]![1]} p={c.pics[i]!} />).concat([<Blank key="ask" cls="ask" label="?" />]);
  else if (c.type === 'square') cells = c.pics.map((_, i) => (i === c.k ? <Blank key={i} cls="ask" label="?" /> : <Blank key={i} label={i + 1} />));
  else {
    const pos = [...c.pics];
    [pos[c.k], pos[c.k2]] = [pos[c.k2]!, pos[c.k]!];
    cells = pos.map((p) => <Pic key={p[1]} p={p} />);
  }
  const head = studying(s) ? '👀 Study! The vault closes soon' : s.phase === 'reveal' ? `Answer: ${answerOf(c)}` : `${t.title} · ${v}`;
  return (
    <div className="mv-wrap">
      <div className="mv-head">{head}</div>
      <div className="mv-grid">{cells}</div>
      {s.phase === 'buzz' && (
        <div className="mv-banner buzz">
          {names[s.buzz!]} {s.steal ? 'is stealing' : 'buzzed'}!
        </div>
      )}
      {s.phase === 'quiz' && s.steal && <div className="mv-banner">Steal for +{v / 2}!</div>}
      {s.phase === 'paused' && <div className="lb-paused">⏸ Paused</div>}
    </div>
  );
}
