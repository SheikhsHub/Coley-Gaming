import { useEffect, useMemo, useState } from 'react';
import { isMuted, playChime } from '../../ui/sound';
import { shareResult } from '../../ui/share';
import { Confetti } from '../../ui/Confetti';
import { haptic } from '../../ui/feedback';
import { recordDailyCompletion } from '../../ui/dailyProgress';
import { dailyIndex, dailyShareText, dateKey, loadDaily, recordDaily, streakOf } from './daily';
import { GLYPHS } from './glyphs';
import { LEVELS, RH_PUZZLES } from './puzzles';
import { MAX_ASSUMPTIONS, commit, nextPuzzle, puzzleOf, reshuffle, reveal, revealsLeft, secondMeaning, start, type Progress, type RhState, type Verdict } from './game';
import './redherring.css';

const PROGRESS_KEY = 'rh_progress_v1';

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked */
  }
}

let ctx: AudioContext | null = null;
/** Short synthesized feedback: a tap, a thud for a wrong four, a rising triad for a Link. Follows the app's sound switch. */
function tone(kind: 'click' | 'thud' | 'solve' | 'bait') {
  if (isMuted()) return;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain).connect(ctx.destination);
    const f = osc.frequency;
    if (kind === 'click') {
      osc.type = 'triangle';
      f.setValueAtTime(520, now);
      f.exponentialRampToValueAtTime(180, now + 0.045);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (kind === 'solve') {
      osc.type = 'sine';
      f.setValueAtTime(440, now);
      f.setValueAtTime(554.37, now + 0.08);
      f.setValueAtTime(659.25, now + 0.16);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.start(now);
      osc.stop(now + 0.35);
    } else {
      osc.type = 'sine';
      f.setValueAtTime(kind === 'bait' ? 180 : 140, now);
      f.exponentialRampToValueAtTime(52, now + 0.24);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.start(now);
      osc.stop(now + 0.26);
    }
  } catch {
    /* no audio */
  }
  // A bump on phones that support it: light for a tap, firm for a trap.
  try {
    if (kind !== 'click') navigator.vibrate?.(kind === 'bait' ? [40, 40, 60] : kind === 'thud' ? 35 : [15, 30, 15]);
  } catch {
    /* no vibration */
  }
}

export function Glyph({ id, size = 20 }: { id: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={{ __html: GLYPHS[id] ?? '' }} />
  );
}

export function Fish() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s4-6 10-6 8 6 10 6-4 6-10 6-10-6-10-6Z" />
      <circle cx="15" cy="11" r="1.4" fill="currentColor" />
      <path d="M22 8l-3 4 3 4" />
    </svg>
  );
}

type Banner = { tone: 'good' | 'trap' | 'info'; title: string; text: string } | null;

