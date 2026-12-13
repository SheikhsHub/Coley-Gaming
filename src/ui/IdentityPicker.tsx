import { useId, type CSSProperties } from 'react';
import { Icon } from './Icon';
import { colourHex, PLAYER_COLOURS, PLAYER_ICONS, type PlayerProfile } from './players';

export type Identity = Pick<PlayerProfile, 'icon' | 'colour'>;

export function IdentityPicker({
  profile,
  onChange,
  takenColours = [],
}: {
  profile: Identity;
  onChange: (patch: Partial<Identity>) => void;
  takenColours?: readonly Identity['colour'][];
}) {
  const id = useId();
  const tokenLabel = PLAYER_ICONS.find((token) => token.id === profile.icon)?.label ?? 'Original icon';
  const colourLabel = PLAYER_COLOURS.find((colour) => colour.id === profile.colour)?.label ?? profile.colour;

  return (
    <div className="pickers player-identity">
      <div className="identity-preview" style={{ '--seat': colourHex(profile.colour) } as CSSProperties} aria-live="polite">
        <span className="seat-badge identity-preview-lg" aria-hidden>
          <Icon id={profile.icon} size={34} />
        </span>
        <span className="seat-badge small identity-preview-sm" aria-hidden title="24 px badge preview">
          <Icon id={profile.icon} size={24} />
        </span>
        <span className="identity-preview-copy">
          <strong>{tokenLabel}</strong>
          <span>{colourLabel} pieces</span>
        </span>
      </div>
      <fieldset className="identity-options">
        <legend>Player token</legend>
        <div className="icon-pick">
          {PLAYER_ICONS.map((token) => {
            const active = profile.icon === token.id;
            return (
              <label key={token.id} className={`pick ${active ? 'on' : ''}`} title={token.label}>
                <input
                  type="radio"
                  name={`${id}-token`}
                  aria-label={token.label}
                  checked={active}
                  onChange={() => onChange({ icon: token.id })}
                />
                <Icon id={token.id} size={34} />
                {active && <span className="identity-check" aria-hidden>✓</span>}
              </label>
            );
          })}
        </div>
        <p className="identity-current">{tokenLabel}</p>
      </fieldset>
      <fieldset className="identity-options">
        <legend>Game piece colour</legend>
        <div className="colour-pick">
          {PLAYER_COLOURS.map((colour) => {
            const active = profile.colour === colour.id;
            const taken = takenColours.includes(colour.id) && !active;
            const label = taken ? `${colour.label} (in use)` : colour.label;
            return (
              <label
                key={colour.id}
                className={`identity-swatch ${active ? 'on' : ''} ${taken ? 'taken' : ''}`}
                title={label}
              >
                <input
                  type="radio"
                  name={`${id}-colour`}
                  aria-label={label}
                  checked={active}
                  disabled={taken}
                  onChange={() => onChange({ colour: colour.id })}
                />
                <span className="swatch" style={{ background: colour.hex }} />
                {active && <span className="identity-check" aria-hidden>✓</span>}
              </label>
            );
          })}
        </div>
        <p className="identity-current">{colourLabel}</p>
      </fieldset>
    </div>
  );
}
