/** A die drawn with real pips. `rollKey` changes on every roll so unheld dice tumble. */
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

export function PipFace({ value }: { value: number }) {
  const on = PIPS[value] ?? [];
  return (
    <span className="pip-face" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => <i key={i} className={on.includes(i) ? 'on' : undefined} />)}
    </span>
  );
}
