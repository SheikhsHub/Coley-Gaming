import { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface DropdownOption {
  id: string;
  label: string;
  hint?: string;
  group?: string;
}

/** Lists with more than 4 options fold into a single alphabetical dropdown. */
export const DROPDOWN_THRESHOLD = 4;

export function sortOptionsAlphabetically<T extends { label: string }>(options: readonly T[]): T[] {
  return [...options].sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }),
  );
}

export function OptionDropdown({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: readonly DropdownOption[];
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const sorted = useMemo(() => sortOptionsAlphabetically(options), [options]);
  const current = options.find((o) => o.id === selected) ?? sorted[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const active = menuRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest' });
    }
  }, [open]);

  return (
    <div className={`opt-dropdown ${open ? 'open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="opt-dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((was) => !was)}
      >
        <span className="opt-dropdown-current">
          <span className="opt-dropdown-value">{current?.label ?? 'Choose'}</span>
          {current?.group && <span className="opt-dropdown-tag">{current.group}</span>}
        </span>
        <span className="opt-dropdown-meta" aria-hidden="true">
          <span className="opt-dropdown-count">{sorted.length}</span>
          <svg className="opt-dropdown-chevron" viewBox="0 0 20 20" width="18" height="18">
            <path
              d="M5.5 7.5 10 12l4.5-4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {open && (
        <div id={menuId} className="opt-dropdown-menu" role="listbox" aria-label={label} ref={menuRef}>
          {sorted.map((opt) => {
            const isSelected = opt.id === current?.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`opt-dropdown-item ${isSelected ? 'on' : ''}`}
                onClick={() => {
                  onSelect(opt.id);
                  setOpen(false);
                }}
              >
                <span className="opt-dropdown-item-label">{opt.label}</span>
                <span className="opt-dropdown-item-right">
                  {opt.group && <span className="opt-dropdown-tag">{opt.group}</span>}
                  {isSelected && <span className="opt-dropdown-check" aria-hidden="true">✓</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
