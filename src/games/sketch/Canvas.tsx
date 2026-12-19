import { useEffect, useRef, type PointerEvent } from 'react';
import type { Point, Stroke } from './rules';

export const INKS = [
  { id: '#111827', label: 'Black' },
  // Rainbow, in order.
  { id: '#dc2626', label: 'Red' },
  { id: '#f97316', label: 'Orange' },
  { id: '#facc15', label: 'Yellow' },
  { id: '#16a34a', label: 'Green' },
  { id: '#2563eb', label: 'Blue' },
  { id: '#4f46e5', label: 'Indigo' },
  { id: '#9333ea', label: 'Violet' },
  { id: '#e8478b', label: 'Pink' },
  { id: '#7c2d12', label: 'Brown' },
  { id: '#ffffff', label: 'Eraser' },
] as const;
export const BRUSHES = [
  { width: 0.008, label: 'Thin' },
  { width: 0.018, label: 'Medium' },
  { width: 0.04, label: 'Thick' },
] as const;

export const SHAPES = [
  { id: 'free', label: 'Pen' },
  { id: 'circle', label: 'Circle' },
  { id: 'square', label: 'Square' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'oval', label: 'Oval' },
  { id: 'rectangle', label: 'Rectangle' },
] as const;
export type ShapeId = (typeof SHAPES)[number]['id'];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Outline of a shape dragged from corner a to corner b, as canvas fractions. Circle and square stay equal-sided in pixels. */
export function shapeOutline(a: Point, b: Point, shape: ShapeId, aspect = 4 / 3): Point[] {
  let x2 = b.x;
  let y2 = b.y;
  if (shape === 'circle' || shape === 'square') {
    // Equal width and height in real pixels (canvas is wider than tall).
    const dx = (b.x - a.x) * aspect;
    const dy = b.y - a.y;
    // No movement on an axis (a drag along an edge): go the way with more room, never into the wall.
    const sx = dx !== 0 ? Math.sign(dx) : a.x <= 0.5 ? 1 : -1;
    const sy = dy !== 0 ? Math.sign(dy) : a.y <= 0.5 ? 1 : -1;
    // One shared side, capped by the room left from the anchor in the drag direction on BOTH axes (in pixels),
    // so clamping can never squash one side of the shape.
    const roomX = (sx > 0 ? 1 - a.x : a.x) * aspect;
    const roomY = sy > 0 ? 1 - a.y : a.y;
    const side = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), roomX, roomY);
    x2 = a.x + (sx * side) / aspect;
    y2 = a.y + sy * side;
  }
  const x1 = a.x;
  const y1 = a.y;
  const P = (x: number, y: number): Point => ({ x: clamp01(x), y: clamp01(y) });
  if (shape === 'square' || shape === 'rectangle') return [P(x1, y1), P(x2, y1), P(x2, y2), P(x1, y2), P(x1, y1)];
  if (shape === 'triangle') return [P((x1 + x2) / 2, y1), P(x2, y2), P(x1, y2), P((x1 + x2) / 2, y1)];
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = Math.abs(x2 - x1) / 2;
  const ry = Math.abs(y2 - y1) / 2;
  const n = 40;
  return Array.from({ length: n + 1 }, (_, i) => P(cx + rx * Math.cos((i / n) * Math.PI * 2), cy + ry * Math.sin((i / n) * Math.PI * 2)));
}

/** Dot-grid paper: one dot every 1/24 of the width, so it lines up the same on every screen. */
export const DOT_GRID = 24;

function dots(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const gap = w / DOT_GRID;
  const r = Math.max(1, w / 520);
  ctx.fillStyle = '#c9c4ba';
  for (let y = gap / 2; y < h; y += gap)
    for (let x = gap / 2; x < w; x += gap) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
}

/** Every client draws in the same 4:3 coordinate space, whatever box CSS gives the canvas. */
export const CANVAS_ASPECT = 4 / 3;

/** The largest 4:3 rectangle that fits the canvas content box, centred (what `object-fit: contain` shows). */
export function containedRect(boxWidth: number, boxHeight: number): { x: number; y: number; width: number; height: number } {
  const width = Math.min(boxWidth, boxHeight * CANVAS_ASPECT);
  const height = width / CANVAS_ASPECT;
  return { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height };
}