export function RedHerringScreen({ onExit, daily }: { onExit: () => void; daily?: { n: number } }) {
  const [progress, setProgress] = useState<Progress>(() => load(PROGRESS_KEY, {}));
  const [isDaily, setIsDaily] = useState(!!daily);
  const [s, setS] = useState<RhState>(() => start(daily ? dailyIndex(daily.n) : nextPuzzle(load(PROGRESS_KEY, {})), Math.random));
  const [shareNote, setShareNote] = useState('');
  const [streak, setStreak] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [banner, setBanner] = useState<Banner>(null);
  const [shake, setShake] = useState(0);
  // How to play and sound live in the app's shared "?" and speaker buttons, like every other game.
  const [modal, setModal] = useState<'archive' | 'end' | null>(null);
  const puzzle = puzzleOf(s);
  const [revealing, setRevealing] = useState(false);
  const reveals = revealsLeft(s);
  const tiles = useMemo(() => new Map(puzzle.tiles.map((t) => [t.w, t])), [puzzle]);
  const over = s.status !== 'playing';
  const solvedCount = Object.values(progress).filter((x) => x.result === 'won').length;

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setModal(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal]);

  useEffect(() => {
    if (!over) return;
    if (s.status === 'won') recordDailyCompletion('redherring', dateKey());
    if (isDaily && s.status === 'won') setStreak(streakOf(recordDaily(dateKey(), s.left), dateKey()));
    else if (isDaily) setStreak(streakOf(loadDaily(), dateKey()));
    const next = { ...progress, [puzzle.id]: { result: s.status as 'won' | 'lost', left: s.left } };
    // Keep the better result when a puzzle is replayed.
    const prev = progress[puzzle.id];
    if (prev?.result === 'won' && (s.status !== 'won' || prev.left >= s.left)) return void setModal('end');
    setProgress(next);
    save(PROGRESS_KEY, next);
    const t = setTimeout(() => setModal('end'), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);

  const open = (p: number) => {
    setIsDaily(false);
    setS(start(p, Math.random));
    setPicked([]);
    setBanner(null);
    setModal(null);
    setRevealing(false);
  };

  const tap = (w: string) => {
    if (over) return;
    tone('click');
    if (revealing) {
      setRevealing(false);
      const r = reveal(s, w);
      if (!r) return void setBanner({ tone: 'info', title: 'Already checked', text: 'That word has been revealed. No reveal was spent.' });
      setS(r.state);
      setBanner(r.flipped ? { tone: 'info', title: 'Two meanings', text: 'The tile shows its second one.' } : { tone: 'info', title: 'One meaning', text: 'This word has no second meaning. The reveal is used up.' });
      return;
    }
    setPicked((cur) => (cur.includes(w) ? cur.filter((x) => x !== w) : cur.length < 4 ? [...cur, w] : cur));
  };

  const say = (v: Verdict): Banner => {
    switch (v.kind) {
      case 'link':
        return { tone: 'good', title: 'Link locked', text: puzzle.links[v.link]!.title };
      case 'bait': {
        const b = puzzle.baits[v.bait]!;
        return { tone: 'trap', title: `Red Herring: ${b.title}`, text: b.why };
      }
      case 'close':
        return { tone: 'info', title: 'Three of these share a Link', text: 'One word belongs somewhere else.' };
      case 'repeat':
        return { tone: 'info', title: 'Already tried', text: 'That four didn’t cost you again.' };
      default:
        return { tone: 'info', title: 'False assumption', text: 'Those four don’t form a Link.' };
    }
  };

  const onCommit = () => {
    if (picked.length !== 4 || over) return;
    const { state, verdict } = commit(s, picked);
    setS(state);
    setBanner(say(verdict));
    if (verdict.kind === 'link') {
      // Same chime as every right answer in the suite.
      playChime();
      haptic(state.status === 'won' ? 'win' : 'success');
      setPicked([]);
      setRevealing(false);
    } else {
      tone(verdict.kind === 'bait' ? 'bait' : 'thud');
      haptic('error');
      setShake((n) => n + 1);
      if (state.status === 'lost') setPicked([]);
    }
  };

  const shareText = () =>
    isDaily && daily
      ? dailyShareText(daily.n, s.status === 'won', s.left, MAX_ASSUMPTIONS, streak)
      : `Red Herring ${puzzle.id}\n${s.status === 'won' ? `Solved with ${s.left} of ${MAX_ASSUMPTIONS} assumptions left` : 'Out of assumptions'}`;
  const share = async () => {
    const r = await shareResult(shareText());
    setShareNote(r === 'copied' ? 'Copied. Paste it anywhere.' : r === 'failed' ? 'Could not share from here.' : '');
  };

  return (
    <main className="rh-page">
      <Confetti active={s.status === 'won'} />
      <header className="rh-top">
        <button className="rh-icon rh-back" onClick={onExit} aria-label="Back to games">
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
      </header>

      <div className="rh-main">
        <div className="rh-meta">
          <span className="rh-id">{puzzle.id}</span>
          {/* The title is the payoff: only the finished screen shows it. */}
          <span className="rh-title">{over ? puzzle.title : isDaily && daily ? `Daily #${daily.n}` : ''}</span>
          <span className={`rh-level l${puzzle.level}`}>{LEVELS[puzzle.level]}</span>
          <button className="rh-icon rh-pill" onClick={() => setModal('archive')} aria-label={`Puzzle archive, ${RH_PUZZLES.length} puzzles`}>
            <Glyph id="grid" size={14} />
            <span>{RH_PUZZLES.length} puzzles</span>
          </button>
        </div>

        <div className="rh-bar">
          <span className="rh-label">
            Assumptions left
            <span className="rh-pips" aria-label={`${s.left} of ${MAX_ASSUMPTIONS} assumptions left`}>
              {Array.from({ length: MAX_ASSUMPTIONS }, (_, i) => (
                <i key={i} className={i < s.left ? '' : 'spent'} />
              ))}
            </span>
          </span>
          <span className={`rh-status ${reveals > 0 ? 'on' : ''}`}>Reveals left: {reveals}</span>
        </div>

        <div className={`rh-banner ${banner ? `show ${banner.tone}` : ''}`} role="status" aria-live="polite">
          {banner && (
            <>
              <b>{banner.title}</b> {banner.text}
            </>
          )}
        </div>

        <div className="rh-solved">
          {s.solved.map((li, k) => {
            const l = puzzle.links[li]!;
            return (
              <div key={li} className={`rh-link t${li + 1} ${k >= s.found ? 'missed' : ''}`}>
                <b>{l.title}</b>
                <span>{l.words.join(' · ')}</span>
              </div>
            );
          })}
        </div>

        {s.order.length > 0 && (
          <div className="rh-grid" key={puzzle.id}>
            {s.order.map((w) => {
              const t = tiles.get(w)!;
              const sel = picked.includes(w);
              // Only a word you spent a reveal on, and that has two meanings, shows its second one.
              const second = s.used.includes(w) ? secondMeaning(t) : null;
              const cls = ['rh-tile', sel ? 'sel' : '', second ? 'revealed' : '', revealing ? 'aimed' : '', sel && shake ? `shake${shake % 2}` : ''].join(' ');
              return (
                <button
                  key={w}
                  className={cls}
                  onClick={() => tap(w)}
                  aria-pressed={sel}
                  aria-label={`${w}${second ? `, also: ${second.text}` : ''}`}
                >
                  <span className="rh-glyph">{second?.glyph ? <Glyph id={second.glyph} /> : null}</span>
                  <span className="rh-tw">{w}</span>
                  <span className="rh-sense">{second ? second.text : ''}</span>
                </button>
              );
            })}
          </div>
        )}

        {!over ? (
          <div className="rh-controls">
            <button className="rh-btn" onClick={() => { tone('click'); setS(reshuffle(s, Math.random)); }}>
              Shuffle
            </button>
            <button className={`rh-btn ${revealing ? 'armed' : ''}`} aria-pressed={revealing} disabled={reveals < 1 && !revealing} onClick={() => { setRevealing((r) => !r); setBanner(revealing ? null : { tone: 'info', title: 'Reveal', text: 'Tap a word to check for a second meaning.' }); }}>
              Reveal <span className="rh-count">{reveals}</span>
            </button>
            <button className="rh-btn" disabled={!picked.length} onClick={() => setPicked([])}>
              Deselect
            </button>
            <button className="rh-btn rh-primary" disabled={picked.length !== 4} onClick={onCommit}>
              Commit Link <span className="rh-count">{picked.length}/4</span>
            </button>
          </div>
        ) : (
          <div className="rh-controls rh-end">
            <button className="share-btn" onClick={share}>
              Share
            </button>
            {isDaily ? (
              <button className="rh-btn rh-primary" onClick={() => open(nextPuzzle(progress, s.p))}>
                More puzzles
              </button>
            ) : (
              <>
                <button className="rh-btn" onClick={() => open(s.p)}>
                  Play again
                </button>
                <button className="rh-btn rh-primary" onClick={() => open(nextPuzzle(progress, s.p))}>
                  Next puzzle
                </button>
              </>
            )}
          </div>
        )}
        {over && shareNote && <p className="share-note" aria-live="polite">{shareNote}</p>}
      </div>

      {modal && (
        <div className="rh-backdrop" role="dialog" aria-modal="true" aria-labelledby="rh-modal-title" onClick={(e) => e.target === e.currentTarget && setModal(null)}>
          <div className="rh-modal">
            {modal === 'archive' && (
              <>
                <div className="rh-modalhead">
                  <h2 id="rh-modal-title">Puzzle archive</h2>
                  <button className="rh-close" onClick={() => setModal(null)} aria-label="Close">
                    ×
                  </button>
                </div>
                <p className="rh-sub">
                  {solvedCount} of {RH_PUZZLES.length} solved
                </p>
                {[1, 2, 3].map((lv) => (
                  <section key={lv} className="rh-tier">
                    <h3>{LEVELS[lv]}</h3>
                    {RH_PUZZLES.map((p, i) => ({ p, i }))
                      .filter(({ p }) => p.level === lv)
                      .map(({ p, i }) => {
                        const r = progress[p.id];
                        const activeInProgress = i === s.p && !r && s.solved.length > 0;
                        return (
                          <button key={p.id} className={`rh-item ${i === s.p ? 'on' : ''}`} onClick={() => open(i)}>
                            <span className="rh-id">{p.id}</span>
                            <b>{r ? p.title : activeInProgress ? 'In progress' : 'Not played yet'}</b>
                            <span className={`rh-res ${r?.result ?? ''}`}>
                              {r ? (r.result === 'won' ? `Solved · ${r.left} left` : 'Missed') : activeInProgress ? `${s.solved.length}/4 found` : 'New'}
                            </span>
                          </button>
                        );
                      })}
                  </section>
                ))}
              </>
            )}
            {modal === 'end' && (
              <>
                <div className="rh-modalhead">
                  <h2 id="rh-modal-title">{s.status === 'won' ? 'Puzzle untangled' : 'Out of assumptions'}</h2>
                  <button className="rh-close" onClick={() => setModal(null)} aria-label="Close">
                    ×
                  </button>
                </div>
                <p className="rh-sub">
                  {s.status === 'won'
                    ? `You solved “${puzzle.title}” with ${s.left} of ${MAX_ASSUMPTIONS} assumptions left.`
                    : `Here is how “${puzzle.title}” was tangled.`}
                  {isDaily && s.status === 'won' && streak > 0 ? ` ${streak}-day streak.` : ''}
                </p>
                {puzzle.baits.map((b) => (
                  <div key={b.title} className="rh-trap">
                    <b>Red Herring: {b.title}</b>
                    <span>{b.words.join(' · ')}</span>
                    <p>{b.why}</p>
                  </div>
                ))}
                <button className="share-btn" onClick={share}>
                  Share
                </button>
                <div className="rh-controls">
                  {!isDaily && (
                    <button className="rh-btn" onClick={() => open(s.p)}>
                      Play again
                    </button>
                  )}
                  <button className="rh-btn rh-primary" onClick={() => open(nextPuzzle(progress, s.p))}>
                    {isDaily ? 'More puzzles' : 'Next puzzle'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
