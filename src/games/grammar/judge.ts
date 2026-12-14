/**
 * The computer as Game Master for Grammar & Spelling: judges what a player taps and types.
 *
 * - Fix the sentence / Spot the mistake: type the corrected sentence. Capitals and punctuation are
 *   forgiven, and so is a small typo in a word the fix did not touch. The words the fix changes must
 *   be exact (apostrophes count: "its" is not "it's").
 * - Spot the mistake also accepts just the right fact ("three"), when the fix is a word swap.
 * - Fix the paragraph: tap each wrong word (neighbouring taps join into one phrase) and type what it
 *   should be. The edited paragraph is compared with the answer, punctuation included; each mistake
 *   left fixed scores, and a right word made wrong costs one.
 * - Fix the spelling: exact letters. Finish the phrase and the one-misspelled-word lists: tap.
 */
import { editDistance } from '../answers';
import type { GsQuestion } from './questions';

/** A player's answer. */
export type GsAnswer =
  | { kind: 'right' }
  | { kind: 'text'; text: string }
  | { kind: 'pick'; i: number; text?: string }
  | { kind: 'edits'; edits: { at: number[]; text: string }[] };

export type Verdict = { kind: 'right' } | { kind: 'wrong' } | { kind: 'partial'; found: number; of: number };

