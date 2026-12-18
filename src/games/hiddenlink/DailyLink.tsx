import { useState } from 'react';
import { play } from '../../ui/sound';
import { todayKey } from '../settable/puzzles';
import { tileText } from './rules';
import {
  DAILY_MISTAKES, dailyLinkStreak, dailyOrder, dailyPuzzle, dailyRecord, guessDaily, saveDailyRecord, shareText, startDaily,
  type DailyState,
} from './daily';
import { shareOrigin, sharePath } from '../../online/origin';

const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function dailyLinkUrl(date: string): string {
  const url = new URL(shareOrigin() + sharePath());
  url.searchParams.set('link', date);
  return url.toString();
}

/** One Hidden Link a day, the same for everyone. The first finished game is the one that counts. */
export function DailyLink({ date, onExit, onPlayFull }: { date?: string; onExit: () => void; onPlayFull?: () => void }) {
  const today = todayKey();
  const day = date ?? today;
  const puzzle = dailyPuzzle(day);
  const order = dailyOrder(day);
  const kept = dailyRecord(day);
  const [s, setS] = useState<DailyState>(() => kept
    ? { ...startDaily(), solved: kept.solved, guesses: kept.guesses, mistakes: kept.mistakes, won: kept.won, done: true }
    : startDaily());
  const [picked, setPicked] = useState<number[]>([]);
  const [line, setLine] = useState(kept ? 'You played this one. Here’s how it went.' : 'Find four groups of three.');
  const [shake, setShake] = useState(0);
  const [note, setNote] = useState('');
  const [streak, setStreak] = useState(() => dailyLinkStreak(today));

  const solvedSet = new Set(s.solved);
  const open = order.filter((t) => !solvedSet.has(Math.floor(t / 3)));
  const shown = s.done ? [...s.solved, ...[0, 1, 2, 3].filter((g) => !solvedSet.has(g))] : s.solved;

  function toggle(t: number) {
    if (s.done) return;
    setPicked((p) => (p.includes(t) ? p.filter((x) => x !== t) : p.length < 3 ? [...p, t] : p));
  }

  function submit() {
    const { state, result } = guessDaily(s, picked);
    if (result === 'repeat') { setLine('You already tried those three.'); return; }
    setS(state);
    setPicked([]);
    if (result === 'right') {
      play('good', 'hiddenlink');
      setLine(state.won ? (state.mistakes === 0 ? 'Perfect. Every group, no mistakes.' : 'All four groups. Well played.') : 'That’s a group.');
    } else {
      play('wrong', 'hiddenlink');
      setShake((n) => n + 1);
      const left = DAILY_MISTAKES - state.mistakes;
      setLine(state.done ? 'Out of tries. Here are the groups.' : `${result === 'one-away' ? 'So close: two of three. ' : 'Not a group. '}${left} ${left === 1 ? 'try' : 'tries'} left.`);
    }
    if (state.done) {
      saveDailyRecord(day, state);
      setStreak(dailyLinkStreak(today));
    }
  }

  async function share() {
    const text = shareText(day, s, dailyLinkUrl(day));
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); setNote('Result copied. Paste it in the family chat.'); } catch { setNote(text); }
  }

  return (
    <main className="play theme-hiddenlink hl-page hl-daily">
      <div className="play-bar hl-bar">
        <button className="re-back" onClick={onExit}>‹ Games</button>
        <h1>Hidden Link</h1>
      </div>
      <div className="hl-daily-head">
        <span className="dash-label">{day === today ? 'Today’s puzzle' : `Puzzle · ${dayFormat.format(new Date(day + 'T00:00:00Z'))}`}</span>
        <span className="hl-tries" aria-label={`${DAILY_MISTAKES - s.mistakes} tries left`}>
          {Array.from({ length: DAILY_MISTAKES }, (_, i) => <i key={i} className={i < DAILY_MISTAKES - s.mistakes ? 'on' : ''} />)}
        </span>
      </div>
      <p className="turn-line hl-line" aria-live="polite">{line}</p>

      {shown.map((g) => (
        <div key={g} className={`hl-daily-group hl-c${g} ${s.solved.includes(g) ? '' : 'missed'}`}>
          <strong>{puzzle.groups[g]!.link}</strong>
          <span>{puzzle.groups[g]!.items.join(' · ')}</span>
        </div>
      ))}

      {!s.done && (
        <>
          <div key={shake} className={`hl-grid ${shake ? 'hl-shake' : ''}`}>
            {open.map((t) => (
              <button key={t} className={`hl-tile ${picked.includes(t) ? 'on' : ''}`} aria-pressed={picked.includes(t)} onClick={() => toggle(t)}>
                {tileText(puzzle, t)}
              </button>
            ))}
          </div>
          <div className="rm-buttons hl-actions">
            <button className="rm-pass" disabled={!picked.length} onClick={() => setPicked([])}>Clear</button>
            <button className="primary" disabled={picked.length !== 3} onClick={submit}>Submit · {picked.length}/3</button>
          </div>
        </>
      )}

      {s.done && (
        <section className="hl-daily-done" aria-live="polite">
          <p className="hl-grid-share" aria-label="Your guesses">
            {s.guesses.map((g, i) => <span key={i}>{g.map((x, j) => <i key={j} className={`hl-c${x}`} />)}</span>)}
          </p>
          {streak > 0 && <p className="dash-best">{streak}-day streak</p>}
          <button className="primary" onClick={() => void share()}>Share result</button>
          {onPlayFull && <button className="secondary" onClick={onPlayFull}>Play Hidden Link with family</button>}
          <p className="table-note">A new puzzle every day.</p>
          {note && <p className="table-note" role="status">{note}</p>}
        </section>
      )}
    </main>
  );
}
