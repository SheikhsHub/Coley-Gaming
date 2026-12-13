import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle, useNewMatch, TurnTag, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { PUZZLES } from './puzzles';
import { atOf, boardOf, canMove, hiddenLinkRules, isSudden, lastGroup, puzzleOf, tileText, type PuzzleResult } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'found' || e.kind === 'linked' ? 'capture' : e.kind === 'miss' ? 'timeout' : e.kind === 'win' ? 'win' : null;
}

export function HiddenLinkScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  puzzles,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  puzzles: number;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<PuzzleResult | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const config = useMemo(() => ({ seats, options: { puzzles }, timerOn, turnSeconds, soundFor }), [seats, puzzles, timerOn, turnSeconds]);
  const game = useGame(hiddenLinkRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.last.board.p}:${s.idx}:${s.result.kind}` : null;
  const seen = useRef<string | null>(null);
  /** Clears everything that belongs to one match. */
  const newMatch = () => {
    setShown(null);
    seen.current = null; setPicked([]);
  };
  useNewMatch(over, newMatch);
  useEffect(() => {
    if (s.last && lastKey !== seen.current) {
      seen.current = lastKey;
      setShown(s.last);
    }
  }, [s.last, lastKey]);
  useEffect(() => {
    if (!online || !shown || over) return;
    const t = setTimeout(() => setShown(null), 5000);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const actor: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  const at = atOf(s);
  useEffect(() => setPicked([]), [at, actor]);
  const p = puzzleOf(s);
  const b = boardOf(s);
  const groupOf = (t: number) => Math.floor(t / 3);
  const finder = (g: number) => s.solved.find((f) => f.g === g);
  const shared = !online && humans.length > 1;
  const me = online?.mySeat;

  const line = over
    ? 'Game over'
    : shown
      ? 'Here’s how it fits'
      : s.phase === 'link'
        ? actor !== null
          ? `${shared ? `${names[actor]}: ` : ''}what links the last three? First right wins +${p.v / 2}`
          : me !== undefined && s.locked.includes(me)
            ? 'Wrong pick. Waiting for the others…'
            : 'Waiting…'
        : actor !== null
          ? `${shared ? `${names[actor]}: ` : ''}pick three that belong together`
          : me !== undefined && s.locked.includes(me)
            ? 'Wrong group. You sit out until a group falls or everyone has tried.'
            : `${names[s.turn]} is looking…`;

  const toggle = (t: number) => setPicked((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length < 3 ? [...cur, t] : cur));

  // Who plays after the current turn on one screen (rooms let anyone eligible pick).
  const upNext = online ? [] : (() => {
    const el = s.inPlay.filter((i) => !s.locked.includes(i) && i !== s.turn);
    return [...el.filter((i) => i > s.turn), ...el.filter((i) => i < s.turn)].slice(0, 2);
  })();
  const turnPill = over
    ? 'Game over'
    : shown
      ? 'Round result'
      : online
        ? actor !== null
          ? '▶ Your turn'
          : me !== undefined && s.locked.includes(me)
            ? 'Sitting out'
            : 'Waiting'
        : `▶ ${names[s.turn]}’s turn`;

  return (
    <main className="play theme-hiddenlink hl-page">
      <div className="play-bar hl-bar">
        <button className="re-back" onClick={onExit}>
          ‹ {online ? 'Room' : 'Games'}
        </button>
        <h1>Hidden Link</h1>
      </div>
      <div className="hl-turnrow">
        <span className={`hl-turnpill ${!over && !shown && (online ? actor !== null : true) ? 'on' : ''}`}>
          <i aria-hidden /> {turnPill}
        </span>
        {upNext.length > 0 && !over && !shown && (
          <span className="hl-next">
            Next:
            {upNext.map((i) => (
              <span key={i} className="hl-nextchip">
                {names[i]}
              </span>
            ))}
          </span>
        )}
      </div>
      <details className="sk-panel hl-scores">
        <summary>
          Scores <span>{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</span>
        </summary>
        <ul className="dm-seats">
          {profiles.map((pr, i) => (
            <li key={i} className={`dm-seat ${!over && !shown && (online ? canMove(s, i) : game.seat === i) ? 'active' : ''}`} style={seatStyle(pr)}>
              <span className="seat-badge small">
                <Icon id={pr.icon} size={18} />
              </span>
              <span className="dm-seat-text">
                <span className="chip-name">{pr.name}</span>
                <span className="chip-sub">
                  {s.scores[i]}
                  {over || shown ? '' : !s.inPlay.includes(i) ? ' · sits out' : s.locked.includes(i) ? ' · sitting out' : ''}
                </span>
                {!online && !over && !shown && game.seat === i && <TurnTag text={turnLabel(i, seats)} />}
              </span>
            </li>
          ))}
        </ul>
      </details>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line hl-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart ? () => { newMatch(); game.restart?.(); } : undefined} onExit={onExit}>
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {shown ? (
        <ResultCard r={shown} profiles={profiles} onNext={over ? undefined : () => setShown(null)} online={!!online} />
      ) : (
        !over && (
          <>
            <section className="hl-tracker" aria-label="Four groups of three">
              <div className="hl-trackhead">
                <span className="hl-eyebrow">Four groups of three</span>
                <span className="hl-found">
                  {s.solved.length} of 4 found
                </span>
              </div>
              <div className="hl-chips">
                {[0, 1, 2, 3].map((k) => (
                  <span key={k} className={`hl-gchip ${k < s.solved.length ? 'done' : ''}`}>
                    <span className="hl-dots" aria-hidden>
                      <i />
                      <i />
                      <i />
                    </span>
                    {k < s.solved.length ? '✓ ' : ''}Group {k + 1}
                  </span>
                ))}
              </div>
              <p className="ff-kicker hl-kicker">
                {isSudden(s) ? 'Sudden death' : `Puzzle ${s.idx + 1} of ${s.total}`} · {p.v} a group
              </p>
            </section>
            {s.solved.map((f, k) => (
              <div key={f.g} className={`hl-solved hl-banner hl-g${k % 4}`}>
                <span className="hl-bannerhead">
                  ✓ Group {k + 1} · Found by {names[f.seat]}
                </span>
                <b>{p.groups[f.g]!.link}</b>
                <span>{p.groups[f.g]!.items.join(' · ')}</span>
              </div>
            ))}
            <div className="hl-grid">
              {b.order
                .filter((t) => !finder(groupOf(t)))
                .map((t) => (
                  <button
                    key={t}
                    className={`hl-tile ${picked.includes(t) ? 'on' : ''}`}
                    disabled={actor === null || s.phase === 'link'}
                    aria-pressed={picked.includes(t)}
                    onClick={() => toggle(t)}
                  >
                    {tileText(p, t)}
                  </button>
                ))}
            </div>
            {picked.length > 0 && s.phase === 'groups' && (
              <div className="hl-selected">
                <span>
                  Selected: <b>{picked.map((t) => tileText(p, t)).join(' · ')}</b>
                </span>
                <button onClick={() => setPicked([])}>Clear</button>
              </div>
            )}
            {actor !== null && s.phase === 'groups' && (
              <div className="rm-buttons hl-actions">
                <button className="rm-pass hl-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at })}>
                  <span aria-hidden>↱ </span>Pass
                </button>
                <button className="primary hl-pick" disabled={picked.length !== 3} aria-label={picked.length === 3 ? 'Pick these three' : `Pick three: ${picked.length} of 3 chosen`} onClick={() => game.humanMove(actor, { kind: 'group', tiles: picked, at })}>
                  <span>Pick Three</span>
                  <span className={`hl-count ${picked.length === 3 ? 'full' : ''}`}>
                    {picked.length}/3{picked.length === 3 ? ' ✓' : ''}
                  </span>
                </button>
              </div>
            )}
            {actor !== null && s.phase === 'link' && (
              <div className="hl-links">
                {s.options.map((o) => (
                  <button key={o} className="hl-link" onClick={() => game.humanMove(actor, { kind: 'link', pick: o, at })}>
                    {o}
                  </button>
                ))}
              </div>
            )}
            {s.phase === 'link' && actor === null && <p className="ff-stakes hl-wait">Last group: {p.groups[lastGroup(s)]!.items.join(' · ')}</p>}
          </>
        )
      )}
    </main>
  );
}

function ResultCard({ r, profiles, onNext, online }: { r: PuzzleResult; profiles: PlayerProfile[]; onNext?: () => void; online: boolean }) {
  const p = PUZZLES[r.board.p]!;
  const by = (g: number) => r.solved.find((f) => f.g === g);
  return (
    <section className="ff-card hl-card reveal" aria-live="polite">
      <p className="ff-kicker">{r.sudden ? 'Sudden death' : 'The groups'}</p>
      {p.groups.map((g, i) => {
        const f = by(i);
        return (
          <div key={i} className={`hl-solved ${f ? '' : 'missed'}`} style={f ? seatStyle(profiles[f.seat]!) : undefined}>
            <b>{g.link}</b>
            <span>{g.items.join(' · ')}</span>
            <small>{f ? profiles[f.seat]!.name : 'nobody'}</small>
          </div>
        );
      })}
      {onNext && (
        <button className="primary" onClick={onNext}>
          {online ? 'Got it' : 'Next puzzle'}
        </button>
      )}
    </section>
  );
}