/**
 * Backing-store size: the 4:3 rectangle that fits the content box, at one pixel
 * ratio for both sides, so a height-capped guesser canvas is letterboxed
 * instead of stretched and squares stay square.
 */
export function canvasPixels(boxWidth: number, boxHeight: number, dpr = 1): { width: number; height: number } {
  const r = containedRect(boxWidth, boxHeight);
  return { width: Math.max(1, Math.round(r.width * dpr)), height: Math.max(1, Math.round(r.height * dpr)) };
}

/** A pointer position as fractions of the drawing (the contained 4:3 rectangle). The border does not count. */
export function canvasPoint(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }, border = { left: 0, top: 0 }): Point {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const r = containedRect(box.width, box.height);
  return { x: clamp((clientX - box.left - border.left - r.x) / r.width), y: clamp((clientY - box.top - border.top - r.y) / r.height) };
}

/** The canvas content box (inside the border) in viewport pixels, with fractions kept. */
function contentBox(c: HTMLCanvasElement): { left: number; top: number; width: number; height: number } {
  const r = c.getBoundingClientRect();
  const cs = getComputedStyle(c);
  const bl = parseFloat(cs.borderLeftWidth) || 0;
  const bt = parseFloat(cs.borderTopWidth) || 0;
  const br = parseFloat(cs.borderRightWidth) || 0;
  const bb = parseFloat(cs.borderBottomWidth) || 0;
  return { left: r.left + bl, top: r.top + bt, width: r.width - bl - br, height: r.height - bt - bb };
}

let ink: HTMLCanvasElement | null = null;

function paint(ctx: CanvasRenderingContext2D, w: number, h: number, strokes: Stroke[]) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  dots(ctx, w, h);
  // Ink goes on its own layer, so the eraser lifts ink and the dots show through.
  if (typeof document === 'undefined') return;
  ink ??= document.createElement('canvas');
  if (ink.width !== w || ink.height !== h) { ink.width = w; ink.height = h; }
  const layer = ink.getContext('2d');
  if (!layer) return;
  layer.clearRect(0, 0, w, h);
  layer.lineCap = 'round';
  layer.lineJoin = 'round';
  for (const s of strokes) {
    if (!s.points.length) continue;
    layer.globalCompositeOperation = s.colour === '#ffffff' ? 'destination-out' : 'source-over';
    layer.strokeStyle = s.colour;
    layer.fillStyle = s.colour;
    layer.lineWidth = s.width * w;
    const [first, ...rest] = s.points;
    if (!rest.length) {
      layer.beginPath();
      layer.arc(first!.x * w, first!.y * h, (s.width * w) / 2, 0, Math.PI * 2);
      layer.fill();
      continue;
    }
    layer.beginPath();
    layer.moveTo(first!.x * w, first!.y * h);
    for (const p of rest) layer.lineTo(p.x * w, p.y * h);
    layer.stroke();
  }
  layer.globalCompositeOperation = 'source-over';
  ctx.drawImage(ink, 0, 0);
}

/**
 * A 4:3 drawing surface. Points are stored as fractions of the canvas size,
 * so a drawing looks the same on a phone and on the big screen.
 */
