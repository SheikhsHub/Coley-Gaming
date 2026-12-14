import { useEffect, useRef, type PointerEvent } from 'react';
import type { Point, Stroke } from './rules';

export const INKS = [
  { id: '#111827', label: 'Black' },
  { id: '#e8478b', label: 'Pink' },
  { id: '#dc2626', label: 'Red' },
  { id: '#f59e0b', label: 'Yellow' },
  { id: '#16a34a', label: 'Green' },
  { id: '#2563eb', label: 'Blue' },
  { id: '#7c2d12', label: 'Brown' },
  { id: '#ffffff', label: 'Eraser' },
] as const;
export const BRUSHES = [
  { width: 0.008, label: 'Thin' },
  { width: 0.018, label: 'Medium' },
  { width: 0.04, label: 'Thick' },
] as const;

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
  disabled = false,
}: {
  strokes: Stroke[];
  onStroke?: (s: Stroke) => void;
  ink?: string;
  brush?: number;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef<Stroke | null>(null);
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
      const w = c.clientWidth;
      if (!w) return;
      c.width = Math.round(w * dpr);
      c.height = Math.round(w * 0.75 * dpr);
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
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };

  return (
    <canvas
      ref={ref}
      className={`sk-canvas ${disabled ? 'off' : ''}`}
      aria-label={disabled ? 'Drawing' : 'Drawing area. Draw with your finger or mouse.'}
      onPointerDown={(e) => {
        if (disabled || !onStroke) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        live.current = { colour: ink, width: brush, points: [at(e)] };
        redraw();
      }}
      onPointerMove={(e) => {
        if (!live.current) return;
        live.current.points.push(at(e));
        redraw();
      }}
      onPointerUp={() => {
        const s = live.current;
        live.current = null;
        if (s && onStroke) onStroke(s);
      }}
      onPointerCancel={() => {
        live.current = null;
        redraw();
      }}
    />
  );
}

/** Colour, brush, undo and clear controls. */
export function Tools({
  ink,
  brush,
  onInk,
  onBrush,
  onUndo,
  onClear,
}: {
  ink: string;
  brush: number;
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
