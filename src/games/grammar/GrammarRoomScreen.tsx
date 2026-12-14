import { useEffect, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { playLb } from '../lowbattery/audio';
import type { LbSound } from '../lowbattery/rules';
import { tapOnly, tokens, type GsAnswer } from './judge';
import type { GsQuestion } from './questions';
import { GS_LV, GS_TYPES, eligible, half, type GsLevelMode, type GsSound } from './rules';
import { answerMs, canMove, grammarRoomRules, redactGrammar, turnMs } from './room';

const GS_SOUND: Record<GsSound, LbSound> = { reveal: 'whoosh', buzz: 'buzz', correct: 'stamp', wrong: 'wrong', cash: 'charge', fanfare: 'startup', lockout: 'lockout', drumroll: 'drumroll', level: 'letter' };
const SHAPES = ['◆', '●', '▲'];
const typeOf = (id: string) => GS_TYPES.find((t) => t.id === id)!;

/** Runs of neighbouring tapped words: each run is one fix. */
function runs(sel: number[]): number[][] {
  const out: number[][] = [];
  for (const i of [...sel].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && last[last.length - 1] === i - 1) last.push(i);
    else out.push([i]);
  }
  return out;
}

/** The same computer Game Master runs a shared screen or each player's phone. */
export function GrammarRoomScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  cards,
  mode,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  cards?: number;
  mode?: GsLevelMode;
}) {
  const names = profiles.map((p) => p.name);
  const options = { cap: cards, mode, names, timerOn, computerSeats: seats.flatMap((seat, i) => seat.kind === 'computer' ? [i] : []) };
  const game = useGame(grammarRoomRules, { seats, options, timerOn, turnSeconds, soundFor: () => null }, false, online);
  const rs = online ? game.session.game : redactGrammar(game.session.game);
  const s = rs.g;
  const q = rs.q;
  const me = online?.mySeat;
  const people = seats.flatMap((seat, i) => seat.kind === 'human' && (me === undefined || i === me) ? [i] : []);
  const error = 'error' in game ? game.error : null;
  const timed = !!online || timerOn;
  const over = game.session.status.kind !== 'playing';

  const events = game.session.lastEvents as GameEvent[];
  useEffect(() => {
    playLb(events.map((e) => e.kind).filter((k): k is GsSound => k in GS_SOUND).map((k) => GS_SOUND[k]));
  }, [events]);

  if (!q) return null;
  const ty = typeOf(q.t);
  const v = q.lvl * 200 * (s.final ? 2 : 1);
  const answering = s.phase === 'answer' && s.buzzer !== null && people.includes(s.buzzer);
  const headStart = s.phase === 'live' && s.aim !== null && s.hs > 0 && !s.hsDone;
  const buzzers = s.phase === 'live' || s.phase === 'steal' ? people.filter((seat) => canMove(rs, seat)) : [];
  const head = s.sudden ? 'Sudden death' : `Question ${s.q} of ${s.cap}`;
  const hot = s.phase === 'answer' ? s.buzzer : null;
  const doubled = s.powerNow.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  const x2 = me !== undefined && s.powerNow[me] ? 2 : 1;

  const status =
    s.phase === 'ready'
      ? `${head}: ${ty.title} at ${GS_LV[q.lvl]}${s.aim !== null ? `, aimed at ${names[s.aim]} (${s.hs}-second head start)` : ''}.`
      : s.phase === 'live'
        ? headStart ? (s.aim === me ? 'Head start: only you can buzz.' : `Head start: only ${names[s.aim!]} can buzz. Wait for GO.`) : 'Buzzers live!'
        : s.phase === 'steal'
          ? `Steal for ${half(v)}: ${eligible(s).map((i) => (i === me ? 'you' : names[i])).join(' or ')}.`
          : s.phase === 'answer'
            ? answering ? 'Your answer.' : `${names[s.buzzer!]} is answering${s.stealing ? ' a steal' : ''}…`
            : s.phase === 'result'
              ? s.winner !== null ? `${names[s.winner]} wins sudden death!` : s.result?.who == null ? (s.result?.text ?? '') : `${names[s.result.who]} ${s.result.text}`
              : '';
  const t = rs.tried;
  const verdictText = t ? (t.verdict.kind === 'right' ? 'right' : t.verdict.kind === 'partial' ? `found ${t.verdict.found} of ${t.verdict.of}` : t.said ? 'wrong' : 'out of time') : '';
  // During a steal, and at the result when nobody got it: what was tried.
  const triedLine = t && (s.phase === 'steal' || (s.phase === 'result' && t.verdict.kind === 'wrong')) ? `${names[t.seat]}${t.said ? `: ${t.said}` : ''} (${verdictText})` : '';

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
          const tag =
            hot === i ? (s.stealing ? 'Stealing' : 'Answering') : s.powerNow[i] ? '2× Double Down' : s.lead?.includes(i) ? 'Sudden death' : s.aim === i && (s.phase === 'ready' || headStart) ? 'Head start' : s.locked[i] && /^(live|steal|answer)$/.test(s.phase) ? 'Locked out' : '';
          return (
            <li key={i} className={`dm-seat lb-seat ${hot === i && !over ? 'active' : ''} ${tag === 'Locked out' ? 'out' : ''}`} style={seatStyle(pr)}>
              <span className="seat-badge small">
                <Icon id={pr.icon} size={18} />
              </span>
              <span className="dm-seat-text">
                <span className="chip-name">
                  {SHAPES[i]} {pr.name}
                  {i === me ? ' (you)' : ''}
                </span>
                <span className="chip-sub">
                  {s.scores[i]}{seats[i]?.kind === 'computer' ? ' · Computer' : ''}
                  {s.power[i]! > 0 && !over ? ` · ${s.power[i]} Double Down` : ''}
                </span>
                {!over && tag && (hot === i ? <TurnTag text={i === me ? 'Your answer' : tag} /> : <span className="lb-tag">{tag}</span>)}
              </span>
            </li>
          );
        })}
      </ul>

      {!over && (timed || s.phase === 'ready' || s.phase === 'result') && <TurnTimer remaining={game.remaining} total={turnMs(rs)} />}

      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {!over && (
        <>
          {s.phase === 'ready' ? (
            <div className="gs-splash">
              <div className="gs-k">{s.sudden ? '⚡ Sudden death · first right answer wins' : `Question ${s.q} of ${s.cap}${s.final ? ' · 🖍️ Red Pen Finale ×2' : ''}`}</div>
              <div className="gs-big">
                {ty.icon} {ty.title}
              </div>
              <div className="gs-sub">
                {GS_LV[q.lvl]} · worth {v}
                {s.aim !== null ? ` · ${names[s.aim]} gets a ${s.hs}-second head start` : ''}
              </div>
              {doubled.length > 0 && <div className="gs-sub">{doubled.map((i) => `2× ${names[i]} doubled down`).join(' · ')}</div>}
            </div>
          ) : (
            <div className={`gs-card t-${q.t}`}>
              <div className="gs-prompt">
                <span className={`gs-pill v${q.lvl * 200}`}>
                  {ty.icon} {ty.title}
                </span>{' '}
                {q.prompt}
              </div>
              {doubled.length > 0 && <div className="gs-sub2">{doubled.map((i) => `2× ${names[i]}`).join(' · ')}</div>}
              {!answering && <div className="gs-body"><Body q={q} open={s.phase === 'result'} /></div>}
              {headStart && <div className="gs-bar hs">⏱ {names[s.aim!]}'s head start</div>}
              {s.phase === 'live' && !headStart && <div className="gs-bar go">GO! Buzzers live</div>}
              {s.phase === 'steal' && <div className="gs-bar steal">🚨 Steal</div>}
              {s.phase === 'answer' && !answering && <div className="gs-bar buzz">{SHAPES[s.buzzer!]} {names[s.buzzer!]} {s.stealing ? 'is stealing' : 'buzzed'}…</div>}
              {s.phase === 'result' && <Reveal q={q} />}
            </div>
          )}

          <p className="turn-line lb-status" aria-live="polite">
            {status}
          </p>
          {(s.notice || triedLine) && <p className="lb-notice" role="status">{triedLine || s.notice}</p>}
          {error && <p className="lb-notice" role="alert">{error}</p>}

          <section className="lb-gm" aria-label="Your controls">
            <span className="ff-kicker">
              Worth {v}
              {s.final ? ' (Red Pen Finale ×2)' : ''} · steal {half(v)} · wrong −{half(v)}
              {x2 > 1 ? ' · you doubled down: ×2, right or wrong' : ''}
            </span>

            {s.phase === 'ready' && s.mode === 'matched' && s.q === 1 && !s.sudden && people.map((seat) => (
              <div key={seat} className="gs-lvrow" role="group" aria-label={`${names[seat]}’s level`}>
                <span>{SHAPES[seat]} {names[seat]}</span>
                {[1, 2, 3].map((lvl) => (
                  <button key={lvl} className={s.sideLvl[seat] === lvl ? 'on' : ''} aria-pressed={s.sideLvl[seat] === lvl} onClick={() => game.humanMove(seat, { kind: 'level', lvl })}>
                    {GS_LV[lvl]}
                  </button>
                ))}
              </div>
            ))}
            {s.phase === 'ready' && !s.lead && (
              <div className="lb-row">
                {people.map((seat) => (
                  <button key={seat} className={`gs-dd ${s.powerNow[seat] ? 'on' : ''}`} disabled={!s.powerNow[seat] && s.power[seat]! <= 0} onClick={() => game.humanMove(seat, { kind: s.powerNow[seat] ? 'unpower' : 'power' })}>
                    {me === undefined ? `${names[seat]} · ` : ''}{s.powerNow[seat] ? 'Double Down ✓' : `2× Double Down (${s.power[seat]} left)`}
                  </button>
                ))}
              </div>
            )}

            {buzzers.map((seat) => {
              const value = (s.phase === 'steal' ? half(v) : v) * (s.powerNow[seat] ? 2 : 1);
              return <button key={seat} className="primary lb-big lb-buzzme" onClick={() => game.humanMove(seat, { kind: 'buzz' })}>
                🔔 {me === undefined ? `${names[seat]} · ` : ''}Buzz{s.phase === 'steal' ? ' to steal' : ''} · +{value}
              </button>;
            })}
            {(s.phase === 'live' || s.phase === 'steal') && me !== undefined && s.locked[me] && <p className="lb-meta">You are locked out of this one.</p>}

            {answering && <AnswerPad key={`${s.q}:${s.buzzer}:${s.stealing}`} q={q} timerOn={timed} onAnswer={(answer) => game.humanMove(s.buzzer!, { kind: 'answer', answer })} />}
          </section>
        </>
      )}
    </main>
  );
}

