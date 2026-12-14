import { ITEMS, type Item, type Puzzle } from './rules';

// Fixed layouts, seat orders and refill seeds. Keep their order stable for existing challenge links.
export const PUZZLES: readonly [Puzzle, ...Puzzle[]] = [
  { title: "Your first place", rows: ["BCCPN", "CCNNB", "NBBCN", "NPBPP", "BCNPP"], seats: ["P"], moves: 2, seed: 484005413 },
  { title: "The missing cup", rows: ["PPNNC", "NCCPC", "CPPCB", "PBNCB", "BNCNC"], seats: ["C", "N"], moves: 3, seed: 2080794020 },
  { title: "One move, two matches", rows: ["BPBNP", "PBBPN", "CNPCB", "CNCPC", "PCNBN"], seats: ["P", "B"], moves: 3, seed: 1080968766 },
  { title: "Kitchen for two", rows: ["NBCBP", "NBCBP", "PNBNB", "NPNCP", "CCPBB"], seats: ["PN", "CB"], moves: 5, seed: 1033542522 },
  { title: "Pass the plates", rows: ["CBCPP", "PNCPP", "PCNCB", "BBPBP", "BBPBB"], seats: ["PC", "P", "NB"], moves: 5, seed: 1403195325 },
  { title: "Extra napkins", rows: ["PPBNN", "NBPNB", "PNCBB", "PCBBP", "BPPNC"], seats: ["NB", "CN", "P"], moves: 6, seed: 530805479 },
  { title: "Cups for everyone", rows: ["CPCNC", "BNPCC", "CBCNN", "CNNBC", "NCCBN"], seats: ["CP", "CB", "CN"], moves: 6, seed: 3780816701 },
  { title: "Three for dinner", rows: ["NBBCP", "BCBPP", "PPCPN", "PCNBN", "CBCCB"], seats: ["PB", "CN", "BPN"], moves: 6, seed: 4281246292 },
  { title: "Four corners", rows: ["CBCBP", "NBPPB", "NCBBP", "BNPPC", "CBPBN"], seats: ["P", "CN", "BN", "PC"], moves: 6, seed: 1008405393 },
  { title: "Full house", rows: ["NBNCC", "PCNBN", "BPCNP", "CBPCB", "CCPBN"], seats: ["PB", "CB", "PN", "CN"], moves: 7, seed: 322574197 },
  { title: "Second helping", rows: ["BCPNN", "NNPCC", "BNNPN", "CPNCN", "NCPBP"], seats: ["BPC", "CP", "BN", "NP"], moves: 7, seed: 246910180 },
  { title: "The big table", rows: ["BCBBN", "BNPNP", "CBPBC", "PBCPC", "CCPNP"], seats: ["PC", "CNB", "BP", "PNB"], moves: 8, seed: 813293368 },
];

const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(2026, 11, 1);
const DAILY_BOARDS = PUZZLES.slice(3);
const palettes = (items: readonly Item[]): Item[][] => items.length === 0
  ? [[]]
  : items.flatMap((item) => palettes(items.filter((other) => other !== item)).map((tail) => [item, ...tail]));
const PALETTES = palettes(ITEMS);

export const todayKey = (now = new Date()) => now.toISOString().slice(0, 10);

export function challengeDate(value: string | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && todayKey(date) === value ? value : null;
}

/** UTC dates identify the same layout, item order and refill seed on every device. */
export function puzzleForDate(date: string): Puzzle {
  const day = Math.floor((Date.parse(date + 'T00:00:00Z') - EPOCH) / DAY_MS);
  const slot = ((day % DAILY_BOARDS.length) + DAILY_BOARDS.length) % DAILY_BOARDS.length;
  const cycle = Math.floor(day / DAILY_BOARDS.length);
  const palette = PALETTES[((cycle % PALETTES.length) + PALETTES.length) % PALETTES.length];
  return { ...DAILY_BOARDS[slot]!, palette };
}
