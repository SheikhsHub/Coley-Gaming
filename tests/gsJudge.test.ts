import { describe, expect, it } from 'vitest';
import { GS_QUESTIONS, type GsQuestion } from '../src/games/grammar/questions';
import { judge, openCard, tokens } from '../src/games/grammar/judge';

const byId = (id: string) => GS_QUESTIONS.find((q) => q.id === id)!;
const at = (q: GsQuestion, ...ws: string[]) => {
  const t = tokens(q.show!);
  return ws.map((w) => t.indexOf(w)).filter((i) => i >= 0);
};

describe('Grammar & Spelling: the computer judges taps and typing', () => {
  it('every card in the bank accepts its own answer and refuses the mistake as shown', () => {
    for (const q of GS_QUESTIONS) {
      if (q.kind === 'rw' || q.t === 'spot') {
        expect(judge(q, { kind: 'text', text: q.a }).kind, q.id).toBe('right');
        expect(judge(q, { kind: 'text', text: q.show! }).kind, q.id).toBe('wrong');
        expect(judge(q, { kind: 'right' }).kind, q.id).toBe('wrong');
      } else if (q.kind === 'para') {
        // Tapping everything and typing the corrected paragraph fixes it all; changing nothing finds nothing.
        expect(judge(q, { kind: 'edits', edits: [{ at: tokens(q.show!).map((_, i) => i), text: q.a }] }).kind, q.id).toBe('right');
        expect(judge(q, { kind: 'edits', edits: [] }).kind, q.id).toBe('wrong');
      } else if (q.options) {
        const i = q.options.indexOf(q.t === 'colloc' ? q.a : q.wrong!);
        expect(i, q.id).toBeGreaterThanOrEqual(0);
        expect(judge(q, { kind: 'pick', i, text: q.a }).kind, q.id).toBe('right');
        expect(judge(q, { kind: 'pick', i: (i + 1) % q.options.length, text: q.a }).kind, q.id).toBe('wrong');
      } else {
        expect(judge(q, { kind: 'text', text: ` ${q.a} ` }).kind, q.id).toBe('right');
        expect(judge(q, { kind: 'text', text: q.show! }).kind, q.id).toBe('wrong');
      }
    }
  });

  it('sentences forgive capitals, punctuation and a slip in an untouched word, never in the fix', () => {
    const q = byId('tw-gr-000'); // Marcus play → plays
    expect(judge(q, { kind: 'text', text: 'marcus plays fortnite every night after diner' }).kind).toBe('right');
    expect(judge(q, { kind: 'text', text: 'Marcus playz Fortnite every night after dinner.' }).kind).toBe('wrong');
    const its = GS_QUESTIONS.find((x) => x.kind === 'rw' && /\bIts\b/.test(x.show!) && /\bIt's\b/.test(x.a));
    if (its) expect(judge(its, { kind: 'text', text: its.show! }).kind).toBe('wrong');
  });

  it('spelling forgives capitals unless capitals are the mistake', () => {
    expect(judge(byId('tw-spell-000'), { kind: 'text', text: 'BECAUSE' }).kind).toBe('right');
    expect(judge(byId('tw-spell-090'), { kind: 'text', text: 'mcdonalds' }).kind).toBe('wrong');
    expect(judge(byId('tw-spell-090'), { kind: 'text', text: 'McDonald’s' }).kind).toBe('right');
  });

  it('spot the mistake takes the corrected fact on its own', () => {
    const q = byId('tw-gr-130'); // four sides → three sides
    expect(judge(q, { kind: 'text', text: 'three' }).kind).toBe('right');
    expect(judge(q, { kind: 'text', text: 'four' }).kind).toBe('wrong');
    expect(judge(byId('tw-gr-131'), { kind: 'text', text: '56' }).kind).toBe('right');
  });

  it('paragraphs score each mistake fixed; a right word made wrong costs one', () => {
    const q = byId('tw-gr-073'); // me and my sister → my sister and I, goes → went, buyed → bought
    expect(judge(q, { kind: 'edits', edits: [{ at: at(q, 'goes'), text: 'went' }] })).toEqual({ kind: 'partial', found: 1, of: 3 });
    const all = [
      { at: at(q, 'me', 'and', 'my', 'sister'), text: 'my sister and I' },
      { at: at(q, 'goes'), text: 'went' },
      { at: at(q, 'buyed'), text: 'bought' },
    ];
    expect(judge(q, { kind: 'edits', edits: all }).kind).toBe('right');
    const spoiled = [{ at: at(q, 'goes'), text: 'went' }, { at: at(q, 'buyed'), text: 'bought' }, { at: at(q, 'hoodie.'), text: 'jacket.' }];
    expect(judge(q, { kind: 'edits', edits: spoiled })).toEqual({ kind: 'partial', found: 1, of: 3 });
  });

  it('a phone sees the card without its answer', () => {
    for (const q of GS_QUESTIONS) {
      const o = openCard(q);
      expect(o.a).toBe('');
      expect(o.id).toBe('');
      expect(o.fixes).toBeUndefined();
      expect(o.wrong).toBeUndefined();
      expect(o.why).toBeUndefined();
    }
  });
});