/** The card's text, for everyone but the player answering. */
function Body({ q, open }: { q: GsQuestion; open: boolean }) {
  if (q.t === 'colloc') {
    const [a, b] = (q.show ?? '').split('___');
    return (
      <>
        <div className="gs-sent">
          {a}
          <u>{open ? q.a : ' ? '}</u>
          {b}
        </div>
        <div className="gs-opts abcd">
          {q.options!.map((o, k) => (
            <span key={o} className={open && o === q.a ? 'good' : ''}>
              <b>{'abcd'[k]})</b> {o}
            </span>
          ))}
        </div>
      </>
    );
  }
  if (q.kind === 'para') return <div className="gs-para">{q.show}</div>;
  if (q.options) {
    return (
      <div className="gs-opts">
        {q.options.map((o) => (
          <span key={o} className={open && o === q.wrong ? 'bad' : ''}>
            {o}
          </span>
        ))}
      </div>
    );
  }
  if (q.t === 'spell') return <div className="gs-mis">{q.show}</div>;
  return <div className="gs-sent">{q.show}</div>;
}

function Reveal({ q }: { q: GsQuestion }) {
  const notes = [q.fixes ? `Fixes: ${q.fixes.join(' · ')}` : '', q.why && !q.fixes ? `Why: ${q.why}` : ''].filter(Boolean);
  return (
    <>
      <div className="gs-ans">{q.a}</div>
      {notes.map((n) => (
        <div key={n} className="gs-who">
          {n}
        </div>
      ))}
    </>
  );
}

