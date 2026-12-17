import type { GameInfo } from '../games/catalog';
import { OptionDropdown } from './OptionDropdown';

export function SketchCategoryList({ options, selected, onSelect }: {
  options: NonNullable<GameInfo['variants']>;
  selected?: string;
  onSelect: (id: string) => void;
}) {
  return <OptionDropdown label="Categories" options={options} selected={selected} onSelect={onSelect} />;
}
