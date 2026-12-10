import type { JSX } from "react";
/**
 * The eight Imposter characters: original figures drawn in code, each in the
 * spirit of a modern-art style (cubist planes, splatter, pop dots, neon,
 * colour blocks, drips, a crescent, zigzags). No external art.
 */
import type { CharacterId } from './rules';

const INK = '#1f1a2e';

function Eyes({ x1, x2, y, r = 7, look = 0 }: { x1: number; x2: number; y: number; r?: number; look?: number }) {
  return (
    <g>
      <circle cx={x1} cy={y} r={r} fill="#fff" stroke={INK} strokeWidth={2.5} />
      <circle cx={x2} cy={y} r={r} fill="#fff" stroke={INK} strokeWidth={2.5} />
      <circle cx={x1 + look} cy={y + 1} r={r * 0.45} fill={INK} />
      <circle cx={x2 + look} cy={y + 1} r={r * 0.45} fill={INK} />
    </g>
  );
}

const Smile = ({ x, y, w = 14 }: { x: number; y: number; w?: number }) => (
  <path d={`M${x - w / 2} ${y} q${w / 2} ${w * 0.55} ${w} 0`} fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" />
);

const ART: Record<CharacterId, () => JSX.Element> = {
  cubist: () => (
    <g>
      <polygon points="22,18 70,10 86,46 66,90 26,84 12,48" fill="#f4b942" stroke={INK} strokeWidth={3} />
      <polygon points="22,18 52,40 12,48" fill="#e4572e" stroke={INK} strokeWidth={2} />
      <polygon points="70,10 86,46 56,52" fill="#2a6fdb" stroke={INK} strokeWidth={2} />
      <polygon points="26,84 50,62 66,90" fill="#3bb273" stroke={INK} strokeWidth={2} />
      <Eyes x1={38} x2={66} y={44} r={7} look={1} />
      <circle cx={66} cy={44} r={9} fill="none" stroke={INK} strokeWidth={2} />
      <path d="M40 68 l10 -4 l10 6" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" />
    </g>
  ),
  splatter: () => (
    <g>
      <path d="M50 12 C66 10 70 24 80 26 C94 30 88 46 92 56 C96 70 80 74 76 84 C70 96 56 88 48 92 C36 98 30 84 20 80 C6 74 14 60 10 50 C6 36 20 32 24 22 C30 10 40 14 50 12 Z" fill="#ff5d8f" stroke={INK} strokeWidth={3} />
      <circle cx={88} cy={14} r={5} fill="#ff5d8f" stroke={INK} strokeWidth={2} />
      <circle cx={10} cy={90} r={4} fill="#ff5d8f" stroke={INK} strokeWidth={2} />
      <circle cx={30} cy={36} r={6} fill="#ffd23f" />
      <circle cx={70} cy={72} r={5} fill="#3ec1d3" />
      <Eyes x1={40} x2={62} y={48} />
      <Smile x={51} y={64} />
    </g>
  ),
  dots: () => (
    <g>
      <circle cx={50} cy={52} r={38} fill="#ffd23f" stroke={INK} strokeWidth={3} />
      {[0, 1, 2, 3, 4].flatMap((r) =>
        [0, 1, 2, 3, 4].map((c) => <circle key={`${r}-${c}`} cx={22 + c * 14} cy={24 + r * 14} r={2.6} fill="#ff6b35" opacity={0.75} />),
      )}
      <circle cx={50} cy={52} r={38} fill="none" stroke={INK} strokeWidth={3} />
      <Eyes x1={37} x2={63} y={46} r={9} look={-1} />
      <ellipse cx={50} cy={68} rx={7} ry={5} fill={INK} />
    </g>
  ),
  squiggle: () => (
    <g>
      <path d="M30 88 C14 70 34 62 22 46 C10 30 30 12 50 14 C70 16 90 30 78 46 C66 62 86 70 70 88 Z" fill="#7b2ff7" stroke={INK} strokeWidth={3} />
      <path d="M26 30 c8 -8 14 8 22 0 s14 8 22 0 s14 8 18 2" fill="none" stroke="#39ff9c" strokeWidth={4} strokeLinecap="round" />
      <path d="M30 78 c8 -6 12 6 20 0 s12 6 20 0" fill="none" stroke="#ff4fd8" strokeWidth={4} strokeLinecap="round" />
      <Eyes x1={40} x2={60} y={50} />
      <Smile x={50} y={64} w={12} />
    </g>
  ),
  blocks: () => (
    <g>
      <rect x={16} y={14} width={68} height={76} rx={4} fill="#fffaf0" stroke={INK} strokeWidth={4} />
      <rect x={16} y={14} width={30} height={30} fill="#e63946" />
      <rect x={60} y={62} width={24} height={28} fill="#1d4ed8" />
      <rect x={16} y={70} width={20} height={20} fill="#f5c400" />
      <path d="M46 14 V90 M16 44 H84 M60 44 V90 M16 70 H60" stroke={INK} strokeWidth={4} />
      <rect x={16} y={14} width={68} height={76} rx={4} fill="none" stroke={INK} strokeWidth={4} />
      <Eyes x1={64} x2={30} y={30} r={7} />
      <path d="M28 58 h14" stroke={INK} strokeWidth={3} strokeLinecap="round" />
    </g>
  ),
  drip: () => (
    <g>
      <path d="M18 50 C18 26 32 12 50 12 C68 12 82 26 82 50 V66 c0 6 -8 6 -8 0 v-4 c0 10 -10 10 -10 0 v10 c0 8 -10 8 -10 0 v-8 c0 6 -10 6 -10 0 v14 c0 8 -10 8 -10 0 v-18 c0 6 -8 6 -8 0 Z" fill="#3ec1d3" stroke={INK} strokeWidth={3} />
      <path d="M26 34 C30 24 38 20 46 20" fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" opacity={0.7} />
      <Eyes x1={40} x2={62} y={44} />
      <Smile x={51} y={58} w={12} />
    </g>
  ),
  moon: () => (
    <g>
      <path d="M62 10 A40 40 0 1 0 62 90 A30 40 0 1 1 62 10 Z" fill="#ff9f1c" stroke={INK} strokeWidth={3} />
      <path d="M24 30 l12 6 M18 50 l14 0 M24 70 l12 -6" stroke="#fff" strokeWidth={3} strokeLinecap="round" opacity={0.8} />
      <Eyes x1={30} x2={46} y={44} r={6} look={1} />
      <Smile x={38} y={60} w={11} />
      <circle cx={80} cy={22} r={3} fill="#ffd23f" />
      <circle cx={88} cy={40} r={2} fill="#ffd23f" />
    </g>
  ),
  zigzag: () => (
    <g>
      <polygon points="50,8 90,88 10,88" fill="#06d6a0" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <path d="M22 72 l8 -8 l8 8 l8 -8 l8 8 l8 -8 l8 8 l8 -8" fill="none" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <path d="M30 84 l8 -6 l8 6 l8 -6 l8 6 l8 -6" fill="none" stroke="#ef476f" strokeWidth={3} strokeLinejoin="round" />
      <Eyes x1={40} x2={60} y={50} r={6} />
      <path d="M44 62 h12" stroke={INK} strokeWidth={3} strokeLinecap="round" />
    </g>
  ),
};

export function Character({ id, size = 56, masked = false, title }: { id: CharacterId | null; size?: number; masked?: boolean; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title} className="im-art">
      {title && <title>{title}</title>}
      {id ? ART[id]() : <circle cx={50} cy={50} r={36} fill="#e9e4f5" stroke="#b9b0d0" strokeWidth={3} strokeDasharray="6 6" />}
      {masked && (
        <g className="im-mask">
          <path d="M14 38 Q50 26 86 38 L82 52 Q66 60 50 50 Q34 60 18 52 Z" fill={INK} />
          <circle cx={36} cy={44} r={5} fill="#fff" />
          <circle cx={64} cy={44} r={5} fill="#fff" />
        </g>
      )}
    </svg>
  );
}