/** The answering player's controls: type, tap, or tap words and type their fixes. */
function AnswerPad({ q, onAnswer, timerOn }: { q: GsQuestion; timerOn: boolean; onAnswer: (a: GsAnswer) => void }) {
  const [text, setText] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const [sel, setSel] = useState<number[]>([]);
  const [fix, setFix] = useState<Record<number, string>>({});
  const secs = answerMs(q) / 1000;
  const timing = timerOn ? ` You have ${secs} seconds.` : '';
  const meta = timerOn && <p className="lb-meta">{timing.trim()}</p>;

  if (q.t === 'colloc') {
    const [a, b] = (q.show ?? '').split('___');
    return (
      <div className="gs-pad">
        <div className="gs-sent">
          {a}
          <u> ? </u>
          {b}
        </div>
        <div className="gs-choices">
          {q.options!.map((o, i) => (
            <button key={o} className="lb-big" onClick={() => onAnswer({ kind: 'pick', i })}>
              {o}
            </button>
          ))}
        </div>
        {meta}
      </div>
    );
  }

  if (q.kind === 'para') {
    const words = tokens(q.show ?? '');
    const groups = runs(sel);
    const toggle = (i: number) => setSel((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]));
    const send = () => onAnswer({ kind: 'edits', edits: groups.map((g) => ({ at: g, text: fix[g[0]!] ?? g.map((i) => words[i]).join(' ') })) });
    return (
      <div className="gs-pad">
        <p className="ff-kicker">Tap each wrong word (tap neighbours to fix a phrase), then type what it should be.</p>
        <div className="gs-tapwords gs-para">
          {words.map((w, i) => (
            <button key={i} className={sel.includes(i) ? 'on' : ''} aria-pressed={sel.includes(i)} onClick={() => toggle(i)}>
              {w}
            </button>
          ))}
        </div>
        {groups.map((g) => {
          const was = g.map((i) => words[i]).join(' ');
          return (
            <label key={g[0]} className="gs-fix">
              <span>
                <s>{was}</s> →
              </span>
              <input type="text" maxLength={120} value={fix[g[0]!] ?? was} onChange={(e) => setFix((f) => ({ ...f, [g[0]!]: e.target.value }))} aria-label={`Fix for ${was}`} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </label>
          );
        })}
        <button className="lb-good lb-big" disabled={!groups.length} onClick={send}>
          Submit {groups.length} fix{groups.length === 1 ? '' : 'es'}
        </button>
        <p className="lb-meta">Each mistake fixed scores. Changing a word that was right costs one.{timing}</p>
      </div>
    );
  }

  if (q.options) {
    const quick = q.t === 'spell' && tapOnly(q);
    return (
      <form
        className="gs-pad lb-own"
        onSubmit={(e) => {
          e.preventDefault();
          if (pick !== null && text.trim()) onAnswer({ kind: 'pick', i: pick, text });
        }}
      >
        <p className="ff-kicker">{quick ? 'Tap the wrong part.' : 'Tap the mistake, then type it right.'}</p>
        <div className="gs-choices">
          {q.options.map((o, i) => (
            <button key={o} type="button" className={pick === i ? 'on' : ''} aria-pressed={pick === i} onClick={() => (quick ? onAnswer({ kind: 'pick', i }) : setPick(i))}>
              {o}
            </button>
          ))}
        </div>
        {!quick && (
          <>
            <input type="text" maxLength={80} placeholder={q.t === 'spell' ? 'Spell it right' : 'Type the fix'} value={text} onChange={(e) => setText(e.target.value)} aria-label="Your fix" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            <button className="lb-good lb-big" type="submit" disabled={pick === null || !text.trim()}>
              Answer
            </button>
          </>
        )}
        {meta}
      </form>
    );
  }

  const sentence = q.kind === 'rw' || q.t === 'spot';
  return (
    <form
      className="gs-pad lb-own"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onAnswer({ kind: 'text', text });
      }}
    >
      <div className={q.t === 'spell' ? 'gs-mis' : 'gs-sent'}>{q.show}</div>
      {sentence ? (
        <textarea rows={3} maxLength={300} placeholder={q.t === 'spot' ? 'Type the corrected sentence (or just the right fact)' : 'Type the sentence correctly'} value={text} onChange={(e) => setText(e.target.value)} aria-label="Your answer" autoCapitalize="off" autoCorrect="off" spellCheck={false} autoFocus />
      ) : (
        <input type="text" maxLength={60} placeholder="Spell it right" value={text} onChange={(e) => setText(e.target.value)} aria-label="Your spelling" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} autoFocus />
      )}
      <div className="lb-row">
        <button className="lb-good lb-big" type="submit" disabled={!text.trim()}>
          Answer
        </button>
        {q.kind === 'rw' && (
          <button type="button" className="lb-big" onClick={() => onAnswer({ kind: 'right' })}>
            It’s right as written
          </button>
        )}
      </div>
      <p className="lb-meta">{q.t === 'spell' ? 'Spell it exactly.' : 'Capitals, punctuation and a small typo outside the fix are forgiven.'}{timing}</p>
    </form>
  );
}

