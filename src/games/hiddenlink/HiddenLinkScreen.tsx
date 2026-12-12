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

  return (
    <main className="play theme-hiddenlink">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Hidden Link</h1>
      </div>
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
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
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
            <p className="ff-kicker hl-kicker">
              {isSudden(s) ? 'Sudden death' : `Puzzle ${s.idx + 1} of ${s.total}`} · {p.v} a group
            </p>
            {s.solved.map((f) => (
              <div key={f.g} className="hl-solved" style={seatStyle(profiles[f.seat]!)}>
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
            {actor !== null && s.phase === 'groups' && (
              <div className="rm-buttons hl-actions">
                <button className="rm-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at })}>
                  Pass
                </button>
                <button className="primary" disabled={picked.length !== 3} onClick={() => game.humanMove(actor, { kind: 'group', tiles: picked, at })}>
                  {picked.length === 3 ? 'Lock in these three' : `Pick ${3 - picked.length} more`}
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
