import { useState, type CSSProperties } from 'react';
import { turnSeconds, variantsFor, type GameInfo } from '../games/catalog';
import type { SeatController } from '../engine/session';
import { Icon } from './Icon';
import { parseCustomWords } from '../games/sketch/words';
import {
  PLAYER_COLOURS,
  PLAYER_ICONS,
  colourHex,
  defaultProfile,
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


type ControllerChoice = 'human' | 'simple' | 'challenging';

function toController(c: ControllerChoice): SeatController {
  return c === 'human' ? { kind: 'human' } : { kind: 'computer', level: c };
}

export function Setup({
  game,
  onBack,
  onStart,
  onTutorial,
  onCreateRoom,
}: {
  game: GameInfo;
  onBack: () => void;
  onStart: (r: SetupResult) => void;
  onTutorial?: () => void;
  /** Present when online rooms are available for this game; resolves to an error message or null. */
  onCreateRoom?: (r: SetupResult) => Promise<string | null>;
}) {
  const [count, setCount] = useState(game.minPlayers);
  const [profiles, setProfiles] = useState<PlayerProfile[]>(() =>
    Array.from({ length: game.maxPlayers }, (_, i) => defaultProfile(i)),
  );
  const [controllers, setControllers] = useState<ControllerChoice[]>(() =>
    Array.from({ length: game.maxPlayers }, (_, i) => (i === 0 ? 'human' : 'simple')),
  );
  const [timerOn, setTimerOn] = useState(true);
  const [variant, setVariant] = useState(game.variants?.[0]?.id);
  const [wordText, setWordText] = useState('');
  const [settings, setSettings] = useState<Record<string, string>>(() =>
    Object.fromEntries((game.settings ?? []).map((st) => [st.id, st.options[0]!.id])),
  );
  const [creating, setCreating] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const shownVariants = variantsFor(game, count);
  const chosen = shownVariants.some((v) => v.id === variant) ? variant : shownVariants[0]?.id;
  const needWords = !!game.wordsInputVariant && chosen === game.wordsInputVariant;
  const typed = parseCustomWords(wordText);
  const minWords = count * 2 + 1;

  const active = profiles.slice(0, count);
  const clash = hasColourClash(active);
  const counts = Array.from({ length: game.maxPlayers - game.minPlayers + 1 }, (_, i) => game.minPlayers + i);

  const result = (): SetupResult => ({
    profiles: active,
    seats: game.humansOnly ? active.map(() => ({ kind: 'human' as const })) : controllers.slice(0, count).map(toController),
    timerOn,
    variant: chosen,
    words: needWords ? typed : undefined,
    settings: game.settings ? settings : undefined,
  });
  const people = controllers.slice(0, count).filter((c) => c === 'human').length;
  // Secret-hand games: one person can practise here; two or more need a room.
  const needsRoom = !!game.privateHands && people > 1;

  const update = (i: number, patch: Partial<PlayerProfile>) =>
    setProfiles((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  return (
    <main className={`setup ${game.theme}`}>
      <div className="setup-bar">
        <button className="ghost" onClick={onBack}>
          ← Games
        </button>
        <h1>{game.name}</h1>
      </div>

      {onTutorial && (
        <button className="howto" onClick={onTutorial}>
          <span aria-hidden>🎓</span> How to play <span className="howto-sub">Short guided practice</span>
        </button>
      )}

      {game.variants && (
        <fieldset className="row variants">
          <legend>Rules</legend>
          {shownVariants.map((v) => (
            <button key={v.id} className={`chip wide ${v.id === chosen ? 'on' : ''}`} aria-pressed={v.id === chosen} onClick={() => setVariant(v.id)}>
              {v.label}
            </button>
          ))}
          <p className="variant-hint">{shownVariants.find((v) => v.id === chosen)?.hint}</p>
          {needWords && (
            <label className="words-input">
              Your words — one per line or separated by commas ({typed.length} of at least {minWords})
              <textarea rows={5} value={wordText} onChange={(e) => setWordText(e.target.value)} placeholder={'Aunt Pat\nthe family van\nGrandpa’s recliner'} />
            </label>
          )}
        </fieldset>
      )}

      {game.settings?.map((st) => (
        <fieldset key={st.id} className="row variants">
          <legend>{st.label}</legend>
          {st.options.map((o) => (
            <button
              key={o.id}
              className={`chip wide ${settings[st.id] === o.id ? 'on' : ''}`}
              aria-pressed={settings[st.id] === o.id}
              onClick={() => setSettings((cur) => ({ ...cur, [st.id]: o.id }))}
            >
              {o.label}
            </button>
          ))}
          {st.hint && <p className="variant-hint">{st.hint}</p>}
        </fieldset>
      ))}

      {counts.length > 1 && (
        <fieldset className="row">
          <legend>Players</legend>
          {counts.map((n) => (
            <button key={n} className={`chip ${n === count ? 'on' : ''}`} aria-pressed={n === count} onClick={() => setCount(n)}>
              {n}
            </button>
          ))}
        </fieldset>
      )}

      <ol className="seats">
        {active.map((p, i) => (
          <li key={i} className="seat" style={{ '--seat': colourHex(p.colour) } as CSSProperties}>
            <div className="seat-head">
              <span className="seat-badge">
                <Icon id={p.icon} title={p.name} />
              </span>
              <input aria-label={`Seat ${i + 1} name`} value={p.name} maxLength={16} onChange={(e) => update(i, { name: e.target.value })} />
              {!game.humansOnly && <select
                aria-label={`Seat ${i + 1} player`}
                value={controllers[i]}
                onChange={(e) =>
                  setControllers((cs) => cs.map((c, j) => (j === i ? (e.target.value as ControllerChoice) : c)))
                }
              >
                <option value="human">Person</option>
                <option value="simple">Computer · Simple</option>
                <option value="challenging">Computer · Challenging</option>
              </select>}
            </div>
            {game.seatLabels?.[i] && <p className="seat-label">{game.seatLabels[i]}</p>}
            <details className="seat-style">
              <summary>Change icon &amp; colour</summary>
            <div className="pickers">
              <div className="icon-pick" role="radiogroup" aria-label="Icon">
                {PLAYER_ICONS.map((ic) => (
                  <button
                    key={ic.id}
                    role="radio"
                    aria-checked={p.icon === ic.id}
                    className={`pick ${p.icon === ic.id ? 'on' : ''}`}
                    onClick={() => update(i, { icon: ic.id })}
                  >
                    <Icon id={ic.id} size={22} title={ic.label} />
                  </button>
                ))}
              </div>
              <div className="colour-pick" role="radiogroup" aria-label="Colour">
                {PLAYER_COLOURS.map((c) => (
                  <button
                    key={c.id}
                    role="radio"
                    aria-checked={p.colour === c.id}
                    aria-label={c.label}
                    className={`swatch ${p.colour === c.id ? 'on' : ''}`}
                    style={{ background: c.hex }}
                    onClick={() => update(i, { colour: c.id })}
                  />
                ))}
              </div>
            </div>
            </details>
          </li>
        ))}
      </ol>

      {game.alwaysTimed ? (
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
      {onCreateRoom && <p className="note">Create room: each “Person” seat is filled by someone joining on their own phone. You take the first one.</p>}
      {roomError && <p className="warn">{roomError}</p>}
      {!game.ready && <p className="note">{game.name} is still being built. Setup is shown so you can try the controls.</p>}
    </main>
  );
}
