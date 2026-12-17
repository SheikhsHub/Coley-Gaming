import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { TRAIT_CATS, TRAIT_ICON, caseById, type TraitCat } from './cases';
import { ABSTAIN, MAX_STATEMENT, NOT_VOTED, PLACES, isBad, silenceFrom, mysteryRules, type Card, type MysteryOptions, type MysteryState, type Role } from './rules';
import { formatVoiceLabel, rankNarratorVoices, speakNaturally } from './voice';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'act':
    case 'talk':
    case 'share':
    case 'vote':
      return 'move';
    case 'dawn':
      return e.seat === undefined ? 'capture' : 'explosion';
    case 'jailed':
      return 'capture';
    case 'win':
      return 'win';
    case 'timeout-act':
      return 'timeout';
    default:
      return null;
  }
}

const ROLE_INFO: Record<Role, { title: string; goal: string }> = {
  killer: { title: 'The Killer', goal: 'Don’t get caught. Plant fake evidence, and later in the game you may silence one player each night. Win if the case goes cold or the town shrinks to your team’s size.' },
  accomplice: { title: 'The Accomplice', goal: 'Protect the Killer. Plant fake evidence to frame the innocent. You win if the Killer wins.' },
  detective: { title: 'The Detective', goal: 'Solve it. Each night, search — or send one card to the lab to learn if it is genuine or planted. Careful: the Killer would love to silence you.' },
  witness: { title: 'A Witness', goal: 'You are innocent. Search for evidence, share what you find, and vote the Killer into jail.' },
};

const KIND_LABEL: Record<Card['kind'], string> = { trait: 'Evidence', alibi: 'Alibi', herring: 'Evidence', weapon: 'Weapon', lab: 'Lab result' };

function EvidenceCard({ card, places, isNew, mark }: { card: Card; places: string[]; isNew?: boolean; mark?: 'planted' | 'genuine' }) {
  return (
    <div className={`mx-card k-${card.kind} ${isNew ? 'new' : ''} ${mark ?? ''}`}>
      <span className="mx-card-tag">
        {KIND_LABEL[card.kind]}
        {card.place !== null ? ` · ${places[card.place]}` : ''}
        {isNew ? ' · NEW' : ''}
        {mark === 'planted' ? ' · PLANTED' : ''}
      </span>
      <span className="mx-card-text">{card.text}</span>
    </div>
  );
}

