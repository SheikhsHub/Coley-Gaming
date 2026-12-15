import { AI_LEVELS, type AiLevel } from '../engine/types';

const LABELS: Record<AiLevel, string> = { simple: 'Apprentice', challenging: 'Tactician', expert: 'Grandmaster' };

export function computerLabel(level: AiLevel, chanceOnly = false): string {
  return chanceOnly ? 'Computer' : `Computer · ${LABELS[level]}`;
}

export function ComputerOptions({ chanceOnly = false }: { chanceOnly?: boolean }) {
  const levels = chanceOnly ? AI_LEVELS.slice(0, 1) : AI_LEVELS;
  return <>{levels.map((level) => <option key={level} value={level}>{computerLabel(level, chanceOnly)}</option>)}</>;
}

export function OpponentPicker({ level, onChange, chanceOnly, mixed = false }: {
  level: AiLevel | null;
  onChange: (level: AiLevel | null) => void;
  chanceOnly?: boolean;
  mixed?: boolean;
}) {
  return (
    <label className="strategy-opponent">
      Opponent
      <select value={mixed ? 'mixed' : level ?? 'human'} onChange={(event) => {
        const { value } = event.target;
        onChange(value === 'human' ? null : value as AiLevel);
      }}>
        {mixed && <option disabled value="mixed">Custom seats</option>}
        <option value="human">Play with people</option>
        <ComputerOptions chanceOnly={chanceOnly} />
      </select>
    </label>
  );
}
