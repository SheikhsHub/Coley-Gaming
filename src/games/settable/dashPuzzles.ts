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

export function dashPuzzle(seed: number, index: number): Puzzle {
  const cycle = Math.floor(index / DASH_PUZZLES.length);
  const rng = seededRng(seed ^ Math.imul(cycle + 1, 0x9e3779b1));
  const order = shuffle(DASH_PUZZLES, rng);
  const puzzle = order[index % order.length]!;
  return { ...puzzle, title: `Table ${index + 1}`, moves: 1, palette: shuffle(ITEMS, rng) };
}