export function SketchCanvas({
  strokes,
  onStroke,
  ink = '#111827',
  brush = 0.018,
  shape = 'free',
  disabled = false,
}: {
  strokes: Stroke[];
  onStroke?: (s: Stroke) => void;
  ink?: string;
  brush?: number;
  shape?: ShapeId;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef<Stroke | null>(null);
  const origin = useRef<Point | null>(null);
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  const redraw = () => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const all = live.current ? [...strokesRef.current, live.current] : strokesRef.current;
    paint(ctx, c.width, c.height, all);
  };

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      const box = contentBox(c);
      if (box.width < 1 || box.height < 1) return;
      const px = canvasPixels(box.width, box.height, dpr);
      c.width = px.width;
      c.height = px.height;
      redraw();
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(c);
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', fit);
      window.visualViewport?.removeEventListener('resize', fit);
    };
  }, []);
  useEffect(redraw, [strokes]);

  const at = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const c = e.currentTarget;
    // The real (fractional) box, never the rounded clientWidth/Height, so the bottom and right edges map exactly onto the drawing.
    const box = contentBox(c);
    return canvasPoint(e.clientX, e.clientY, { left: box.left, top: box.top, width: box.width, height: box.height }, { left: 0, top: 0 });
  };

  // iOS can still scroll the page under a finger even with touch-action: none. Stop it on the board.
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const stop = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    c.addEventListener('touchstart', stop, { passive: false });
    c.addEventListener('touchmove', stop, { passive: false });
    return () => {
      c.removeEventListener('touchstart', stop);
      c.removeEventListener('touchmove', stop);
    };
  }, []);

  const finish = () => {
    const s = live.current;
    live.current = null;
    origin.current = null;
    if (s && onStroke) onStroke(s);
  };

  return (
    <canvas
      ref={ref}
      className={`sk-canvas ${disabled ? 'off' : ''}`}
      aria-label={disabled ? 'Drawing' : 'Drawing area. Draw with your finger or mouse.'}
      onPointerDown={(e) => {
        if (disabled || !onStroke) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (live.current) finish();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* the pointer is already gone */
        }
        const start = at(e);
        origin.current = shape === 'free' ? null : start;
        live.current = { colour: ink, width: brush, points: [start] };
        redraw();
      }}
      onPointerMove={(e) => {
        if (!live.current) return;
        const here = at(e);
        if (origin.current) {
          live.current.points = shapeOutline(origin.current, here, shape, CANVAS_ASPECT);
        } else live.current.points.push(here);
        redraw();
      }}
      onPointerUp={finish}
      // The system can cancel a touch near a screen edge. Keep what was drawn instead of losing the stroke.
      onPointerCancel={finish}
    />
  );
}

/** Colour, brush, undo and clear controls. */
export function Tools({
  ink,
  brush,
  onInk,
  onBrush,
  shape = 'free',
  onShape,
  onUndo,
  onClear,
}: {
  ink: string;
  brush: number;
  shape?: ShapeId;
  onShape?: (s: ShapeId) => void;
  onInk: (c: string) => void;
  onBrush: (w: number) => void;
  onUndo: () => void;
  onClear: () => void;
}) {
  return (
    <div className="sk-tools">
      <div className="sk-inks" role="radiogroup" aria-label="Colour">
        {INKS.map((c) => (
          <button
            key={c.id}
            role="radio"
            aria-checked={ink === c.id}
            aria-label={c.label}
            title={c.label}
            className={`sk-ink ${ink === c.id ? 'on' : ''} ${c.label === 'Eraser' ? 'eraser' : ''}`}
            style={{ background: c.id }}
            onClick={() => onInk(c.id)}
          >
            {c.label === 'Eraser' ? '⌫' : ''}
          </button>
        ))}
      </div>
      {onShape && (
        <div className="sk-shapes" role="radiogroup" aria-label="Pen or shape">
          {SHAPES.map((sh) => (
            <button key={sh.id} role="radio" aria-checked={shape === sh.id} aria-label={sh.label} title={sh.label} className={`sk-shape ${shape === sh.id ? 'on' : ''}`} onClick={() => onShape(sh.id)}>
              <ShapeIcon id={sh.id} />
              <span>{sh.label}</span>
            </button>
          ))}
        </div>
      )}
      <div className="sk-brushes" role="radiogroup" aria-label="Brush size">
        {BRUSHES.map((b) => (
          <button key={b.label} role="radio" aria-checked={brush === b.width} aria-label={b.label} className={`sk-brush ${brush === b.width ? 'on' : ''}`} onClick={() => onBrush(b.width)}>
            <span style={{ width: 6 + b.width * 400, height: 6 + b.width * 400 }} />
          </button>
        ))}
        <button className="sk-btn" onClick={onUndo}>
          Undo
        </button>
        <button className="sk-btn" onClick={onClear}>
          Clear
        </button>
      </div>
    </div>
  );
}

function ShapeIcon({ id }: { id: ShapeId }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
      {id === 'free' && <path d="M4 19c3-9 6 3 9-6s5-4 7-8" {...common} />}
      {id === 'circle' && <circle cx="12" cy="12" r="8" {...common} />}
      {id === 'square' && <rect x="5" y="5" width="14" height="14" {...common} />}
      {id === 'triangle' && <path d="M12 4l9 16H3z" {...common} />}
      {id === 'oval' && <ellipse cx="12" cy="12" rx="9" ry="6" {...common} />}
      {id === 'rectangle' && <rect x="3" y="7" width="18" height="10" {...common} />}
    </svg>
  );
}