export function MysteryScreen({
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
  options: MysteryOptions;
  onExit: () => void;
  online?: OnlineHandle;
}) {
  const humans = seats.filter((c) => c.kind === 'human').length;
  const shared = !online && humans > 1;
  // One screen: hide each turn behind a curtain; after a secret night action, a confirm screen.
  const [curtain, setCurtain] = useState<Seat | null>(null);
  const [done, setDone] = useState<{ seat: Seat; handBefore: number } | null>(null);
  const { caseId } = options;
  const namesKey = (options.names ?? []).join('\u0000');
  const config = useMemo(() => ({ seats, options: { caseId, names: namesKey ? namesKey.split('\u0000') : [] }, timerOn, turnSeconds, soundFor }), [seats, caseId, namesKey, timerOn, turnSeconds]);
  const [reading, setReading] = useState(false);
  const game = useGame(mysteryRules, config, curtain !== null || done !== null, online);
  const s: MysteryState = game.session.game;
  const file = caseById(s.caseId);
  const places = file.places.map((p) => p.name);
  const over = s.phase === 'over';
  const me = online ? online.mySeat : null;
  const persona = (seat: Seat) => file.personas[s.personas[seat] ?? 0]!;
  const name = (seat: Seat) => profiles[seat]?.name ?? `Player ${seat + 1}`;
  // A player who plays themselves (name matches the suspect) is shown once.
  const same = (seat: Seat) => persona(seat).name.toLowerCase().split(' ').includes(name(seat).toLowerCase().trim());
  const who = (seat: Seat) => (same(seat) ? persona(seat).name : `${name(seat)} (${persona(seat).name})`);

  // Whose private file is on screen: online, always mine; one screen, the player whose turn it is, once the curtain is lifted.
  const [viewer, setViewer] = useState<Seat | null>(online ? online.mySeat : shared ? null : Math.max(0, seats.findIndex((c) => c.kind === 'human')));
  const lastTurn = useRef<string>('');
  useEffect(() => {
    if (online || !shared || over || done) return;
    // Nobody's file stays open on the shared screen during the verdict.
    if (s.phase === 'verdict') setViewer(null);
    if (s.phase === 'verdict' || !game.isHumanTurn || game.seat === null) return;
    const key = `${s.round}:${s.phase}:${game.seat}`;
    if (lastTurn.current === key) return;
    lastTurn.current = key;
    setViewer(null);
    setCurtain(game.seat);
  }, [online, shared, over, done, s.phase, s.round, game.seat, game.isHumanTurn]);

  const roleOf = (seat: Seat): Role | null => {
    const r = s.roles[seat] ?? null;
    if (over || s.standing[seat] !== 'in') return r;
    if (viewer === null) return null;
    if (seat === viewer) return r;
    return isBad(s.roles[viewer] ?? null) && isBad(r) ? r : null;
  };

  const myTurn = game.isHumanTurn && game.seat !== null && curtain === null && done === null && (online ? true : viewer === game.seat || !shared);
  const actor = game.seat;
  const myRole = viewer !== null ? (s.roles[viewer] ?? null) : null;
  const hand = viewer !== null ? (s.hands[viewer] ?? []) : [];
  const pileSize = (i: number) => s.pileSizes?.[i] ?? s.piles[i]?.length ?? 0;
  const killerSeat = s.roles.indexOf('killer');

  // Online: highlight cards that arrived since I last looked.
  const seenIds = useRef<Set<string>>(new Set());
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    const fresh = hand.filter((c) => !seenIds.current.has(c.id)).map((c) => c.id);
    if (!fresh.length) return;
    fresh.forEach((id) => seenIds.current.add(id));
    if (s.round > 1 || s.phase !== 'night' || fresh.length < 3) setNewIds(new Set(fresh));
  }, [hand, s.round, s.phase]);

  const act = (move: Parameters<typeof game.humanMove>[1]) => {
    if (actor === null) return;
    if (!online && shared && s.phase === 'night') setDone({ seat: actor, handBefore: s.hands[actor]!.length });
    game.humanMove(actor, move);
  };

  // Night tools.
  const [tool, setTool] = useState<'search' | 'plant' | 'silence' | 'lab'>('search');
  const [plantPlace, setPlantPlace] = useState(0);
  const [plantCat, setPlantCat] = useState<TraitCat>('shoes');
  const [plantValue, setPlantValue] = useState('');
  // Talk.
  const [shareId, setShareId] = useState<string | null>(null);
  const [statement, setStatement] = useState('');
  useEffect(() => {
    setTool('search');
    setShareId(null);
    setStatement('');
  }, [s.turn, s.phase, s.round]);

  const falseValues = (cat: TraitCat) => {
    const c = TRAIT_CATS.find((x) => x.id === cat)!;
    const truth = killerSeat >= 0 && s.roles[killerSeat] !== null ? s.traits[killerSeat]![cat] : null;
    return (c.values as readonly string[]).filter((v) => v !== truth);
  };
  const plantChoice = falseValues(plantCat).includes(plantValue) ? plantValue : (falseValues(plantCat)[0] ?? '');

  const labbed = new Set(hand.filter((c) => c.kind === 'lab').map((c) => c.labOf));
  const labResult = (id: string) => hand.find((c) => c.kind === 'lab' && c.labOf === id);
  const boardCards = s.board.flatMap((b) => (b.card ? [b.card] : []));

  const phaseLine = (() => {
    if (over) return s.winner === 'town' ? 'Case closed — the Killer is behind bars' : 'The Killer got away';
    if (actor === null) return '';
    const you = online && actor === me;
    const nm = you ? 'You' : name(actor);
    switch (s.phase) {
      case 'night':
        return myTurn ? `Night ${s.round}. ${nm}, make your secret move` : `Night ${s.round}. ${nm} is moving in the dark…`;
      case 'talk':
        return myTurn ? `${nm}, share evidence or speak your mind` : `${nm} has the floor…`;
      case 'vote':
        return myTurn ? `${nm}, accuse someone — or don’t` : `${nm} is voting…`;
      case 'verdict':
        return 'The verdict';
      default:
        return '';
    }
  })();

  const votedCount = s.votes.filter((v) => v !== NOT_VOTED).length;
  const aliveCount = s.standing.filter((x) => x === 'in').length;
  const lastVerdict = s.verdicts[s.verdicts.length - 1];
  const doneCard = done && s.hands[done.seat]!.length > done.handBefore ? s.hands[done.seat]![s.hands[done.seat]!.length - 1] : undefined;

  return (
    <main className="play theme-mystery">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Murder Mystery</h1>
      </div>

      <details className="mx-file" open={s.round === 1 && s.phase === 'night'}>
        <summary>
          <span className="mx-stamp">CASE FILE</span> {file.title}
        </summary>
        <button className="primary mx-readaloud-open" onClick={() => setReading(true)}>Read the case aloud</button>
        <p className="mx-intro">{file.intro}</p>
        <dl className="mx-facts">
          <dt>Victim</dt>
          <dd>
            <strong>{file.victim}</strong> — {file.victimNote}
          </dd>
          <dt>Found</dt>
          <dd>
            At the <strong>{places[s.scene]}</strong>. {file.found}
          </dd>
          <dt>Time of death</dt>
          <dd>{file.timeOfDeath}</dd>
          <dt>Rounds</dt>
          <dd>
            Round {s.round} of {s.maxRounds}. Unsolved after round {s.maxRounds}, the Killer walks.
          </dd>
        </dl>
      </details>

      {reading && (
        <ReadAloud
          title={file.title}
          pages={casePages(file.intro, [
            ['The victim', `${file.victim}. ${file.victimNote}`],
            ['Where they were found', `At the ${places[s.scene]}. ${file.found}`],
            ['Time of death', file.timeOfDeath],
            ['The rules of the night', `We have ${s.maxRounds} rounds. If the case is still unsolved after round ${s.maxRounds}, the Killer walks free.`],
          ])}
          onClose={() => setReading(false)}
        />
      )}

      <ul className="mx-suspects" aria-label="Suspects">
        {profiles.map((p, i) => {
          const role = roleOf(i);
          return (
            <li key={i} className={`mx-dossier ${actor === i && !over ? 'active' : ''} ${s.standing[i]}`} style={seatStyle(p)}>
              <span className="mx-persona">{persona(i).name}</span>
              <span className="mx-player">
                {same(i) ? 'playing themselves' : p.name}
                {me === i || (viewer === i && !online) ? ' (you)' : ''}
              </span>
              <span className="mx-traits" aria-label={TRAIT_CATS.map((c) => s.traits[i]![c.id]).join(', ')}>
                {TRAIT_CATS.map((c) => (
                  <span key={c.id} title={s.traits[i]![c.id]}>
                    {TRAIT_ICON[s.traits[i]![c.id]] ?? '?'}
                  </span>
                ))}
              </span>
              {s.standing[i] !== 'in' && <span className="mx-badge">{s.standing[i] === 'silenced' ? 'SILENCED' : 'JAILED'}</span>}
              {role && (s.standing[i] !== 'in' || over || i !== viewer) && <span className="mx-role">{ROLE_INFO[role].title}</span>}
            </li>
          );
        })}
      </ul>

      <details className="mx-legend">
        <summary>What the icons mean</summary>
        <p>
          {Object.entries(TRAIT_ICON).map(([k, v]) => (
            <span key={k}>
              {v} {k}
            </span>
          ))}
        </p>
      </details>

      <TurnTimer remaining={curtain !== null || done ? null : game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {phaseLine}
      </p>

      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        {over && killerSeat >= 0 && (
          <div className="mx-solution">
            <p>
              <strong>{who(killerSeat)}</strong> killed {file.victim}
              {s.weapon >= 0 ? ` with the ${file.weapons[s.weapon]}` : ''} at the {places[s.scene]}.
            </p>
            {s.motive >= 0 && <p className="mx-motive">Motive: {file.motives[s.motive]}</p>}
            <ul className="mx-cast">
              {s.roles.map((r, i) => (
                <li key={i}>
                  {who(i)} — {r ? ROLE_INFO[r].title : '?'}
                </li>
              ))}
            </ul>
            {boardCards.some((c) => c.planted) && (
              <>
                <p className="mx-motive">Fake evidence on the board:</p>
                {boardCards.filter((c) => c.planted).map((c) => (
                  <EvidenceCard key={c.id} card={c} places={places} mark="planted" />
                ))}
              </>
            )}
          </div>
        )}
      </ResultPanel>

      {curtain !== null && (
        <section className="sk-card mx-curtain">
          <span className="mx-stamp">CONFIDENTIAL</span>
          <h2>Pass the device to {name(curtain)}</h2>
          <p>Everyone else, look away.</p>
          <button
            className="primary"
            onClick={() => {
              setViewer(curtain);
              setCurtain(null);
            }}
          >
            I'm {name(curtain)} — open my file
          </button>
        </section>
      )}

      {done && !over && (
        <section className="sk-card mx-curtain">
          {doneCard ? (
            <>
              <h2>You found something</h2>
              <EvidenceCard card={doneCard} places={places} isNew />
            </>
          ) : (
            <h2>Done. Your move is locked in.</h2>
          )}
          <button
            className="primary"
            onClick={() => {
              setDone(null);
              setViewer(null);
            }}
          >
            Hide my file
          </button>
        </section>
      )}

      {!over && curtain === null && !done && (
        <section className="mx-stage">
          {s.phase === 'talk' && s.dawn && (
            <div className="mx-dawn" role="status">
              {s.dawn.silenced !== null ? (
                <>
                  ☀️ Morning. <strong>{who(s.dawn.silenced)}</strong> was found silenced. They were {s.roles[s.dawn.silenced] ? ROLE_INFO[s.roles[s.dawn.silenced]!].title.toLowerCase() : 'innocent'}. Their evidence is now on the board.
                </>
              ) : (
                <>☀️ Morning. Everyone made it through the night.</>
              )}
            </div>
          )}

          {/* Private file. */}
          {viewer !== null && myRole && (online || viewer === actor) && (
            <section className={`mx-private ${isBad(myRole) ? 'bad' : ''}`}>
              <span className="mx-stamp">YOUR FILE · {ROLE_INFO[myRole].title.toUpperCase()}</span>
              <p className="mx-goal">{ROLE_INFO[myRole].goal}</p>
              {isBad(myRole) && (
                <p className="mx-goal">
                  {myRole === 'accomplice' ? `The Killer is ${who(killerSeat)}.` : s.roles.includes('accomplice') ? `Your accomplice is ${who(s.roles.indexOf('accomplice'))}.` : 'You work alone.'}{' '}
                  Your real traits: {TRAIT_CATS.map((c) => s.traits[killerSeat]![c.id]).join(', ')}.
                </p>
              )}
              {hand.length === 0 ? (
                <p className="mx-empty">No evidence yet. Search a place at night.</p>
              ) : (
                <div className="mx-hand">
                  {hand.map((c) => (
                    <EvidenceCard key={c.id} card={c} places={places} isNew={newIds.has(c.id)} mark={labResult(c.id) ? (labResult(c.id)!.genuine ? 'genuine' : 'planted') : undefined} />
                  ))}
                </div>
              )}
            </section>
          )}

          {s.phase === 'night' && myTurn && myRole && (
            <section className="mx-actions">
              <div className="mx-tools" role="tablist">
                <button className={`chip ${tool === 'search' ? 'on' : ''}`} onClick={() => setTool('search')}>
                  🔎 Search
                </button>
                {isBad(myRole) && (
                  <button className={`chip ${tool === 'plant' ? 'on' : ''}`} onClick={() => setTool('plant')}>
                    🧤 Plant evidence
                  </button>
                )}
                {myRole === 'killer' && s.round >= silenceFrom(s.players) && (
                  <button className={`chip ${tool === 'silence' ? 'on' : ''}`} onClick={() => setTool('silence')}>
                    🔪 Silence
                  </button>
                )}
                {myRole === 'detective' && (
                  <button className={`chip ${tool === 'lab' ? 'on' : ''}`} onClick={() => setTool('lab')}>
                    🧪 Lab test
                  </button>
                )}
              </div>

              {tool === 'search' && (
                <ul className="mx-places">
                  {file.places.map((p, i) => (
                    <li key={i}>
                      <button className={`mx-place ${i === s.scene ? 'scene' : ''}`} disabled={pileSize(i) === 0} onClick={() => act({ kind: 'search', place: i })}>
                        <strong>
                          {p.name}
                          {i === s.scene ? ' · crime scene' : ''}
                        </strong>
                        <span>{p.look}</span>
                        <small>{pileSize(i) === 0 ? 'Searched clean' : 'Still worth searching'}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {tool === 'plant' && (
                <form
                  className="mx-plant"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (plantChoice) act({ kind: 'plant', place: plantPlace, cat: plantCat, value: plantChoice });
                  }}
                >
                  <p className="mx-goal">Leave a fake clue that points away from the Killer. It looks exactly like real evidence — unless the Detective tests it.</p>
                  <label>
                    Where
                    <select value={plantPlace} onChange={(e) => setPlantPlace(Number(e.target.value))}>
                      {places.map((p, i) => (
                        <option key={i} value={i}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Clue about
                    <select value={plantCat} onChange={(e) => setPlantCat(e.target.value as TraitCat)}>
                      {TRAIT_CATS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Make it say the Killer has
                    <select value={plantChoice} onChange={(e) => setPlantValue(e.target.value)}>
                      {falseValues(plantCat).map((v) => (
                        <option key={v} value={v}>
                          {v} — matches {profiles.filter((_, i) => s.traits[i]![plantCat] === v).map((p) => p.name).join(', ') || 'nobody'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="primary" type="submit">
                    Plant it
                  </button>
                </form>
              )}

              {tool === 'silence' && (
                <ul className="mx-targets">
                  {profiles.map((p, i) =>
                    s.standing[i] !== 'in' || i === viewer || isBad(s.roles[i] ?? null) ? null : (
                      <li key={i}>
                        <button className="mx-target" style={seatStyle(p)} onClick={() => act({ kind: 'silence', target: i })}>
                          <strong>{persona(i).name}</strong>
                          <span>{p.name}</span>
                        </button>
                      </li>
                    ),
                  )}
                </ul>
              )}

              {tool === 'lab' && (
                <div className="mx-lab">
                  <p className="mx-goal">Choose one card — yours or one shared on the board. The lab tells you if it is genuine or planted.</p>
                  {[...hand.filter((c) => c.kind !== 'lab'), ...boardCards.filter((c) => !hand.some((h) => h.id === c.id))].filter((c) => !labbed.has(c.id)).length === 0 && (
                    <p className="mx-empty">Nothing to test yet.</p>
                  )}
                  {[...hand.filter((c) => c.kind !== 'lab'), ...boardCards.filter((c) => !hand.some((h) => h.id === c.id))]
                    .filter((c) => !labbed.has(c.id))
                    .map((c) => (
                      <button key={c.id} className="mx-pick" onClick={() => act({ kind: 'analyze', cardId: c.id })}>
                        <EvidenceCard card={c} places={places} />
                      </button>
                    ))}
                </div>
              )}

              <button className="ghost small" onClick={() => act({ kind: 'pass' })}>
                Do nothing tonight
              </button>
            </section>
          )}

          {(s.phase !== 'night' || s.board.length > 0) && (
            <section className="mx-board" aria-label="Evidence board">
              <h2>Evidence board</h2>
              {s.board.length === 0 && <p className="mx-empty">Nothing shared yet.</p>}
              <ol>
                {[...s.board].reverse().map((b, n) => (
                  <li key={n} style={seatStyle(profiles[b.seat]!)}>
                    <span className="mx-who">
                      {b.lastWords ? `Found on ${who(b.seat)}` : who(b.seat)} · round {b.round}
                    </span>
                    {b.text && <span className="mx-say">“{b.text}”</span>}
                    {b.card && <EvidenceCard card={b.card} places={places} mark={labResult(b.card.id) ? (labResult(b.card.id)!.genuine ? 'genuine' : 'planted') : undefined} />}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {s.phase === 'talk' && myTurn && (
            <form
              className="mx-talk"
              onSubmit={(e) => {
                e.preventDefault();
                act({ kind: 'talk', ...(shareId ? { cardId: shareId } : {}), ...(statement.trim() ? { text: statement } : {}) });
              }}
            >
              {hand.filter((c) => c.kind !== 'lab').length > 0 && (
                <fieldset>
                  <legend>Share a card (optional)</legend>
                  {hand
                    .filter((c) => c.kind !== 'lab')
                    .map((c) => (
                      <label key={c.id} className={`mx-share ${shareId === c.id ? 'on' : ''}`}>
                        <input type="radio" name="share" checked={shareId === c.id} onChange={() => setShareId(c.id)} />
                        <EvidenceCard card={c} places={places} />
                      </label>
                    ))}
                  {shareId && (
                    <button type="button" className="ghost small" onClick={() => setShareId(null)}>
                      Don’t share a card
                    </button>
                  )}
                </fieldset>
              )}
              <input value={statement} maxLength={MAX_STATEMENT} onChange={(e) => setStatement(e.target.value)} placeholder="Say something (or bluff)…" aria-label="Your statement" autoComplete="off" />
              <button className="primary" type="submit">
                {shareId || statement.trim() ? 'Speak' : 'Stay quiet'}
              </button>
            </form>
          )}

          {s.phase === 'vote' && (
            <section className="mx-vote">
              <p className="mx-goal">
                {votedCount} of {aliveCount} voted. Votes are secret until everyone has voted.
              </p>
              {myTurn && (
                <>
                  <ul className="mx-targets">
                    {profiles.map((p, i) =>
                      s.standing[i] !== 'in' || i === actor ? null : (
                        <li key={i}>
                          <button className="mx-target" style={seatStyle(p)} onClick={() => act({ kind: 'vote', target: i })}>
                            <strong>{persona(i).name}</strong>
                            {!same(i) && <span>{p.name}</span>}
                            <span className="mx-traits">{TRAIT_CATS.map((c) => TRAIT_ICON[s.traits[i]![c.id]]).join(' ')}</span>
                          </button>
                        </li>
                      ),
                    )}
                  </ul>
                  <button className="ghost" onClick={() => act({ kind: 'vote', target: ABSTAIN })}>
                    No accusation this round
                  </button>
                </>
              )}
            </section>
          )}

          {s.phase === 'verdict' && lastVerdict && (
            <section className="mx-verdict">
              {lastVerdict.accused === null ? (
                <h2>No one was jailed. The Killer is still among you.</h2>
              ) : lastVerdict.role === 'killer' ? (
                <h2>
                  🚨 {who(lastVerdict.accused)} is jailed — and they were THE KILLER!
                </h2>
              ) : (
                <h2>
                  {who(lastVerdict.accused)} is jailed… but they were {lastVerdict.role ? ROLE_INFO[lastVerdict.role].title.toLowerCase() : 'innocent'}.
                </h2>
              )}
              {s.winner === 'killer' && <p className="mx-goal">{s.round >= s.maxRounds ? 'The trail has gone cold.' : 'There aren’t enough of you left to stop them.'} The Killer wins.</p>}
              <ul className="mx-votes">
                {s.votes.map((v, i) =>
                  v === NOT_VOTED ? null : (
                    <li key={i}>
                      {name(i)} → {v >= 0 ? name(v) : 'no accusation'}
                    </li>
                  ),
                )}
              </ul>
              {(!online || me === s.turn) && actor !== null ? (
                <button className="primary" onClick={() => game.humanMove(actor, { kind: 'next' })}>
                  {s.winner ? 'Reveal the truth' : `Night ${s.round + 1}`}
                </button>
              ) : (
                <p className="mx-goal">Waiting for {name(s.turn)} to continue…</p>
              )}
            </section>
          )}

          {s.phase === 'night' && !myTurn && <p className="mx-empty">Places still holding evidence: {Array.from({ length: PLACES }, (_, i) => i).filter((i) => pileSize(i) > 0).map((i) => places[i]).join(', ') || 'none'}.</p>}
        </section>
      )}
    </main>
  );
}

/** The case file as big pages for one person to read out to the room: two sentences at a time. */
export function casePages(intro: string, facts: [string, string][]): { head: string; text: string }[] {
  // Titles like "Mr." end in a full stop but never end a sentence.
  const guarded = intro.replace(/\b(Mr|Mrs|Ms|Dr|St|Jr|Sr)\./g, '$1\u2024');
  const sentences = (guarded.match(/[^.!?]+[.!?]+["”’]?\s*/g) ?? [guarded]).map((x) => x.trim().replace(/\u2024/g, '.')).filter(Boolean);
  const story: { head: string; text: string }[] = [];
  for (let i = 0; i < sentences.length; i += 2) story.push({ head: 'The story', text: sentences.slice(i, i + 2).join(' ') });
  return [...story, ...facts.map(([head, text]) => ({ head, text }))];
}

function ReadAloud({ title, pages, onClose }: { title: string; pages: { head: string; text: string }[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [autoRead, setAutoRead] = useState(false);
  const [ambience, setAmbience] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [speaking, setSpeaking] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceUri, setVoiceUri] = useState<string>('');
  const stopRef = useRef<(() => void) | null>(null);
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const page = pages[i]!;

  useEffect(() => {
    if (!canSpeak) return;
    const loadVoices = () => {
      const ranked = rankNarratorVoices(window.speechSynthesis.getVoices()).slice(0, 8);
      setVoices(ranked);
      setVoiceUri((cur) => (cur && ranked.some((v) => v.voiceURI === cur) ? cur : ranked[0]?.voiceURI ?? ''));
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
  }, [canSpeak]);

  const activeVoice = useMemo(
    () => voices.find((v) => v.voiceURI === voiceUri) ?? voices[0] ?? null,
    [voices, voiceUri],
  );

  const stopSpeech = () => {
    stopRef.current?.();
    stopRef.current = null;
    setSpeaking(false);
  };

  const playPage = (
    selectedVoice: SpeechSynthesisVoice | null = activeVoice,
    selectedSpeed = speed,
    withAmbience = ambience,
  ) => {
    if (!canSpeak) return;
    stopSpeech();
    stopRef.current = speakNaturally(page.text, selectedVoice, setSpeaking, {
      speed: selectedSpeed,
      ambience: withAmbience,
    });
  };

  useEffect(() => {
    stopSpeech();
    if (!autoRead || !canSpeak) return;
    stopRef.current = speakNaturally(page.text, activeVoice, setSpeaking, { speed, ambience });
    return () => stopSpeech();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRead, i, page.text, activeVoice, speed, ambience, canSpeak]);

  const close = () => {
    stopSpeech();
    onClose();
  };
  const last = i === pages.length - 1;

  return (
    <div className="mx-readaloud" role="dialog" aria-modal="true" aria-label={`Case file: ${title}`}>
      <div className="mx-ra-top">
        <span className="mx-stamp">CASE FILE</span>
        <span className="mx-ra-count">{i + 1} of {pages.length}</span>
        <button className="ghost" onClick={close}>Close</button>
      </div>
      <h2 className="mx-ra-title">{title}</h2>
      <section key={i} className="mx-ra-page" aria-live="polite">
        <span className="mx-ra-head">{page.head}</span>
        <p>{page.text}</p>
      </section>
      <div className="mx-ra-actions">
        <button className="secondary" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
        {last ? <button className="primary" onClick={close}>Start the night</button> : <button className="primary" onClick={() => setI(i + 1)}>Next</button>}
      </div>
      {canSpeak && (
        <div className="mx-ra-narrator">
          <button
            type="button"
            className={`mx-ra-listen${speaking ? ' is-speaking' : ''}`}
            onClick={() => (speaking ? stopSpeech() : playPage())}
          >
            {speaking ? '⏹ Stop reading' : '▶ Listen aloud'}
          </button>
          {voices.length > 0 && (
            <select
              className="mx-ra-voice-select"
              aria-label="Narrator voice"
              value={voiceUri}
              onChange={(e) => {
                const nextUri = e.target.value;
                setVoiceUri(nextUri);
                const nextVoice = voices.find((v) => v.voiceURI === nextUri) ?? null;
                if (speaking) playPage(nextVoice, speed, ambience);
              }}
            >
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {formatVoiceLabel(v)}
                </option>
              ))}
            </select>
          )}
          <select
            className="mx-ra-speed-select"
            aria-label="Narration pace"
            value={speed}
            onChange={(e) => {
              const nextSpeed = Number(e.target.value);
              setSpeed(nextSpeed);
              if (speaking) playPage(activeVoice, nextSpeed, ambience);
            }}
          >
            <option value={0.88}>Slow</option>
            <option value={1}>Natural</option>
            <option value={1.12}>Brisk</option>
          </select>
          <label className="toggle mx-ra-voice">
            <input type="checkbox" checked={ambience} onChange={(e) => setAmbience(e.target.checked)} />
            Noir ambience
          </label>
          <label className="toggle mx-ra-voice">
            <input type="checkbox" checked={autoRead} onChange={(e) => setAutoRead(e.target.checked)} />
            Auto-read
          </label>
        </div>
      )}
    </div>
  );
}