const straight = (s: string) => s.replace(/[‘’ʼ`]/g, "'").replace(/[“”]/g, '"');
/** Words without punctuation or capitals; apostrophes kept. */
export const words = (s: string) =>
  straight(s)
    .toLowerCase()
    .replace(/[^a-z0-9'×=+\-\s]/g, ' ')
    .replace(/(^|\s)'+|'+(?=\s|$)/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
/** Paragraph tokens: words with their punctuation, capitals forgiven. */
export const tokens = (s: string) => straight(s).trim().split(/\s+/).filter(Boolean);
const tnorm = (t: string) => straight(t).toLowerCase();
const letters = (s: string) => straight(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Longest common subsequence: which positions of a and b match. */
function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): { ia: boolean[]; ib: boolean[] } {
  const m = a.length;
  const n = b.length;
  const d: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) d[i]![j] = eq(a[i]!, b[j]!) ? d[i + 1]![j + 1]! + 1 : Math.max(d[i + 1]![j]!, d[i]![j + 1]!);
  const ia = Array(m).fill(false);
  const ib = Array(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (eq(a[i]!, b[j]!)) {
      ia[i] = ib[j] = true;
      i++;
      j++;
    } else if (d[i + 1]![j]! >= d[i]![j + 1]!) i++;
    else j++;
  }
  return { ia, ib };
}

/** How many separate changed stretches turn a into b. */
export function regions<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): number {
  const { ia, ib } = lcs(a, b, eq);
  let n = 0;
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && ia[i] && ib[j]) {
      i++;
      j++;
      continue;
    }
    const i0 = i;
    const j0 = j;
    while (i < a.length && !ia[i]) i++;
    while (j < b.length && !ib[j]) j++;
    // Word-for-word swaps side by side are separate mistakes ("mornings occurence").
    if (i - i0 === j - j0) for (let k = 0; k < i - i0; k++) n += eq(a[i0 + k]!, b[j0 + k]!) ? 0 : 1;
    else n++;
  }
  return n;
}

/** The answer's words that the fix put there (not in the wrong version). */
function changed(show: string, a: string): Set<number> {
  const aw = words(a);
  const { ib } = lcs(words(show), aw, (x, y) => x === y);
  return new Set(aw.map((_, i) => i).filter((i) => !ib[i]));
}

/** A typed sentence matches the answer: every word lines up; an untouched long word may have one slip. */
export function sentenceMatches(typed: string, show: string, a: string): boolean {
  const tw = words(typed);
  const aw = words(a);
  if (!tw.length) return false;
  const crit = changed(show, a);
  // The fix may only be punctuation: then punctuation counts.
  if (!crit.size && words(show).join(' ') === aw.join(' ')) return regions(tokens(typed), tokens(a), (x, y) => tnorm(x) === tnorm(y)) === 0;
  if (tw.length !== aw.length) return false;
  return aw.every((w, i) => tw[i] === w || (!crit.has(i) && w.length >= 4 && editDistance(tw[i]!, w) <= 1));
}

/** Spot the mistake: the corrected sentence, or just the corrected fact ("three"). */
export function spotMatches(typed: string, show: string, a: string): boolean {
  if (sentenceMatches(typed, show, a)) return true;
  const aw = words(a);
  const crit = [...changed(show, a)].map((i) => aw[i]!);
  if (!crit.length) return false;
  // The wrong words: what the fix took out, not the "Jay says" in front.
  let sw = words(show);
  const { ia } = lcs(sw, aw, (x, y) => x === y);
  let wrong = sw.filter((_, i) => !ia[i]);
  if (/^(says|said|thinks|claims)$/.test(sw[1] ?? '')) {
    sw = sw.slice(2);
    wrong = wrong.filter((w) => w !== words(show)[0] && w !== words(show)[1]);
  }
  const tw = words(typed);
  return crit.every((w) => tw.includes(w)) && !wrong.some((w) => tw.includes(w));
}

/** The paragraph after a player's edits: tapped words replaced by what they typed. */
export function applyEdits(show: string, edits: { at: number[]; text: string }[]): string[] {
  const t = tokens(show);
  const out: string[] = [];
  const start = new Map<number, string>();
  const gone = new Set<number>();
  for (const e of edits) {
    const at = [...new Set(e.at)].filter((i) => Number.isInteger(i) && i >= 0 && i < t.length).sort((x, y) => x - y);
    if (!at.length) continue;
    start.set(at[0]!, String(e.text ?? '').slice(0, 600));
    for (const i of at) gone.add(i);
  }
  t.forEach((w, i) => {
    if (start.has(i)) out.push(...tokens(start.get(i)!));
    else if (!gone.has(i)) out.push(w);
  });
  return out;
}

/** Word-level edit distance. */
function wordDistance(a: string[], b: string[]): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * Fix the paragraph: how many of its mistakes the edits fixed. The edited paragraph is compared with
 * the answer word by word, punctuation and capitals included (a capital can be the mistake). Progress
 * is how much closer it got, as a share of the card's mistakes; any real progress finds at least one.
 */
export function paragraphScore(q: GsQuestion, edits: { at: number[]; text: string }[]): { found: number; of: number } {
  const answer = tokens(q.a).map(straight);
  const of = Math.max(1, q.fixes?.length ?? 0);
  const d0 = Math.max(1, wordDistance(tokens(q.show ?? '').map(straight), answer));
  const d1 = wordDistance(applyEdits(q.show ?? '', edits).map(straight), answer);
  if (d1 === 0) return { found: of, of };
  if (d1 >= d0) return { found: 0, of };
  return { found: Math.min(of - 1, Math.max(1, Math.round(((d0 - d1) * of) / d0))), of };
}

/** A "tap the misspelled word" card whose answer is only an explanation (the misquoted lines). */
const TAP_PROMPT = 'One part of this famous line is wrong. Tap it.';
export const tapOnly = (q: GsQuestion) => q.prompt === TAP_PROMPT || /\(/.test(q.a);

export function judge(q: GsQuestion, ans: GsAnswer): Verdict {
  const text = ans.kind === 'text' ? ans.text : ans.kind === 'pick' ? (ans.text ?? '') : '';
  switch (q.kind) {
    case 'rw':
      if (ans.kind === 'right') return { kind: q.show === q.a ? 'right' : 'wrong' };
      return { kind: ans.kind === 'text' && sentenceMatches(text, q.show ?? '', q.a) ? 'right' : 'wrong' };
    case 'para': {
      if (ans.kind !== 'edits') return { kind: 'wrong' };
      const { found, of } = paragraphScore(q, ans.edits);
      return found >= of ? { kind: 'right' } : found > 0 ? { kind: 'partial', found, of } : { kind: 'wrong' };
    }
    case 'find':
      if (ans.kind !== 'pick' || q.options?.[ans.i] !== q.wrong) return { kind: 'wrong' };
      return { kind: words(text).join(' ') === words(q.a).join(' ') ? 'right' : 'wrong' };
  }
  if (q.t === 'colloc') return { kind: ans.kind === 'pick' && q.options?.[ans.i] === q.a ? 'right' : 'wrong' };
  if (q.t === 'spot') return { kind: ans.kind === 'text' && spotMatches(text, q.show ?? '', q.a) ? 'right' : 'wrong' };
  // Fix the spelling.
  if (q.options) {
    if (ans.kind !== 'pick' || q.options[ans.i] !== q.wrong) return { kind: 'wrong' };
    return { kind: tapOnly(q) || letters(text) === letters(q.a) ? 'right' : 'wrong' };
  }
  if (ans.kind !== 'text' || !letters(text)) return { kind: 'wrong' };
  // When the mistake is only capitals or an apostrophe (Mcdonalds), those count.
  const strict = letters(q.show ?? '') === letters(q.a);
  const exact = (x: string) => straight(x).replace(/\s+/g, ' ').trim().replace(/[.!?]$/, '');
  return { kind: (strict ? exact(text) === exact(q.a) : letters(text) === letters(q.a)) ? 'right' : 'wrong' };
}

/** What a phone may see of a card before the answer is revealed. */
export function openCard(q: GsQuestion): GsQuestion {
  const prompt = q.options && q.t === 'spell' && tapOnly(q) ? TAP_PROMPT : q.prompt;
  return { id: '', t: q.t, kind: q.kind, lvl: q.lvl, a: '', prompt, show: q.show, options: q.options, title: q.title };
}
