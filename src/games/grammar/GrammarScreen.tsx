import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { seededRng } from '../../engine/rng';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import { playLb } from '../lowbattery/audio';
import type { LbSound } from '../lowbattery/rules';
import {
  GS_LV,
  GS_TYPES,
  act,
  cardOf,
  clockOf,
  createState,
  eligible,
  half,
  hotSeat,
  inHead,
  partialValue,
  pcLeft,
  pcRunning,
  recover,
  seatTag,
  val,
  type GsAction,
  type GsLevelMode,
  type GsSound,
  type GsState,
} from './rules';

const SHAPES = ['◆', '●', '▲'];
const BUZZ_KEYS = ['a', 'l', 'j'];
/** The original arcade sounds, played with the Party Pack synth. */
export const GS_SOUND: Record<GsSound, LbSound> = { reveal: 'whoosh', buzz: 'buzz', correct: 'stamp', wrong: 'wrong', cash: 'charge', fanfare: 'startup', lockout: 'lockout', drumroll: 'drumroll', level: 'letter' };
const play = (names: GsSound[]) => playLb(names.map((n) => GS_SOUND[n]));
const typeOf = (id: string) => GS_TYPES.find((t) => t.id === id)!;

export function GrammarScreen({
  profiles,
  timerOn,
  turnSeconds,
  onExit,
  cards,
  mode,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  cards: number;
  mode: GsLevelMode;
}) {
  const names = profiles.map((p) => p.name);
  const rng = useMemo(() => seededRng(Date.now() >>> 0), []);
  const ctx = useCallback((now = Date.now()) => ({ rng, now, names }), [rng, names]);
  // Timer off: clocks that never run out (the head start still works).
  const opts = timerOn ? { shot: turnSeconds, ans: 15, stealSec: 10 } : { shot: 24 * 3600, ans: 0, stealSec: 24 * 3600 };
  const fresh = () => createState(profiles.length, { cap: cards, mode, ...opts }, ctx());
  const [s, setS] = useState<GsState>(fresh);
  const undo = useRef<GsState[]>([]);
  const [peek, setPeek] = useState(false);
  const [, force] = useState(0);

  const run = useCallback(
    (a: GsAction) => {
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

  const clock = clockOf(s);
  useEffect(() => {
    if (!clock || !pcRunning(clock)) return;
    const id = setInterval(() => {
      force((n) => n + 1);
      run({ kind: 'tick' });
    }, 250);
    return () => clearInterval(id);
  }, [clock, run]);

  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    const back = recover(prev, Date.now());
    setS({ ...back, notice: back.phase === 'paused' ? 'Undid the last step. Paused: tap Resume to continue.' : 'Undid the last step.' });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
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
  const c = cardOf(s);
  const ty = typeOf(c.t);
  const v = val(s);
  const over = s.phase === 'done';
  const hot = hotSeat(s);
  const head = s.sudden ? 'Sudden death' : `Question ${s.q} of ${s.cap}`;
  const headStart = s.phase === 'live' && inHead(s, now);
  const left = clock ? Math.ceil(pcLeft(clock, now) / 1000) : 0;
  const showClock = timerOn && clock && !(s.phase === 'answer' && s.ans === 0);
  const status =
    s.phase === 'ready'
      ? `${head}: ${ty.title}${s.aim !== null ? `, aimed at ${names[s.aim]} (${s.hs}s head start)` : ''}. Double Downs now, then show it.`
      : s.phase === 'paused'
        ? 'Paused.'
        : s.phase === 'live'
          ? headStart ? `HEAD START: only ${names[s.aim!]} can buzz.` : 'Buzzers live!'
          : s.phase === 'steal'
            ? `STEAL: ${eligible(s).map((i) => names[i]).join(' or ')} can buzz for ${half(v)}.`
            : s.phase === 'answer'
              ? `${names[s.buzzer!]} is answering${s.stealing ? ' a steal' : ''}.`
              : s.phase === 'result'
                ? s.winner !== null ? `${names[s.winner]} wins sudden death!` : s.result?.who == null ? `${s.result?.text ?? ''} Answer: ${c.a}.` : `${names[s.result.who]} ${s.result.text}`
                : '';

  return (
    <main className="play theme-grammar">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Grammar &amp; Spelling</h1>
      </div>

      <ul className="dm-seats">
        {profiles.map((pr, i) => {
          const tag = seatTag(s, i, now);
          return (
            <li key={i} className={`dm-seat lb-seat ${hot === i && !over ? 'active' : ''} ${tag === 'Locked out' ? 'out' : ''}`} style={seatStyle(pr)}>
              <span className="seat-badge small">
                <Icon id={pr.icon} size={18} />
              </span>
              <span className="dm-seat-text">
                <span className="chip-name">
                  {SHAPES[i]} {pr.name}
                </span>
                <span className="chip-sub">
                  {s.scores[i]}
                  {s.power[i]! > 0 && !over ? ` · ${s.power[i]} Double Down` : ''}
                </span>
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
          <Card s={s} names={names} headStart={headStart} />
          <p className="turn-line lb-status" aria-live="polite">
            {status}
            {showClock && <span className={`lb-clock ${left <= 5 ? 'low' : ''}`}> {pcRunning(clock) ? `${left}s` : `${left}s ⏸`}</span>}
          </p>
          {s.notice && <p className="lb-notice" role="status">{s.notice}</p>}

          <section className="lb-gm" aria-label="Game Master controls">
            <div className="lb-gmhead">
              <span className="ff-kicker">
                {head} · {ty.icon} {ty.title} · {GS_LV[c.lvl]}
              </span>
              <button
                className={`lb-peek ${peek ? 'on' : ''}`}
                onPointerDown={() => setPeek(true)}
                onPointerUp={() => setPeek(false)}
                onPointerLeave={() => setPeek(false)}
                onKeyDown={(e) => e.key === 'Enter' && setPeek((x) => !x)}
                aria-label="Hold to show the answer to the Game Master"
              >
                {peek ? c.a : 'Hold to peek at the answer'}
              </button>
              {peek && <AnswerNotes s={s} />}
              <p className="lb-meta">
                Worth {v}
                {s.final ? ' (Red Pen Finale ×2)' : ''} · steal {half(v)} · wrong −{half(v)}
              </p>
            </div>

            {s.phase === 'ready' && (
              <>
                {s.mode === 'matched' && s.q === 1 && (
                  <div className="gs-levels" role="group" aria-label="Each player's level">
                    <p className="ff-kicker">Each player’s level (set before the first question)</p>
                    {profiles.map((pr, i) => (
                      <div key={i} className="gs-lvrow">
                        <span>
                          {SHAPES[i]} {pr.name}
                        </span>
                        {[1, 2, 3].map((l) => (
                          <button key={l} className={s.sideLvl[i] === l ? 'on' : ''} aria-pressed={s.sideLvl[i] === l} onClick={() => run({ kind: 'setLevel', seat: i, lvl: l })}>
                            {GS_LV[l]}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
                {!s.lead && (
                  <>
                    <p className="ff-kicker">Double Down (double points, right or wrong)</p>
                    <div className="lb-row">
                      {profiles.map((pr, i) =>
                        s.powerNow[i] ? (
                          <button key={i} className="gs-dd on" onClick={() => run({ kind: 'unpower', seat: i })}>
                            ✓ {pr.name} doubled down · undo
                          </button>
                        ) : (
                          <button key={i} className="gs-dd" disabled={s.power[i]! <= 0} onClick={() => run({ kind: 'power', seat: i })}>
                            2× {pr.name} ({s.power[i]} left)
                          </button>
                        ),
                      )}
                    </div>
                  </>
                )}
                <div className="lb-row">
                  <button className="primary lb-big" onClick={() => run({ kind: 'space' })}>▶ Show the question</button>
                  <button onClick={() => run({ kind: 'skip' })}>Swap this question</button>
                </div>
              </>
            )}

            {(s.phase === 'live' || s.phase === 'paused' || s.phase === 'steal') && (
              <>
                <div className="lb-buzz">
                  {profiles.map((pr, i) => (
                    <button key={i} className="lb-buzzbtn" style={seatStyle(pr)} disabled={!eligible(s).includes(i) || (headStart && i !== s.aim)} onClick={() => run({ kind: 'buzz', seat: i })}>
                      {SHAPES[i]} {pr.name} buzzed
                    </button>
                  ))}
                </div>
                <div className="lb-row lb-tools">
                  <button onClick={() => run({ kind: 'space' })}>
                    {s.phase === 'steal' ? (pcRunning(s.steal) ? 'Pause steal clock' : '▶ Start steal clock') : s.phase === 'paused' ? '▶ Resume' : 'Pause'}
                  </button>
                  <button onClick={() => run({ kind: 'giveup' })}>{s.phase === 'steal' ? 'No steal, reveal answer' : 'Reveal answer, nobody scores'}</button>
                </div>
              </>
            )}

            {s.phase === 'answer' && (
              <>
                <div className="lb-row">
                  <button className="lb-good lb-big" onClick={() => run({ kind: 'correct' })}>
                    ✓ Correct +{(s.stealing ? half(v) : v) * (s.powerNow[s.buzzer!] ? 2 : 1)}
                  </button>
                  <button className="lb-bad lb-big" onClick={() => run({ kind: 'wrong' })}>
                    ✗ Wrong{s.sudden ? ': locked out' : ` −${half(v) * (s.powerNow[s.buzzer!] ? 2 : 1)}`}
                  </button>
                </div>
                {c.fixes && (
                  <>
                    <p className="ff-kicker">Points per mistake found (ends the question)</p>
                    <div className="lb-row lb-tools">
                      {c.fixes.slice(1).map((_, k) => (
                        <button key={k} onClick={() => run({ kind: 'partial', found: k + 1 })}>
                          Found {k + 1} of {c.fixes!.length}: +{partialValue(s, k + 1, s.buzzer!)}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {s.ans > 0 && (
                  <div className="lb-row lb-tools">
                    <button onClick={() => run({ kind: 'space' })}>{pcRunning(s.atimer) ? 'Pause answer clock' : '▶ Resume answer clock'}</button>
                  </div>
                )}
              </>
            )}

            {s.phase === 'result' && (
              <div className="lb-row">
                <button className="primary lb-big" onClick={() => run({ kind: 'next' })}>
                  {s.winner !== null ? '👑 Crown the champion' : !s.sudden && s.q >= s.cap ? 'Final whistle' : 'Next question'}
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

function AnswerNotes({ s }: { s: GsState }) {
  const c = cardOf(s);
  const lines = [
    c.alt?.length ? `Also accept: ${c.alt.join(', ')}` : '',
    c.fixes ? `Fixes: ${c.fixes.join(' · ')}` : '',
    c.wrong ? `Mistake: ${c.wrong}` : '',
    c.why ? `Why: ${c.why}` : '',
    c.t === 'spell' ? `Spelled out: ${c.a.toUpperCase().split('').join(' ')}` : '',
  ].filter(Boolean);
  return (
    <div className="gs-notes">
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  );
}

/** The players' view: the question card. */
function Card({ s, names, headStart }: { s: GsState; names: string[]; headStart: boolean }) {
  const c = cardOf(s);
  const ty = typeOf(c.t);
  const v = val(s);
  const doubled = s.powerNow.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  if (s.phase === 'ready') {
    return (
      <div className="gs-splash">
        <div className="gs-k">{s.sudden ? '⚡ Sudden death · first right answer wins' : `Question ${s.q} of ${s.cap}${s.final ? ' · 🖍️ Red Pen Finale ×2' : ''}`}</div>
        <div className="gs-big">
          {ty.icon} {ty.title}
        </div>
        <div className="gs-sub">
          {GS_LV[c.lvl]}
          {s.aim !== null ? ` · ${names[s.aim]} gets a ${s.hs}-second head start` : ''}
        </div>
        <div className="gs-sub">Worth {v}{s.final ? ' · Red Pen Finale, double points' : ''}</div>
        {doubled.length > 0 && <div className="gs-sub">{doubled.map((i) => `2× ${names[i]} doubled down`).join(' · ')}</div>}
      </div>
    );
  }
  const showAns = s.phase === 'result';
  let body: ReactNode;
  if (c.t === 'colloc') {
    const [a, b] = (c.show ?? '').split('___');
    body = (
      <>
        <div className="gs-sent">
          {a}
          <u>{showAns ? c.a : ' ? '}</u>
          {b}
        </div>
        <div className="gs-opts abcd">
          {c.options!.map((o, k) => (
            <span key={o} className={showAns && o === c.a ? 'good' : ''}>
              <b>{'abcd'[k]})</b> {o}
            </span>
          ))}
        </div>
      </>
    );
  } else if (c.kind === 'para') {
    body = (
      <div className="gs-para">
        {c.title ? <div className="gs-ptitle">{c.title.replace(/ \(.*\)$/, '')}</div> : null}
        {c.show}
      </div>
    );
  } else if (c.kind === 'rw' || c.t === 'spot') {
    body = <div className="gs-sent">{c.show}</div>;
  } else if (c.options) {
    body = (
      <div className="gs-opts">
        {c.options.map((o) => (
          <span key={o} className={showAns && o === c.wrong ? 'bad' : ''}>
            {o}
          </span>
        ))}
      </div>
    );
  } else if (c.t === 'spell') {
    body = <div className="gs-mis">{c.show}</div>;
  } else {
    body = <div className="gs-sent">{c.show}</div>;
  }
  let foot: ReactNode = null;
  if (headStart) foot = <div className="gs-bar hs">⏱ {names[s.aim!]}'s head start</div>;
  else if (s.phase === 'live' || s.phase === 'paused') foot = <div className="gs-bar go">Buzzers live!</div>;
  else if (s.phase === 'steal') foot = <div className="gs-bar steal">🚨 Steal: {eligible(s).map((i) => names[i]).join(' or ')}</div>;
  else if (s.phase === 'answer') foot = <div className="gs-bar buzz">{SHAPES[s.buzzer!]} {names[s.buzzer!]} {s.stealing ? 'is stealing' : 'buzzed'}…</div>;
  else if (showAns) {
    const r = s.result;
    foot = (
      <>
        <div className="gs-ans">{c.a}</div>
        <div className="gs-who">{s.winner !== null ? `⚡ ${names[s.winner]} wins sudden death` : r?.who == null ? r?.text : `${SHAPES[r.who]} ${names[r.who]} ${r.text}`}</div>
      </>
    );
  }
  return (
    <div className={`gs-card t-${c.t}`}>
      <div className="gs-prompt">
        <span className={`gs-pill v${c.lvl * 200}`}>
          {ty.icon} {ty.title}
        </span>{' '}
        {c.prompt}
      </div>
      {doubled.length > 0 && <div className="gs-sub2">{doubled.map((i) => `2× ${names[i]}`).join(' · ')}</div>}
      <div className="gs-body">{body}</div>
      {foot}
      {s.phase === 'paused' && <div className="lb-paused">⏸ Paused</div>}
    </div>
  );
}
