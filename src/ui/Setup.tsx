import { Fragment, useState, type CSSProperties } from 'react';
import { gameById, modeHost, turnSeconds, variantsFor, type GameInfo } from '../games/catalog';
import type { AiLevel } from '../engine/types';
import { ComputerOptions, OpponentPicker } from './ComputerOptions';
import type { SeatController } from '../engine/session';
import { Icon } from './Icon';
import { DROPDOWN_THRESHOLD, OptionDropdown } from './OptionDropdown';
import { IdentityPicker } from './IdentityPicker';
import { parseCustomWords } from '../games/sketch/words';
import {
  colourHex,
  rosterProfile,
  saveRoster,
  hasColourClash,
  type PlayerProfile,
} from './players';

export interface SetupResult {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  variant?: string;
  /** Typed words for a custom word list (Sketch It). */
  words?: string[];
  /** House-rule choices, by setting id. */
  settings?: Record<string, string>;
}


type ControllerChoice = 'human' | AiLevel;

function toController(c: ControllerChoice): SeatController {
  return c === 'human' ? { kind: 'human' } : { kind: 'computer', level: c };
}

export function Setup({
  game,
  onBack,
  onStart,
  onTutorial,
  onCreateRoom,
  onMode,
  onDaily,
  onEasy,
  onRules,
}: {
  /** A solo daily puzzle for this game (Hidden Link). */
  onDaily?: () => void;
  /** Red Herring only: the gentler Hidden Link mode. */
  onEasy?: () => void;
  /** Opens the rules sheet directly from the pre-game lobby. */
  onRules?: () => void;
  game: GameInfo;
  /** Switch to another mode of the same lobby game (Think Twice: trick questions, riddles, tug of war). */
  onMode?: (game: GameInfo) => void;
  onBack: () => void;
  onStart: (r: SetupResult) => void;
  onTutorial?: () => void;
  /** Present when online rooms are available for this game; resolves to an error message or null. */
  onCreateRoom?: (r: SetupResult) => Promise<string | null>;
}) {
  const [count, setCount] = useState(game.minPlayers);
  const [profiles, setProfiles] = useState<PlayerProfile[]>(() =>
    Array.from({ length: game.maxPlayers }, (_, i) => rosterProfile(i)),
  );
  const [controllers, setControllers] = useState<ControllerChoice[]>(() =>
    Array.from({ length: game.maxPlayers }, (_, i) => (i === 0 ? 'human' : 'simple')),
  );
  // Off by default so a beginner is never rushed; switch it on for a clock.
  const [timerOn, setTimerOn] = useState(false);
  const [variant, setVariant] = useState(game.variants?.[0]?.id);
  const [wordText, setWordText] = useState('');
  const [settings, setSettings] = useState<Record<string, string>>(() =>
    Object.fromEntries((game.settings ?? []).map((st) => [st.id, st.options[0]!.id])),
  );
  const [creating, setCreating] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const host = modeHost(game);
  const shownVariants = variantsFor(game, count);
  const chosen = shownVariants.some((v) => v.id === variant) ? variant : shownVariants[0]?.id;
  const variantTitle = game.variantLabel ?? 'Rules';
  const useVariantDropdown = shownVariants.length > DROPDOWN_THRESHOLD;
  const needWords = !!game.wordsInputVariant && chosen === game.wordsInputVariant;
  const typed = parseCustomWords(wordText);
  const minWords = count * 2 + 1;

  const active = profiles.slice(0, count);
  const clash = hasColourClash(active);
  const counts = Array.from({ length: game.maxPlayers - game.minPlayers + 1 }, (_, i) => game.minPlayers + i);

  const result = (): SetupResult => {
    saveRoster(active, controllers.slice(0, count).map((c) => game.humansOnly || c === 'human'));
    return resultNow();
  };
  const resultNow = (): SetupResult => ({
    profiles: active,
    seats: game.humansOnly ? active.map(() => ({ kind: 'human' as const })) : controllers.slice(0, count).map(toController),
    timerOn: !game.selfPaced && timerOn,
    variant: chosen,
    words: needWords ? typed : undefined,
    settings: game.settings ? settings : undefined,
  });
  const currentSeats = controllers.slice(0, count);
  const people = currentSeats.filter((c) => c === 'human').length;
  const firstOpponent = currentSeats[1];
  const roomPreset = currentSeats[0] === 'human' && currentSeats.slice(1).every((seat) => seat === firstOpponent);
  // Secret-hand games: one person can practise here; two or more need a room.
  const needsRoom = !!game.privateHands && people > 1;

  const update = (i: number, patch: Partial<PlayerProfile>) =>
    setProfiles((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  return (
    <main className={`setup ${game.theme}`}>
      <div className="setup-bar">
        <button className="ghost" aria-label="Back to games" onClick={onBack}>
          ← Games
        </button>
        <h1>{host.name}</h1>
      </div>

      {onRules && (
        <button type="button" className="howto setup-rules-cta" onClick={onRules}>
          <span aria-hidden>📖</span> Rules <span className="howto-sub">How to play {host.name}</span>
        </button>
      )}

      {onEasy && (
        <button className="howto" onClick={onEasy}>
          <span aria-hidden>🧩</span> Easy mode: Hidden Link <span className="howto-sub">The gentler way into Double Take</span>
        </button>
      )}

      {onDaily && (
        <button className="howto" onClick={onDaily}>
          <span aria-hidden>📅</span> Today’s puzzle <span className="howto-sub">Play solo · same puzzle for everyone</span>
        </button>
      )}

      {host.modes && onMode && (
        <fieldset className="row variants setup-modes">
          <legend>Mode</legend>
          {host.modes.map((m) => (
            <button key={m.id} className={`chip wide ${m.id === game.id ? 'on' : ''}`} aria-pressed={m.id === game.id}
              onClick={() => { const next = gameById(m.id); if (next && next.id !== game.id) onMode(next); }}>
              {m.label}
            </button>
          ))}
          {game.id !== host.id && <p className="variant-hint">{game.tagline}</p>}
        </fieldset>
      )}

      {onTutorial && (
        <button className="howto" onClick={onTutorial}>
          <span aria-hidden>🎓</span> Guided practice <span className="howto-sub">Short interactive walkthrough</span>
        </button>
      )}

      {game.variants && (
        <fieldset className={`row variants${useVariantDropdown ? ' is-dropdown' : ''}`}>
          <legend>{variantTitle}</legend>
          {useVariantDropdown ? (
            <OptionDropdown label={variantTitle} options={shownVariants} selected={chosen} onSelect={setVariant} />
          ) : (
            shownVariants.map((v) => (
              <button key={v.id} className={`chip wide ${v.id === chosen ? 'on' : ''}`} aria-pressed={v.id === chosen} onClick={() => setVariant(v.id)}>
                {v.label}
              </button>
            ))
          )}
          {shownVariants.find((v) => v.id === chosen)?.hint && (
            <p className="variant-hint">{shownVariants.find((v) => v.id === chosen)?.hint}</p>
          )}
          {needWords && (
            <label className="words-input">
              Words (one per line or comma-separated) ({typed.length} of at least {minWords})
              <textarea rows={5} value={wordText} onChange={(e) => setWordText(e.target.value)} placeholder={'Aunt Pat\nthe family van\nGrandpa’s recliner'} />
            </label>
          )}
        </fieldset>
      )}

      {game.settings?.map((st) => {
        const useDropdown = st.options.length > DROPDOWN_THRESHOLD;
        return (
          <fieldset key={st.id} className={`row variants${useDropdown ? ' is-dropdown' : ''}`}>
            <legend>{st.label}</legend>
            {useDropdown ? (
              <OptionDropdown
                label={st.label}
                options={st.options}
                selected={settings[st.id]}
                onSelect={(nextId) => setSettings((cur) => ({ ...cur, [st.id]: nextId }))}
              />
            ) : (
              st.options.map((o, i) => (
                <Fragment key={o.id}>
                {o.group && o.group !== st.options[i - 1]?.group && <span className="opt-group">{o.group}</span>}
                <button
                  key={o.id}
                  className={`chip wide ${settings[st.id] === o.id ? 'on' : ''}`}
                  aria-pressed={settings[st.id] === o.id}
                  onClick={() => setSettings((cur) => ({ ...cur, [st.id]: o.id }))}
                >
                  {o.label}
                </button>
                </Fragment>
              ))
            )}
            {st.hint && <p className="variant-hint">{st.hint}</p>}
          </fieldset>
        );
      })}

      {counts.length > 1 && (
        <fieldset className="row player-count">
          <legend>Players</legend>
          {counts.map((n) => (
            <button key={n} className={`chip ${n === count ? 'on' : ''}`} aria-pressed={n === count} onClick={() => setCount(n)}>
              {n}
            </button>
          ))}
        </fieldset>
      )}

      {game.privateHands && (
        <OpponentPicker
          level={firstOpponent === 'human' ? null : firstOpponent ?? null}
          mixed={!roomPreset}
          onChange={(level) => setControllers((current) => current.map((_, i) => i === 0 || !level ? 'human' : level))}
        />
      )}

      <ol className="seats">
        {active.map((p, i) => (
          <li key={i} className="seat" style={{ '--seat': colourHex(p.colour) } as CSSProperties}>
            <div className="seat-head">
              <span className="seat-badge">
                <Icon id={p.icon} title={p.name} size={40} />
              </span>
              <input aria-label={`Seat ${i + 1} name`} value={p.name} maxLength={16} onChange={(e) => update(i, { name: e.target.value })} />
              {!game.humansOnly && <select
                aria-label={`Seat ${i + 1} player`}
                value={controllers[i]}
                disabled={game.sharedDifficulty && i === 0}
                onChange={(e) =>
                  setControllers((cs) => cs.map((c, j) => (j === i ? (e.target.value as ControllerChoice) : c)))
                }
              >
                <option value="human">Person</option>
                <ComputerOptions chanceOnly={game.chanceOnly || game.sharedDifficulty} />
              </select>}
            </div>
            {game.seatLabels?.[i] && <p className="seat-label">{game.seatLabels[i]}</p>}
            <details className="seat-style">
              <summary>Change token &amp; colour</summary>
              <IdentityPicker profile={p} onChange={(patch) => update(i, patch)} />
            </details>
          </li>
        ))}
      </ol>

      {(game.alwaysTimed || game.selfPaced) ? (
        <p className="variant-hint">{game.timerLabel}</p>
      ) : (
        <label className="toggle">
          <input type="checkbox" checked={timerOn} onChange={(e) => setTimerOn(e.target.checked)} />
          {game.timerLabel ?? `${turnSeconds(game)}-second turn timer`}
        </label>
      )}

      {clash && <p className="warn">Two players share a colour. Pick a different colour for each player.</p>}

      <div className="actions">
        <button
          className="primary"
          disabled={!game.ready || clash || needsRoom || (needWords && typed.length < minWords)}
          onClick={() => onStart(result())}
        >
          {game.privateHands ? 'Solo practice on this device' : 'Play on this screen'}
        </button>
        <button
          className="secondary"
          disabled={!onCreateRoom || !game.ready || clash || people === 0 || creating}
          title={onCreateRoom ? 'Family join from their own phones with a code' : 'Online rooms are not available for this game yet'}
          onClick={async () => {
            if (!onCreateRoom) return;
            setCreating(true);
            setRoomError(null);
            const err = await onCreateRoom(result());
            setCreating(false);
            setRoomError(err);
          }}
        >
          {creating ? 'Creating room…' : 'Create room'}
        </button>
      </div>
      {needsRoom && (
        <p className="note">
          {game.name} hands are secret, so two or more people each play on their own phone. Tap Create room; a TV or tablet can join as the table screen to show the trick and score.
        </p>
      )}
      {roomError && <p className="warn">{roomError}</p>}
      {!game.ready && <p className="note">{game.name} is still being built. Setup is shown so you can try the controls.</p>}
    </main>
  );
}
