import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { Character } from './Characters';
import {
  CHARACTERS,
  MAX_CLUE,
  NOT_VOTED,
  cleanClue,
  freeCharacters,
  givesAway,
  imposterRules,
  secretFor,
  type CharacterId,
  type ImposterOptions,
} from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'pick':
    case 'clue':
    case 'vote':
      return 'move';
    case 'round':
      return 'capture';
    case 'unmasked':
    case 'caught':
      return 'explosion';
    case 'escaped':
    case 'stole':
    case 'win':
      return 'win';
    case 'skip':
      return 'timeout';
    default:
      return null;
  }
}

const nameOfCharacter = (id: CharacterId | null) => CHARACTERS.find((c) => c.id === id)?.name ?? '';

/** The secret for this round, as a gallery placard. */
function Placard({ secret }: { secret: { word: string | null; imposter: boolean } }) {
  return secret.imposter ? (
    <div className="im-placard imposter">
      <span className="im-placard-tag">Your role</span>
      <strong>You're the imposter</strong>
      <span>Blend in. Listen to the clues and fake it.</span>
    </div>
  ) : (
    <div className="im-placard">
      <span className="im-placard-tag">Tonight's exhibit</span>
      <strong>{secret.word}</strong>
      <span>Give clues that prove you know it — without saying it.</span>
    </div>
  );
}

