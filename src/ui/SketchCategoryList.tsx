import { useEffect, useRef } from 'react';
import type { GameInfo } from '../games/catalog';

export function SketchCategoryList({ options, selected, onSelect }: {
  options: NonNullable<GameInfo['variants']>;
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = list.current;
    const active = container?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!container || !active) return;
    const bounds = container.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.bottom > bounds.bottom) container.scrollTop += row.bottom - bounds.bottom + 1;
  }, [selected]);

  return (
    <div className="sketch-category-list" ref={list}>
      {options.map(({ id, label }) => (
        <button key={id} type="button" aria-pressed={id === selected} onClick={() => onSelect(id)}>
          {label}
          {id === selected && <span aria-hidden="true">✓</span>}
        </button>
      ))}
    </div>
  );
}
