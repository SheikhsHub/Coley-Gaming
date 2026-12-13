import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { seededRng } from '../../engine/rng';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import { playLb } from './audio';
import { ABC, LB_CFG, VOWELS, act, createState, hotSeat, isLetter, recover, seatTag, solveValue, tLeft, tRunning, vowelCost, canBuyVowel, type LbAction, type LbLevel, type LbState } from './rules';

const SEEN_KEY = 'porchlight.lowbattery.seen';
const SHAPES = ['◆', '●', '▲'];
const BUZZ_KEYS = ['a', 'l', 'j'];

function loadSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}
function remember(ids: string[]) {
  try {
    const all = [...new Set([...loadSeen(), ...ids])].slice(-4000);
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

export function LowBatteryScreen({
  profiles,
  timerOn,
  turnSeconds,
  onExit,
  rounds,
  level,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  rounds: number;
  level: LbLevel;
}) {
  const names = profiles.map((p) => p.name);
  const rng = useMemo(() => seededRng(Date.now() >>> 0), []);
  const ctx = useCallback((now = Date.now()) => ({ rng, now, names, seen: loadSeen() }), [rng, names]);
  const sec = timerOn ? turnSeconds : 24 * 3600; // timer off: a clock that never runs out
  const fresh = () => createState(profiles.length, { level, rounds, sec }, ctx());
  const [s, setS] = useState<LbState>(fresh);
  const undo = useRef<LbState[]>([]);
  const [draft, setDraft] = useState({ p: '', cat: '' });
  const [peek, setPeek] = useState(false);
  const [, force] = useState(0);

  const run = useCallback(
    (a: LbAction) => {
      setS((cur) => {
        const r = act(cur, a, ctx());
        if (!r.ok) return r.state; // may carry a notice
        if (a.kind !== 'tick') {
          undo.current.push(cur);
          if (undo.current.length > 30) undo.current.shift();
        }
        playLb(r.sounds);
        return r.state;
      });
    },
    [ctx],
  );

  // The call clock: re-render while it runs; a run-out drains a bar and passes the turn.
  useEffect(() => {
    if (s.phase !== 'play') return;
    const id = setInterval(() => {
      force((n) => n + 1);
      if (tLeft(s.timer, Date.now()) <= 0) run({ kind: 'tick' });
    }, 250);
    return () => clearInterval(id);
  }, [s.phase, s.timer, run]);

  useEffect(() => {
    if (s.phase === 'done') remember(s.used);
  }, [s.phase, s.used]);

  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    const back = recover(prev, Date.now());
    setS({ ...back, notice: back.phase === 'paused' ? 'Undid the last call. Paused: tap Resume to continue.' : 'Undid the last call.' });
  };

  const next = () => {
    const custom = draft.p.trim() ? { p: draft.p.trim(), cat: draft.cat.trim() } : undefined;
    run({ kind: 'next', custom });
    if (custom) setDraft({ p: '', cat: '' });
  };
  const useMine = () => {
    run({ kind: 'custom', p: draft.p, cat: draft.cat });
    if (draft.p.trim() && /[A-Za-z]/.test(draft.p)) setDraft({ p: '', cat: '' });
  };

  // Desktop keys, as in the original: Space start/pause, A/L/J buzz, C correct, X wrong, N next, U undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); run({ kind: 'space' }); }
      else if (BUZZ_KEYS.indexOf(k) >= 0 && BUZZ_KEYS.indexOf(k) < s.scores.length) run({ kind: 'buzz', seat: BUZZ_KEYS.indexOf(k) });
      else if (k === 'c') run({ kind: 'correct' });
      else if (k === 'x') run({ kind: 'wrong' });
      else if (k === 'n') next();
      else if (k === 'u') doUndo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const c = LB_CFG[s.level];
  const live = s.phase === 'play' || s.phase === 'paused';
  const hot = hotSeat(s);
  const head = `${s.sudden ? 'Sudden death' : `${s.r + 1} of ${s.rounds}`}: ${s.cat}`;
  const left = Math.ceil(tLeft(s.timer, Date.now()) / 1000);
  const status =
    s.phase === 'ready'
      ? `${names[s.turn]} calls first.`
      : live
        ? `${names[s.turn]}: call a letter.${s.phase === 'paused' ? ' (Paused)' : ''}`
        : s.phase === 'solve'
          ? `${names[s.solver!]} is solving. It must be the whole phrase.`
          : s.phase === 'solved'
            ? `${names[s.res!.who!]} solved it for ${solveValue({ level: s.level, bars: s.bars })}.`
            : s.phase === 'dead'
              ? s.res?.skipped ? 'Phrase skipped.' : 'Battery dead. Nobody scores.'
              : '';
  const over = s.phase === 'done';

  return (
    <main className="play theme-lowbattery">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Low Battery</h1>
      </div>

      <ul className="dm-seats">
        {profiles.map((pr, i) => {
          const tag = seatTag(s, i);
          return (
            <li key={i} className={`dm-seat lb-seat ${hot === i && !over ? 'active' : ''} ${s.locked[i] && tag === 'Locked out' ? 'out' : ''}`} style={seatStyle(pr)}>
              <span className="seat-badge small">
                <Icon id={pr.icon} size={18} />
              </span>
              <span className="dm-seat-text">
                <span className="chip-name">
                  {SHAPES[i]} {pr.name}
                </span>
                <span className="chip-sub">{s.scores[i]}</span>
                {!over && tag && (hot === i ? <TurnTag text={tag} /> : <span className="lb-tag">{tag}</span>)}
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
          <Phone s={s} names={names} />
          <p className="turn-line lb-status" aria-live="polite">
            {status}
            {live && timerOn && <span className={`lb-clock ${left <= 5 ? 'low' : ''}`}> {tRunning(s.timer) ? `${left}s` : `${left}s ⏸`}</span>}
          </p>
          {s.notice && <p className="lb-notice" role="status">{s.notice}</p>}

          <section className="lb-gm" aria-label="Game Master controls">
            <div className="lb-gmhead">
              <span className="ff-kicker">{head}{s.custom ? ' · your phrase' : ''}</span>
              <button
                className={`lb-peek ${peek ? 'on' : ''}`}
                onPointerDown={() => setPeek(true)}
                onPointerUp={() => setPeek(false)}
                onPointerLeave={() => setPeek(false)}
                onKeyDown={(e) => e.key === 'Enter' && setPeek((v) => !v)}
                aria-label="Hold to show the answer to the Game Master"
              >
                {peek ? s.p : 'Hold to peek at the answer'}
              </button>
              <p className="lb-meta">
                Solve now {solveValue(s)} | Vowels −{vowelCost(s)}{!canBuyVowel(s, s.turn) ? ' (not at −100)' : ''}
              </p>
            </div>

            {s.phase === 'ready' && (
              <div className="lb-row">
                <button className="primary lb-big" onClick={() => run({ kind: 'space' })}>▶ Power on</button>
                <button className="rm-pass" onClick={() => run({ kind: 'skip' })}>Skip this phrase</button>
              </div>
            )}

            {live && (
              <>
                <div className="lb-buzz">
                  {profiles.map((pr, i) => (
                    <button key={i} className="lb-buzzbtn" style={seatStyle(pr)} disabled={s.locked[i]} onClick={() => run({ kind: 'buzz', seat: i })}>
                      {SHAPES[i]} {pr.name} buzzed to solve
                    </button>
                  ))}
                </div>
                <div className="lb-kb" role="group" aria-label="Letters">
                  {ABC.split('').map((ch) => {
                    const used = s.called.includes(ch);
                    const hit = used && s.p.includes(ch);
                    return (
                      <button key={ch} className={`${VOWELS.includes(ch) ? 'v' : ''} ${used ? (hit ? 'hit' : 'miss') : ''}`} disabled={used || (VOWELS.includes(ch) && !canBuyVowel(s, s.turn))} onClick={() => run({ kind: 'letter', ch })} aria-label={`${ch}${VOWELS.includes(ch) ? ' (vowel)' : ''}`}>
                        {ch}
                      </button>
                    );
                  })}
                </div>
                <div className="lb-row lb-tools">
                  <button onClick={() => run({ kind: 'space' })}>{s.phase === 'paused' ? 'Resume' : 'Pause'}</button>
                  <button onClick={() => run({ kind: 'charge' })}>🔌 +1 bar</button>
                  <button onClick={() => run({ kind: 'hint' })}>💡 Reveal a letter</button>
                  <button onClick={() => run({ kind: 'skip' })}>Skip phrase</button>
                </div>
              </>
            )}

            {s.phase === 'solve' && (
              <div className="lb-row">
                <button className="lb-good lb-big" onClick={() => run({ kind: 'correct' })}>✓ Solved +{solveValue(s)}</button>
                <button className="lb-bad lb-big" onClick={() => run({ kind: 'wrong' })}>✗ Wrong −{c.v / 2}</button>
              </div>
            )}

            {(s.phase === 'solved' || s.phase === 'dead') && (
              <div className="lb-row">
                <button className="primary lb-big" onClick={next}>{s.sudden || s.r + 1 >= s.rounds ? 'Finish match' : 'Next puzzle'}</button>
              </div>
            )}

            {(s.phase === 'ready' || s.phase === 'solved' || s.phase === 'dead') && (
              <div className="lb-own">
                <p className="ff-kicker">Game Master’s own phrase {s.phase === 'ready' ? '(use it for this puzzle)' : '(queued for the next puzzle)'}</p>
                <input type="text" maxLength={40} placeholder="Category (optional)" value={draft.cat} onChange={(e) => setDraft({ ...draft, cat: e.target.value })} aria-label="Category" />
                <input type="text" maxLength={70} placeholder="Type a phrase" value={draft.p} onChange={(e) => setDraft({ ...draft, p: e.target.value })} aria-label="Your phrase" autoComplete="off" />
                {s.phase === 'ready' && <button onClick={useMine}>Use my phrase now</button>}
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

/** The players' view: the phrase on a dying phone. */
export function Phone({ s, names }: { s: LbState; names: string[] }) {
  const c = LB_CFG[s.level];
  const pct = Math.round((100 * s.bars) / c.bars);
  const lvl = s.bars <= 1 ? 'crit' : s.bars <= 2 ? 'low' : s.bars <= c.bars / 2 ? 'mid' : 'ok';
  const dead = s.phase === 'dead' && !s.res?.skipped;
  const banner =
    s.phase === 'solve' ? `${names[s.solver!]} is solving for ${solveValue(s)}!` : s.phase === 'solved' ? `⚡ ${names[s.res!.who!]} +${s.res!.v}` : dead ? '📵 Phone died! Nobody scores.' : '';
  if (s.phase === 'ready') {
    return (
      <div className="lb-splash">
        <div className="lb-k">{s.sudden ? '⚡ Sudden death' : `Puzzle ${s.r + 1} of ${s.rounds}`} · {c.label} · {s.cat}</div>
        <div className="lb-bigtitle">🔋 Low Battery</div>
        <div className="lb-sub">
          {c.bars} bars · {names[s.turn]} calls first · solve early for {c.v + 100 * c.bars}
        </div>
      </div>
    );
  }
  return (
    <div className="lb-wrap">
      <div className={`lb-phone ${lvl}${dead ? ' dead' : ''}${s.phase === 'solved' ? ' win' : ''}`} data-phone-silhouette="true">
        <span className="lb-sidebtn lb-vol-up" aria-hidden />
        <span className="lb-sidebtn lb-vol-down" aria-hidden />
        <span className="lb-sidebtn lb-power" aria-hidden />
        <div className="lb-notch" aria-hidden>
          <span className="lb-speaker" />
          <span className="lb-camera" />
        </div>
        <div className="lb-statusbar">
          <span>{s.cat}</span>
          <span className={`lb-batt ${lvl}`} aria-label={`Battery ${pct} percent`}>
            <span className="cells">
              {Array.from({ length: c.bars }, (_, k) => (
                <i key={k} className={k < s.bars ? 'on' : ''} />
              ))}
            </span>
            <b>{pct}%</b>
          </span>
        </div>
        <div className="lb-screen">
          <div className="lb-phrase" aria-label="The phrase so far">
            {s.p.split(' ').map((w, wi) => (
              <span key={wi} className="lb-w">
                {[...w].map((ch, k) =>
                  isLetter(ch) || ch === '_' ? (
                    <span key={k} className={`lb-t ${s.called.includes(ch) ? 'on' : ''} ${s.called.includes(ch) && s.lastHit === ch ? 'pop' : ''}`}>
                      {s.called.includes(ch) ? ch : ''}
                    </span>
                  ) : (
                    <span key={k} className="lb-t sym">
                      {ch}
                    </span>
                  ),
                )}
              </span>
            ))}
          </div>
          <div className="lb-miss">
            {s.missed.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </div>
          {s.locked.map((l, i) => (l && /^(play|paused|solve)$/.test(s.phase) ? <div key={i} className={`lb-lock p${i}`}>{SHAPES[i]} {names[i]} locked</div> : null))}
        </div>
        <div className="lb-homebar" aria-hidden />
        {dead && (
          <div className="lb-dead">
            <div className="ic">📵</div>
            <div className="ph">{s.p}</div>
          </div>
        )}
        {s.bars === 1 && (s.phase === 'play' || s.phase === 'paused') && <div className="lb-warn">LOW BATTERY · 1%… connect charger</div>}
      </div>
      {banner && <div className={`lb-banner ${s.phase === 'solved' ? 'good' : dead ? 'bad' : 'buzz'}`}>{banner}</div>}
      {s.phase === 'paused' && <div className="lb-paused">⏸ Paused</div>}
    </div>
  );
}
