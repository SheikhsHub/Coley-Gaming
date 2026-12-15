import { useEffect, useMemo, useState } from 'react';
import { isMuted, playChime, setMuted } from '../../ui/sound';
import { GLYPHS } from './glyphs';
import { LEVELS, RH_PUZZLES } from './puzzles';
import { MAX_ASSUMPTIONS, commit, entangled, nextPuzzle, puzzleOf, reshuffle, start, type Progress, type RhState, type Verdict } from './game';
import './redherring.css';

const PROGRESS_KEY = 'rh_progress_v1';
const HELP_KEY = 'rh_seen_help_v1';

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

function Glyph({ id, size = 20 }: { id: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={{ __html: GLYPHS[id] ?? '' }} />
  );
}

function Fish() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s4-6 10-6 8 6 10 6-4 6-10 6-10-6-10-6Z" />
      <circle cx="15" cy="11" r="1.4" fill="currentColor" />
      <path d="M22 8l-3 4 3 4" />
    </svg>
  );
}

type Banner = { tone: 'good' | 'trap' | 'info'; title: string; text: string } | null;

export function RedHerringScreen({ onExit }: { onExit: () => void }) {
  const [progress, setProgress] = useState<Progress>(() => load(PROGRESS_KEY, {}));
  const [s, setS] = useState<RhState>(() => start(nextPuzzle(load(PROGRESS_KEY, {})), Math.random));
  const [picked, setPicked] = useState<string[]>([]);
  const [banner, setBanner] = useState<Banner>(null);
  const [shake, setShake] = useState(0);
  const [modal, setModal] = useState<'help' | 'archive' | 'end' | null>(() => (load(HELP_KEY, false) ? null : 'help'));
  const [muted, setMute] = useState(isMuted());
  const puzzle = puzzleOf(s);
  const pulls = useMemo(() => entangled(puzzle, picked, s.order), [puzzle, picked, s.order]);
  const tiles = useMemo(() => new Map(puzzle.tiles.map((t) => [t.w, t])), [puzzle]);
  const over = s.status !== 'playing';
  const solvedCount = Object.values(progress).filter((x) => x.result === 'won').length;

  useEffect(() => {
    if (!over) return;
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
    setS(start(p, Math.random));
    setPicked([]);
    setBanner(null);
    setModal(null);
  };

  const tap = (w: string) => {
    if (over) return;
    tone('click');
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
      setPicked([]);
    } else {
      tone(verdict.kind === 'bait' ? 'bait' : 'thud');
      setShake((n) => n + 1);
      if (state.status === 'lost') setPicked([]);
    }
  };

  const toggleSound = () => {
    setMuted(!muted);
    setMute(!muted);
  };

  const status = pulls.size ? `${pulls.size} entangled` : 'Board stable';

  return (
    <main className="rh-page">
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
        <div className="rh-actions">
          <button className="rh-icon rh-pill" onClick={() => setModal('archive')} aria-label={`Puzzle archive, ${RH_PUZZLES.length} puzzles`}>
            <Glyph id="grid" size={14} />
            <span>{RH_PUZZLES.length}</span>
          </button>
          <button className="rh-icon rh-sound" onClick={toggleSound} aria-pressed={!muted} aria-label={muted ? 'Sound off' : 'Sound on'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M11 5 6 9H2v6h4l5 4V5z" />
              {muted ? <path d="m23 9-6 6m0-6 6 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />}
            </svg>
          </button>
          <button className="rh-icon rh-help" onClick={() => setModal('help')} aria-label="How to play">
            ?
          </button>
        </div>
      </header>

      <div className="rh-main">
        <div className="rh-meta">
          <span className="rh-id">{puzzle.id}</span>
          <span className="rh-title">{puzzle.title}</span>
          <span className={`rh-level l${puzzle.level}`}>{LEVELS[puzzle.level]}</span>
        </div>

        <div className="rh-bar">
          <span className="rh-label">
            Assumptions
            <span className="rh-pips" aria-label={`${s.left} of ${MAX_ASSUMPTIONS} Assumptions left`}>
              {Array.from({ length: MAX_ASSUMPTIONS }, (_, i) => (
                <i key={i} className={i < s.left ? '' : 'spent'} />
              ))}
            </span>
          </span>
          <span className={`rh-status ${pulls.size ? 'on' : ''}`}>{status}</span>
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
              const by = pulls.get(w);
              // An anchor shows its decoy meaning at rest and flips to its other meaning when picked.
              const flipped = !!t.g && sel;
              const glyph = t.g ? t.g[flipped ? 1 : 0] : null;
              const sense = t.s ? t.s[flipped ? 1 : 0] : '';
              const cls = ['rh-tile', sel ? 'sel' : '', by ? 'tangled' : '', flipped ? 'flip' : '', t.g ? 'anchor' : '', sel && shake ? `shake${shake % 2}` : ''].join(' ');
              return (
                <button
                  key={w}
                  className={cls}
                  onClick={() => tap(w)}
                  aria-pressed={sel}
                  aria-label={`${w}${sense ? `, ${sense}` : ''}${by ? `, entangled with ${by}` : ''}`}
                >
                  <span className="rh-glyph">{by ? <Glyph id="spark" size={16} /> : glyph ? <Glyph id={glyph} /> : null}</span>
                  <span className="rh-tw">{w}</span>
                  <span className="rh-sense">{by ? `↔ ${by}` : sense}</span>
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
            <button className="rh-btn" disabled={!picked.length} onClick={() => setPicked([])}>
              Deselect
            </button>
            <button className="rh-btn rh-primary" disabled={picked.length !== 4} onClick={onCommit}>
              Commit Link <span className="rh-count">{picked.length}/4</span>
            </button>
          </div>
        ) : (
          <div className="rh-controls">
            <button className="rh-btn" onClick={() => open(s.p)}>
              Play again
            </button>
            <button className="rh-btn rh-primary" onClick={() => open(nextPuzzle(progress, s.p))}>
              Next puzzle
            </button>
          </div>
        )}
        <p className="rh-foot">
          {solvedCount} of {RH_PUZZLES.length} solved
        </p>
      </div>

      {modal && (
        <div className="rh-backdrop" role="dialog" aria-modal="true" aria-labelledby="rh-modal-title" onClick={(e) => e.target === e.currentTarget && modal !== 'help' && setModal(null)}>
          <div className="rh-modal">
            {modal === 'help' && (
              <>
                <h2 id="rh-modal-title">How to play Red Herring</h2>
                <ol className="rh-rules">
                  <li>
                    <b>Find four Links.</b> Sort all sixteen words into four hidden Links of four.
                  </li>
                  <li>
                    <b>Watch the anchors.</b> Words with an icon have two meanings. Pick one and it flips to its other meaning, and every word it pulls on flips too.
                  </li>
                  <li>
                    <b>Spot the Red Herring.</b> One obvious four is a trap that crosses two Links. Fall for it and you’ll see why it fooled you.
                  </li>
                  <li>
                    <b>Four Assumptions.</b> Each wrong four costs one. The same wrong four twice only costs once.
                  </li>
                </ol>
                <button
                  className="rh-btn rh-primary rh-wide"
                  onClick={() => {
                    save(HELP_KEY, true);
                    setModal(null);
                  }}
                >
                  Start playing
                </button>
              </>
            )}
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
                        return (
                          <button key={p.id} className={`rh-item ${i === s.p ? 'on' : ''}`} onClick={() => open(i)}>
                            <span className="rh-id">{p.id}</span>
                            <b>{p.title}</b>
                            <span className={`rh-res ${r?.result ?? ''}`}>{r ? (r.result === 'won' ? `Solved · ${r.left} left` : 'Missed') : 'New'}</span>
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
                  <h2 id="rh-modal-title">{s.status === 'won' ? 'Puzzle untangled' : 'Out of Assumptions'}</h2>
                  <button className="rh-close" onClick={() => setModal(null)} aria-label="Close">
                    ×
                  </button>
                </div>
                <p className="rh-sub">
                  {s.status === 'won'
                    ? `You solved “${puzzle.title}” with ${s.left} of ${MAX_ASSUMPTIONS} Assumptions left.`
                    : `Here is how “${puzzle.title}” was tangled.`}
                </p>
                {puzzle.baits.map((b) => (
                  <div key={b.title} className="rh-trap">
                    <b>Red Herring: {b.title}</b>
                    <span>{b.words.join(' · ')}</span>
                    <p>{b.why}</p>
                  </div>
                ))}
                <div className="rh-controls">
                  <button className="rh-btn" onClick={() => open(s.p)}>
                    Play again
                  </button>
                  <button className="rh-btn rh-primary" onClick={() => open(nextPuzzle(progress, s.p))}>
                    Next puzzle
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