export function ImposterScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  options,
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  options: ImposterOptions;
  onExit: () => void;
  online?: OnlineHandle;
}) {
  // One screen: each player sees their secret in turn, behind a curtain.
  const [peek, setPeek] = useState<{ queue: Seat[]; showing: boolean } | null>(null);
  const [curtainFor, setCurtainFor] = useState<Seat | null>(null);
  // Callers build `options` inline; key on its values so a re-render doesn't restart the match.
  const { pack, rounds } = options;
  const config = useMemo(() => ({ seats, options: { pack, rounds }, timerOn, turnSeconds, soundFor }), [seats, pack, rounds, timerOn, turnSeconds]);
  const game = useGame(imposterRules, config, peek !== null || curtainFor !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const name = (seat: Seat) => profiles[seat]?.name ?? `Player ${seat + 1}`;
  const me = online ? online.mySeat : null;

  // New round on one screen: everyone sees their secret, one at a time.
  const roundSeen = useRef(-1);
  useEffect(() => {
    if (online || s.phase !== 'clue' || roundSeen.current === s.round) return;
    roundSeen.current = s.round;
    setPeek({ queue: Array.from({ length: s.players }, (_, i) => i), showing: false });
  }, [online, s.phase, s.round, s.players]);

  // Votes on one screen are secret: pass the device before each vote.
  const voteSeen = useRef<string>('');
  useEffect(() => {
    if (online || s.phase !== 'vote' || !game.isHumanTurn || game.seat === null) return;
    const key = `${s.round}:${game.seat}`;
    if (voteSeen.current === key) return;
    voteSeen.current = key;
    setCurtainFor(game.seat);
  }, [online, s.phase, s.round, game.seat, game.isHumanTurn]);

  // A private re-peek during the clue phase (one screen only).
  const [repeek, setRepeek] = useState<{ seat: Seat; showing: boolean } | null>(null);
  // Online: my placard can be hidden from people looking over my shoulder.
  const [hideMine, setHideMine] = useState(false);

  const [clue, setClue] = useState('');
  const [clueError, setClueError] = useState<string | null>(null);
  useEffect(() => {
    setClue('');
    setClueError(null);
  }, [s.turn, s.phase, s.round]);

  const myTurn = game.isHumanTurn && game.seat !== null && peek === null && curtainFor === null;
  const actor = game.seat;

  const sendClue = () => {
    if (actor === null) return;
    const text = cleanClue(clue);
    if (!text) return setClueError('Type a clue first.');
    const secret = secretFor(s, actor);
    if (!secret.imposter && secret.word && givesAway(text, secret.word)) return setClueError("That gives the word away. Try a different clue.");
    game.humanMove(actor, { kind: 'clue', text });
  };

  const turnLine = (() => {
    if (over) return 'The gallery is closed';
    if (peek) return 'Everyone is checking their secret';
    if (actor === null) return '';
    const who = online && actor === me ? 'You' : name(actor);
    const yours = online ? actor === me : game.isHumanTurn;
    switch (s.phase) {
      case 'pick':
        return yours ? `${who}, pick your character` : `${who} is picking a character…`;
      case 'clue':
        return yours ? `${who}, give a one-line clue` : `${who} is thinking of a clue…`;
      case 'vote':
        return yours ? `${who}, vote for the imposter` : `${who} is voting…`;
      case 'guess':
        return `Unmasked! ${who === 'You' ? 'You have' : `${who} has`} one chance to name the word`;
      case 'reveal':
        return 'Round over';
      default:
        return '';
    }
  })();

  const masked = (seat: Seat) => s.phase !== 'pick' && s.phase !== 'over' && s.revealedImposter !== seat;
  const votedCount = s.votes.filter((v) => v !== NOT_VOTED).length;

  return (
    <main className="play theme-imposter">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Imposter</h1>
      </div>

      <ul className="im-wall" aria-label="Players">
        {profiles.map((p, i) => (
          <li key={i} className={`im-frame ${actor === i && !over ? 'active' : ''} ${s.revealedImposter === i && s.phase !== 'pick' ? 'unmasked' : ''}`} style={seatStyle(p)}>
            <Character id={s.characters[i] ?? null} size={52} masked={masked(i)} title={nameOfCharacter(s.characters[i] ?? null)} />
            <span className="im-name">
              {p.name}
              {me === i ? ' (you)' : ''}
            </span>
            <span className="im-score">{s.scores[i]} {s.scores[i] === 1 ? "pt" : "pts"}</span>
          </li>
        ))}
      </ul>

      <TurnTimer remaining={peek || curtainFor !== null ? null : game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {s.phase !== 'pick' && !over && <span className="im-round">Round {s.round + 1} of {s.totalRounds} · </span>}
        {turnLine}
      </p>

      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <ul className="im-history">
          {s.history.map((h, n) => (
            <li key={n}>
              <strong>{h.word}</strong> — {name(h.imposter)} {h.outcome === 'caught' ? 'was caught' : h.outcome === 'stole' ? 'was caught but stole the word' : 'got away'}
            </li>
          ))}
        </ul>
      </ResultPanel>

      {/* One screen: the secret, one player at a time. */}
      {peek && (
        <section className="sk-card im-curtain">
          {(() => {
            const seat = peek.queue[0]!;
            if (!peek.showing)
              return (
                <>
                  <Character id={s.characters[seat] ?? null} size={88} />
                  <h2>Pass the device to {name(seat)}</h2>
                  <p>Everyone else, look away.</p>
                  <button className="primary" onClick={() => setPeek({ ...peek, showing: true })}>
                    I'm {name(seat)} — show my secret
                  </button>
                </>
              );
            return (
              <>
                <Placard secret={secretFor(s, seat)} />
                <button
                  className="primary"
                  onClick={() => {
                    const queue = peek.queue.slice(1);
                    setPeek(queue.length ? { queue, showing: false } : null);
                  }}
                >
                  Got it — hide
                </button>
              </>
            );
          })()}
        </section>
      )}

      {curtainFor !== null && (
        <section className="sk-card im-curtain">
          <Character id={s.characters[curtainFor] ?? null} size={88} />
          <h2>Pass the device to {name(curtainFor)}</h2>
          <p>Votes are secret until everyone has voted.</p>
          <button className="primary" onClick={() => setCurtainFor(null)}>
            I'm {name(curtainFor)} — let me vote
          </button>
        </section>
      )}

      {repeek && (
        <section className="sk-card im-curtain">
          {repeek.showing ? (
            <>
              <Placard secret={secretFor(s, repeek.seat)} />
              <button className="primary" onClick={() => setRepeek(null)}>
                Hide
              </button>
            </>
          ) : (
            <>
              <h2>Only {name(repeek.seat)} looks</h2>
              <button className="primary" onClick={() => setRepeek({ ...repeek, showing: true })}>
                Show my secret
              </button>
              <button className="ghost" onClick={() => setRepeek(null)}>
                Cancel
              </button>
            </>
          )}
        </section>
      )}

      {!over && !peek && curtainFor === null && !repeek && (
        <section className="im-stage">
          {/* Online: my own secret, always to hand. */}
          {online && me !== null && (s.phase === 'clue' || s.phase === 'vote') && (
            <div className="im-mine">
              {hideMine ? (
                <button className="ghost" onClick={() => setHideMine(false)}>
                  Show my secret
                </button>
              ) : (
                <>
                  <Placard secret={secretFor(s, me)} />
                  <button className="ghost small" onClick={() => setHideMine(true)}>
                    Hide
                  </button>
                </>
              )}
            </div>
          )}

          {s.phase === 'pick' && (
            <div className="im-pick">
              <p className="im-lead">Every artist needs a look. Pick the character you'll play as.</p>
              <ul className="im-grid">
                {CHARACTERS.map((c) => {
                  const owner = s.characters.indexOf(c.id);
                  const free = freeCharacters(s).includes(c.id);
                  return (
                    <li key={c.id}>
                      <button
                        className={`im-char ${owner >= 0 ? 'taken' : ''}`}
                        disabled={!myTurn || !free || actor === null}
                        onClick={() => actor !== null && game.humanMove(actor, { kind: 'pick', character: c.id })}
                      >
                        <Character id={c.id} size={72} />
                        <span>{c.name}</span>
                        {owner >= 0 && <small>{name(owner)}</small>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {(s.phase === 'clue' || s.phase === 'vote' || s.phase === 'guess') && (
            <ol className="im-clues" aria-label="Clues">
              {s.clues.length === 0 && <li className="im-empty">No clues yet. Keep them short and vague — the imposter is listening.</li>}
              {s.clues.map((c, n) => (
                <li key={n} className={c.skipped ? 'skipped' : ''} style={seatStyle(profiles[c.seat]!)}>
                  <Character id={s.characters[c.seat] ?? null} size={30} masked={masked(c.seat)} />
                  <span className="im-clue-who">{name(c.seat)}</span>
                  <span className="im-clue-text">{c.text}</span>
                </li>
              ))}
            </ol>
          )}

          {s.phase === 'clue' && myTurn && actor !== null && (
            <form
              className="im-clue-form"
              onSubmit={(e) => {
                e.preventDefault();
                sendClue();
              }}
            >
              <input
                value={clue}
                maxLength={MAX_CLUE}
                onChange={(e) => {
                  setClue(e.target.value);
                  setClueError(null);
                }}
                placeholder="One word or a short phrase"
                aria-label={`Clue for ${name(actor)}`}
                autoComplete="off"
              />
              <button className="primary" type="submit">
                Give clue
              </button>
              {clueError && <p className="im-error" role="alert">{clueError}</p>}
              {!online && (
                <button type="button" className="ghost small" onClick={() => setRepeek({ seat: actor, showing: false })}>
                  Peek at my secret
                </button>
              )}
            </form>
          )}

          {s.phase === 'vote' && (
            <div className="im-vote">
              <p className="im-lead">
                {votedCount} of {s.players} voted. Who's the imposter?
              </p>
              {myTurn && actor !== null && (
                <ul className="im-grid">
                  {profiles.map((p, i) =>
                    i === actor ? null : (
                      <li key={i}>
                        <button className="im-char" style={seatStyle(p)} onClick={() => game.humanMove(actor, { kind: 'vote', target: i })}>
                          <Character id={s.characters[i] ?? null} size={60} masked />
                          <span>{p.name}</span>
                        </button>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </div>
          )}

          {s.phase === 'guess' && actor !== null && (
            <div className="im-guess">
              <div className="im-unmask">
                <Character id={s.characters[actor] ?? null} size={110} />
                <p>
                  <strong>{name(actor)}</strong> was the imposter! {myTurn ? 'Steal the points: which word was it?' : `If ${name(actor)} names the word, they still score.`}
                </p>
              </div>
              <ul className="im-choices">
                {s.choices.map((w) => (
                  <li key={w}>
                    <button className="chip wide" disabled={!myTurn} onClick={() => game.humanMove(actor, { kind: 'guess', word: w })}>
                      {w}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {s.phase === 'reveal' && s.revealedImposter !== null && (
            <div className="im-reveal">
              <div className="im-unmask">
                <Character id={s.characters[s.revealedImposter] ?? null} size={110} />
                <p className="im-outcome">
                  {s.outcome === 'escaped' && (
                    <>
                      <strong>{name(s.revealedImposter)}</strong> was the imposter and got away! +2
                    </>
                  )}
                  {s.outcome === 'stole' && (
                    <>
                      Caught — but <strong>{name(s.revealedImposter)}</strong> named the word. +2
                    </>
                  )}
                  {s.outcome === 'caught' && (
                    <>
                      <strong>{name(s.revealedImposter)}</strong> was caught! Everyone else +1
                    </>
                  )}
                </p>
              </div>
              <p className="im-word">
                The word was <strong>{s.revealedWord}</strong>
                {s.guess && s.outcome === 'caught' ? ` (they guessed “${s.guess}”)` : ''}
              </p>
              <ul className="im-votes">
                {s.votes.map((v, i) => (
                  <li key={i}>
                    {name(i)} → {v >= 0 ? name(v) : 'no vote'}
                  </li>
                ))}
              </ul>
              {(!online || me === s.turn) && actor !== null ? (
                <button className="primary" onClick={() => game.humanMove(actor, { kind: 'next' })}>
                  {s.round + 1 >= s.totalRounds ? 'See final scores' : 'Next round'}
                </button>
              ) : (
                <p className="im-lead">Waiting for {name(s.turn)} to start the next round…</p>
              )}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
