type Cell = [number, number];

export function gridHops(board: HTMLElement, button: HTMLElement, path: Cell[], duration: number, delay = 0) {
  const style = getComputedStyle(board);
  const span = (length: number, gap: string, start: string, end: string) =>
    (length - parseFloat(start) - parseFloat(end) + parseFloat(gap)) / 15;
  const column = span(board.clientWidth, style.columnGap, style.paddingLeft, style.paddingRight);
  const row = span(board.clientHeight, style.rowGap, style.paddingTop, style.paddingBottom);
  const [lastRow, lastColumn] = path[path.length - 1]!;
  const resting = getComputedStyle(button).transform;
  const transform = (x: number, y: number, scale = 1) =>
    `translate3d(${x}px, ${y}px, 0) ${resting === 'none' ? '' : resting} scale(${scale})`;
  const frames: Keyframe[] = [];
  for (const [i, [r, c]] of path.entries()) {
    const x = (c - lastColumn) * column;
    const y = (r - lastRow) * row;
    frames.push({ offset: i / (path.length - 1), transform: transform(x, y) });
    const next = path[i + 1];
    if (!next) continue;
    const hopHeight = Math.min(row, column) * (delay ? 0.57 : 0.32);
    frames.push({
      offset: (i + 0.5) / (path.length - 1),
      transform: transform(x + (next[1] - c) * column * 0.5, y + (next[0] - r) * row * 0.5 - hopHeight, 1.13),
    });
  }
  return button.animate(frames, { duration, delay, fill: 'both', easing: 'linear' });
}
