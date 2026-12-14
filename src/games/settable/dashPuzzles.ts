import { seededRng, shuffle } from '../../engine/rng';
import { ITEMS, type Puzzle } from './rules';

export const DASH_SIZE = 6;

// Each table starts without a match and has a verified two- to four-slide solution.
export const DASH_PUZZLES = [
  { rows: ['BPBBCC', 'NBPCPP', 'CNNBPP', 'CNCBBN', 'NBNPNC', 'BBPPCB'], seats: ['CB', 'BN'], seed: 267082957 },
  { rows: ['PBBPNB', 'CCNNCB', 'PPCBPC', 'NCPCBC', 'NBBCNB', 'PNNPNN'], seats: ['PNN', 'CCB'], seed: 403523442 },
  { rows: ['PPNCNP', 'BPPBCP', 'NCPBBN', 'PCNCPB', 'NBPBBN', 'PCCBCP'], seats: ['NCCP', 'PCCB'], seed: 3451580478 },
  { rows: ['PBPNBC', 'PNNCCB', 'CNCNNB', 'PCBCBN', 'NPNBNC', 'CPCBBN'], seats: ['PPP', 'PBB'], seed: 3331105540 },
  { rows: ['PCCNNB', 'BCBNCB', 'CPCBBN', 'BBNNBB', 'CCBPPC', 'NCCPPB'], seats: ['PPPPB', 'BCCB'], seed: 2272372415 },
  { rows: ['CNCCNC', 'BCCBNP', 'CPBNPP', 'CNPNCN', 'BCCBPB', 'NPPNPB'], seats: ['NNNNCC', 'CCPPB'], seed: 375846709 },
  { rows: ['BPPBPP', 'PNNPBP', 'CBPCBB', 'BBCNPC', 'BCNCBC', 'CBBCCP'], seats: ['CP', 'PB'], seed: 3337157174 },
  { rows: ['BCBPPN', 'NCNPBP', 'PNBBCC', 'CPCPCC', 'CCNBNP', 'BPBPNP'], seats: ['BCC', 'CC'], seed: 2505495937 },
  { rows: ['PPNNPC', 'NNCBNB', 'BNPBCP', 'NCPCBN', 'PBCPCN', 'CCBBCP'], seats: ['PPPPNN', 'NNNNB'], seed: 854819799 },
  { rows: ['NNBNPP', 'NPNCBN', 'BNCBPC', 'BBCNBB', 'CPPBBC', 'BNPPCB'], seats: ['CB', 'BN'], seed: 1154642328 },
  { rows: ['NNBPPB', 'BBCNNB', 'CNNBPN', 'CNCBNP', 'BPNPNP', 'CCNCPN'], seats: ['PPPPN', 'NNNN'], seed: 3055426783 },
  { rows: ['PPNPCB', 'PPBBCP', 'NCPNBB', 'NPPCBC', 'BCBPNP', 'PCNPBN'], seats: ['CCCCPP', 'BBBBP'], seed: 2198881955 },
  { rows: ['CNNCBN', 'BBCCBN', 'PPNBPP', 'PCBCCP', 'CCPPNN', 'PNNPPC'], seats: ['PPPP', 'CCC'], seed: 34561651 },
  { rows: ['CBNBNP', 'BPCNNC', 'BCNPPN', 'NNBPCP', 'CPCCBN', 'NPCCBC'], seats: ['PPPPC', 'CBBN'], seed: 899988187 },
  { rows: ['PCNNBP', 'BNPNBP', 'NBBPCN', 'NBBPNB', 'CCNCNC', 'PNBPCC'], seats: ['BBBBC', 'CNNNN'], seed: 737081800 },
  { rows: ['BBNBPC', 'PCNCCB', 'PNBPPN', 'CPNPPN', 'NNCCNC', 'PCCNPN'], seats: ['NNNN', 'NCC'], seed: 917479025 },
] satisfies ReadonlyArray<Pick<Puzzle, 'rows' | 'seats' | 'seed'>>;

const need = (entry: { seats: readonly string[] }) => entry.seats.join('').length;
const RANKED = [...DASH_PUZZLES].sort((a, b) => need(a) - need(b) || a.seed - b.seed);
/** Tables get harder as a race goes on: three easy, three medium, then the hardest half on repeat. */
const TIERS = [RANKED.slice(0, 4), RANKED.slice(4, 8), RANKED.slice(8)] as const;
const TIER_START = [0, 3, 6] as const;

export function dashTier(index: number): 0 | 1 | 2 {
  return index >= TIER_START[2] ? 2 : index >= TIER_START[1] ? 1 : 0;
}

export function dashPuzzle(seed: number, index: number): Puzzle {
  const tier = dashTier(index);
  const pool = TIERS[tier];
  const local = index - TIER_START[tier];
  const cycle = Math.floor(local / pool.length);
  const rng = seededRng(seed ^ Math.imul(tier * 1009 + cycle + 1, 0x9e3779b1));
  const order = shuffle(pool, rng);
  const puzzle = order[local % order.length]!;
  return { ...puzzle, title: `Table ${index + 1}`, moves: 1, palette: shuffle(ITEMS, rng) };
}

/** Everyone gets the same Daily Dash for a UTC date. */
export function dailyDashSeed(date: string): number {
  let hash = 2166136261;
  for (const char of `daily-dash:${date}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}
