import type { Item } from './rules';

export function Dish({ item }: { item: Item }) {
  return <span aria-hidden="true" className={`table-dish table-dish-${item}`}><i /></span>;
}

export function TableArt() {
  return (
    <span className="table-art" aria-hidden="true">
      <span className="table-art-board">
        {(['P', 'C', 'N', 'B', 'P', 'C', 'N', 'B', 'P'] as const).map((item, i) => <Dish key={i} item={item} />)}
      </span>
    </span>
  );
}
