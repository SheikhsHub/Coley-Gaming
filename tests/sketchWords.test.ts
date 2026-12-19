/**
 * Sketch It playtest fix: a familiar default pack, undrawable qualifiers
 * gone, common aliases accepted, no two prompts that accept the same answer,
 * and a full timed family match.
 */
import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { COUNTDOWN_MS, ROUND_MS, canSkipWord, checkGuess, createGame, giveUp, guess, issuedPrompts, nextRound, skipWord, startDrawing, tick, winners, type SketchState } from '../src/games/sketch/rules';
import { ALIASES, EVERYDAY_ID, MIX_ID, PACKS, SHARED_MOMENTS_ID, SKETCH_PACKS, promptKey, wordsFor, isShortPrompt } from '../src/games/sketch/words';
import { sketchRoomOptions, sketchRoomRules, shortDeck } from '../src/games/sketch/room';
import { GAMES } from '../src/games/catalog';

const everyday = wordsFor(EVERYDAY_ID);
const mix = wordsFor(MIX_ID);

describe('sketch prompt bank', () => {
  it('starts on Everyday things in setup and in rooms', () => {
    expect(GAMES.find((g) => g.id === 'sketch')!.variants![0]!.id).toBe(EVERYDAY_ID);
    expect(sketchRoomOptions(undefined).pack).toBe(EVERYDAY_ID);
    expect(sketchRoomOptions('nonsense').pack).toBe(EVERYDAY_ID);
    expect(sketchRoomOptions(MIX_ID).pack).toBe(MIX_ID);
    expect(sketchRoomOptions('scenes').pack).toBe(EVERYDAY_ID);
    expect(wordsFor('scenes')).toEqual(everyday);
  });
  it('combines both older Sketch It categories into a curated Shared Moments pack', () => {
    const choices = GAMES.find((g) => g.id === 'sketch')!.variants!.map((v) => v.id);
    expect(choices).toContain(SHARED_MOMENTS_ID);
    const words = wordsFor(SHARED_MOMENTS_ID);
    for (const id of ['crew', 'classics']) {
      expect(choices).not.toContain(id);
      expect(sketchRoomOptions(id).pack).toBe(SHARED_MOMENTS_ID);
      expect(wordsFor(id)).toEqual(words);
    }
    for (const word of ['basketball hoop', 'wig stand', 'box braids', 'graduation cap', 'community garden', 'porch swing']) {
      expect(words).toContain(word);
      expect(mix).toContain(word);
    }
    for (const word of ['lace front', 'durag', 'church fan', 'HBCU marching band']) {
      expect(words).not.toContain(word);
      expect(mix).not.toContain(word);
    }
  });
  it('provides hundreds of short ideas and a larger mix library', () => {
    expect(everyday.length).toBeGreaterThanOrEqual(550);
    expect(mix.length).toBeGreaterThanOrEqual(850);
    expect(mix.filter((word) => word.length > 40)).toEqual([]);
  });
  it('holds the requested and referenced beginner prompts, short and plain', () => {
    for (const w of ['kite', 'umbrella', 'ladder', 'spider', 'crown', 'backpack', 'jellyfish', 'lighthouse', 'roller skates',
      'bucket', 'camera', 'mailbox', 'toothbrush', 'balloon', 'guitar', 'skateboard', 'stop sign', 'butterfly', 'elephant',
      'giraffe', 'octopus', 'snail', 'rainbow', 'snowman', 'sandcastle', 'banana', 'pizza', 'ice cream', 'water bottle'])
      expect(everyday).toContain(w);
    expect(everyday.length).toBeGreaterThanOrEqual(40);
    for (const w of ['light', 'note', 'eye', 'eyes', 'bat']) expect(everyday).not.toContain(w);
  });
  it('serves no prompt longer than two words, in any pack or the mix', () => {
    const ids = [...SKETCH_PACKS.map((p) => p.id), EVERYDAY_ID, MIX_ID, SHARED_MOMENTS_ID];
    for (const id of ids) for (const w of wordsFor(id)) expect(w.trim().split(/\s+/).length, `${id}: ${w}`).toBeLessThanOrEqual(2);
    for (const bad of ['hot air balloon', 'ice cream cone', 'dog on a skateboard', 'Statue of Liberty', 'cooler full of drinks'])
      expect(mix.concat(everyday), bad).not.toContain(bad);
    expect(SKETCH_PACKS.some((p) => p.id === 'scenes')).toBe(false);
    expect(GAMES.find((g) => g.id === 'sketch')!.variants!.some((v) => v.id === 'scenes')).toBe(false);
  });
  it('holds the owner list of added words (Dec 2026)', () => {
    for (const w of ['school nurse', 'green light', 'alarm clock', 'french fries', 'peanut butter', 'popcorn bag', 'tape dispenser', 'crayon box',
      'hula hoop', 'treadmill', 'flip flops', 'wedding ring', 'dog house', 'bird feeder', 'flower pot', 'wheelbarrow', 'fire hydrant', 'lemonade stand'])
      expect(everyday, w).toContain(w);
  });
  it('drops undrawable qualifiers', () => {
    const all = SKETCH_PACKS.flatMap((p) => p.words);
    for (const bad of ['reusable', 'nobody trusts', 'on a drum grill', 'at Christmas', 'beeper code', 'cookout spades', 'good china', 'the DJ cousin'])
      expect(all.filter((w) => w.toLowerCase().includes(bad.toLowerCase())), bad).toEqual([]);
    expect(all).toContain('water bottle');
  });
  it('leaves plated dishes and ideas out of Sketch, keeps them for Imposter, and adds the playtest picks', () => {
    for (const w of ['red velvet cake', 'Sunday dinner', 'Juneteenth', 'Ozempic', 'group chat']) {
      expect(mix).not.toContain(w);
      expect(PACKS.flatMap((p) => p.words)).toContain(w);
    }
    for (const w of ['cactus', 'anchor', 'pirate ship', 'traffic light', 'snow globe', 'treasure chest', 'dinosaur', 'binoculars', 'fishing rod', 'birthday cake'])
      expect(everyday).toContain(w);
    for (const p of PACKS) expect(wordsFor(p.id).length, p.label).toBeGreaterThanOrEqual(24); // a 4-player match uses 8
  });
  it('keeps every themed pack at 40+ unique words (Imposter shares them)', () => {
    for (const p of PACKS) expect(new Set(p.words.map((w) => w.toLowerCase())).size, p.label).toBe(p.words.length);
    for (const p of PACKS) expect(p.words.length, p.label).toBeGreaterThanOrEqual(40);
  });
  it('has one prompt per concept: no two prompts in Mix accept the same answer', () => {
    const clashes: string[] = [];
    for (const a of mix) for (const b of mix) if (a !== b && checkGuess(a, b) === 'yes') clashes.push(`${a} ~ ${b}`);
    expect(clashes).toEqual([]);
  }, 60_000); // checks every pair in the whole bank, so it needs more than the default 5 seconds
  it('aliases point at real prompts and never accept another prompt', () => {
    const clashes: string[] = [];
    for (const [word, aliases] of Object.entries(ALIASES)) {
      if (isShortPrompt(word)) expect(mix.concat(everyday), word).toContain(word); // long ones only serve custom lists
      if (!isShortPrompt(word)) continue; // aliases of retired long prompts only apply to custom lists
      for (const a of aliases) for (const other of mix) if (other !== word && checkGuess(a, other) === 'yes') clashes.push(`${a} (${word}) ~ ${other}`);
    }
    expect(clashes).toEqual([]);
  });
});

describe('custom prompts keep their accepted answers', () => {
  it('accepts the same aliases for long custom prompts as before the filter', () => {
    expect(checkGuess('ice cream', 'ice cream cone')).toBe('yes');
    expect(checkGuess('air balloon', 'hot air balloon')).toBe('yes');
    expect(checkGuess('skateboarding dog', 'dog on a skateboard')).toBe('yes');
    expect(checkGuess('goldfish bowl', 'fish in a bowl')).toBe('yes');
  });
  it('lets a custom word list use long prompts', () => {
    expect(wordsFor('custom', ['ice cream cone', 'kite'])).toEqual(['ice cream cone', 'kite']);
  });
});

describe('rooms saved before the one-or-two-word rule', () => {
  const fresh = () => sketchRoomRules.setup(3, { pack: EVERYDAY_ID }, seededRng(7));
  const old = (extra: string[]) => {
    const s = fresh();
    return { ...s, deck: [...extra, ...s.deck] };
  };
  const LONG = ['hot air balloon', 'ice cream cone', 'dog on a skateboard', 'Statue of Liberty'];
  it('never deals a long prompt when the round advances or the drawer skips', () => {
    let s = old(LONG);
    const longKeys = new Set(LONG.map(promptKey));
    const seen: string[] = [];
    s = { ...s, deck: LONG.concat(s.deck) };
    // Play every round: skip first, then give up, then advance.
    while (s.phase !== 'over') {
      if (s.phase === 'reveal') {
        if (sketchRoomRules.legalMoves(s, s.drawer).some((m) => m.type === 'skip')) s = sketchRoomRules.applyMove(s, s.drawer, { type: 'skip' }, seededRng(1)).state;
        s = sketchRoomRules.applyMove(s, s.drawer, { type: 'start' }, seededRng(1), { now: 0 }).state;
      }
      seen.push(s.word);
      s = sketchRoomRules.applyMove(s, s.drawer, { type: 'giveUp' }, seededRng(1)).state;
      s = sketchRoomRules.applyMove(s, 0, { type: 'next' }, seededRng(1)).state;
    }
    for (const w of seen) expect(longKeys.has(promptKey(w)), w).toBe(false);
  });
  it('refills from the updated pack when too few short prompts remain', () => {
    const s = { ...fresh(), deck: LONG.slice() };
    const cleaned = shortDeck(s);
    expect(cleaned.deck.every(isShortPrompt)).toBe(true);
    expect(cleaned.deck.length).toBeGreaterThanOrEqual(s.totalRounds - s.round + 1);
    expect(new Set(cleaned.deck.map(promptKey)).size).toBe(cleaned.deck.length);
    expect(cleaned.deck).not.toContain(s.word);
  });
  it('keeps a saved Point Race going through its full round budget when every remaining prompt is retired', () => {
    const base = sketchRoomRules.setup(3, { pack: EVERYDAY_ID, targetScore: 150 }, seededRng(11));
    expect(base.totalRounds).toBe(60);
    let s = { ...base, deck: LONG.slice() };
    const longKeys = new Set(LONG.map(promptKey));
    let rounds = 1;
    while (s.phase !== 'over') {
      if (s.phase === 'reveal') s = sketchRoomRules.applyMove(s, s.drawer, { type: 'start' }, seededRng(1), { now: 0 }).state;
      expect(longKeys.has(promptKey(s.word)), s.word).toBe(false);
      s = sketchRoomRules.applyMove(s, s.drawer, { type: 'giveUp' }, seededRng(1)).state;
      s = sketchRoomRules.applyMove(s, 0, { type: 'next' }, seededRng(1)).state;
      if (s.phase !== 'over') rounds++;
    }
    expect(rounds).toBe(60);
  });
  it('reserves spares for skips in a saved Point Race', () => {
    const s = shortDeck({ ...sketchRoomRules.setup(3, { pack: EVERYDAY_ID, targetScore: 150 }, seededRng(11)), deck: LONG.slice() });
    expect(s.deck.length).toBeGreaterThanOrEqual((s.totalRounds - s.round) * 2 + 1);
    expect(sketchRoomRules.legalMoves(s, s.drawer).some((m) => m.type === 'skip')).toBe(true);
  });
  it('leaves a clean deck untouched', () => {
    const s = fresh();
    expect(shortDeck(s)).toBe(s);
  });
});

describe('sketch answers', () => {
  const yes = (g: string, w: string) => expect(checkGuess(g, w), `${g} → ${w}`).toBe('yes');
  const not = (g: string, w: string) => expect(checkGuess(g, w), `${g} → ${w}`).not.toBe('yes');
  it('ignores case, spaces, punctuation and articles', () => {
    yes('KITE', 'kite');
    yes('JellyFish', 'jellyfish');
    yes('jelly fish', 'jellyfish');
    yes('light house', 'lighthouse');
    yes('Rollerskates', 'roller skates');
    yes('The fire-hydrant!', 'fire hydrant');
  });
  it('accepts simple plurals either way', () => {
    yes('kites', 'kite');
    yes('umbrellas', 'umbrella');
    yes('roller skate', 'roller skates');
    yes('butterflies', 'butterfly');
    yes('buckets', 'bucket');
    yes('puppies', 'dog');
    yes('sandcastles', 'sandcastle');
  });
  it('accepts common synonyms', () => {
    yes('parasol', 'umbrella');
    yes('book bag', 'backpack');
    yes('bottle', 'water bottle');
    yes('postbox', 'mailbox');
    yes('pail', 'bucket');
    yes('bike', 'bicycle');
    yes('plane', 'airplane');
    yes('bunny', 'rabbit');
    yes('present', 'gift');
    yes('stoplight', 'traffic light');
    yes('treasure', 'treasure chest');
    yes('fishing pole', 'fishing rod');
  });
  it('still refuses wrong answers', () => {
    not('light', 'light bulb');
    not('dog', 'cat');
    not('', 'kite');
  });
});

describe('a timed family match on Everyday things', () => {
  it('four players, two turns each, no repeated prompt, typed guesses and timeouts, one winner list at the end', () => {
    let s: SketchState = createGame(4, everyday, seededRng(2026));
    const seen = new Set<string>();
    let now = 0;
    let rounds = 0;
    while (s.phase !== 'over') {
      expect(seen.has(s.word.toLowerCase()), s.word).toBe(false);
      seen.add(s.word.toLowerCase());
      s = startDrawing(s, now);
      expect(s.endsAt).toBe(now + COUNTDOWN_MS + ROUND_MS);
      const others = [0, 1, 2, 3].filter((p) => p !== s.drawer);
      if (rounds % 3 === 2) {
        // Nobody gets it: the 60-second timer ends the round.
        s = guess(s, others[0]!, 'zzz', now + 5000).state;
        s = tick(s, now + COUNTDOWN_MS + ROUND_MS);
        expect(s.ended).toBe('time');
      } else {
        // Shouted answers in different cases and plurals all count.
        // The first right answer (any case, or a plural) ends the round.
        const word = s.word;
        s = guess(s, others[0]!, 'zzz', now + 8000).state;
        s = guess(s, others[1]!, rounds % 2 ? word.toUpperCase() : `${word}s`, now + 12000).state;
        expect(s.ended).toBe('first-guess');
      }
      expect(s.phase).toBe('roundEnd');
      s = nextRound(s);
      now += COUNTDOWN_MS + ROUND_MS + 5000;
      rounds++;
    }
    expect(rounds).toBe(8);
    expect(s.scores.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(winners(s).length).toBeGreaterThanOrEqual(1);
  });
});

describe('Sketch It session rotation', () => {
  it('plays 20 rematches and skips in every round before repeating a prompt', () => {
    let history: string[] = [];
    const seen = new Set<string>();
    const rng = seededRng(808);
    const record = (word: string) => {
      const key = promptKey(word);
      expect(seen.has(key), word).toBe(false);
      seen.add(key);
    };
    for (let match = 0; match < 20; match++) {
      let game = createGame(4, everyday, rng, undefined, history);
      while (game.phase !== 'over') {
        record(game.word);
        game = skipWord(game);
        record(game.word);
        game = nextRound(giveUp(startDrawing(game, 0)));
      }
      history = issuedPrompts(game);
    }
    expect(seen.size).toBe(320);
  });

  it('keeps enough prompts to finish a tiny custom pack and then starts with the least recent word', () => {
    const words = ['Umbrella', 'Kite', 'Cake', 'Camera'];
    const rng = seededRng(29);
    let game = createGame(2, words, rng);
    const first = game.word;
    expect(canSkipWord(game)).toBe(false);
    expect(skipWord(game)).toBe(game);
    while (game.phase !== 'over') game = nextRound(giveUp(startDrawing(game, 0)));
    expect(createGame(2, words, rng, undefined, issuedPrompts(game)).word).toBe(first);
  });
});

describe('Sketch It difficulty and rounds', () => {
  it('two players default to 12 rounds, more to 15, and words climb from easy to hard', async () => {
    const { createGame, defaultRounds, targetTier, nextRound } = await import('../src/games/sketch/rules');
    const { wordsFor, tierOf } = await import('../src/games/sketch/words');
    expect(defaultRounds(2)).toBe(12);
    expect(defaultRounds(3)).toBe(15);
    expect(targetTier(1, 12)).toBe(1);
    expect(targetTier(6, 12)).toBe(2);
    expect(targetTier(12, 12)).toBe(3);
    expect(targetTier(12, 12, 2)).toBe(2);
    let s = createGame(2, wordsFor('everyday'), () => 0.5, undefined, [], 10);
    expect(s.totalRounds).toBe(10);
    expect(tierOf(s.word)).toBe(1);
    const tiers: number[] = [tierOf(s.word)];
    while (s.round < s.totalRounds) {
      // Someone guesses every round, so nothing eases off.
      s = nextRound({ ...s, phase: 'roundEnd', correct: [{ seat: 1, at: 0, points: 10 }] });
      tiers.push(tierOf(s.word));
    }
    expect(tiers[0]).toBe(1);
    expect(tiers[tiers.length - 1]).toBe(3);
  });

  it('two misses in a row ease the next word down a step', async () => {
    const { createGame, nextRound } = await import('../src/games/sketch/rules');
    const { wordsFor, tierOf } = await import('../src/games/sketch/words');
    let s = createGame(2, wordsFor('everyday'), () => 0.5, undefined, [], 10);
    for (let i = 0; i < 7; i++) s = nextRound({ ...s, phase: 'roundEnd', correct: [{ seat: 1, at: 0, points: 10 }] });
    expect(tierOf(s.word)).toBe(3);
    s = nextRound({ ...s, phase: 'roundEnd', correct: [] });
    s = nextRound({ ...s, phase: 'roundEnd', correct: [] });
    expect(s.misses).toBe(2);
    expect(tierOf(s.word)).toBe(2);
  });

  it('keeps themed packs crisp (1-2 words) and starts early rounds on easy drawings', async () => {
    const { createGame } = await import('../src/games/sketch/rules');
    const { wordsFor, tierOf } = await import('../src/games/sketch/words');
    for (const bad of ['picnic pavilion', 'grocery delivery tote', 'coffee pod machine', 'coffee pod', 'e-bike charger', 'Washington Monument', 'Lincoln Memorial']) {
      expect(mix).not.toContain(bad);
    }
    for (const packId of ['cookout', 'modern', '90s', 'landmarks', 'holidays', 'logos', SHARED_MOMENTS_ID]) {
      const words = wordsFor(packId);
      expect(words.filter((w) => w.trim().split(/\s+/).length >= 3), packId).toEqual([]);
      const game = createGame(2, words, seededRng(42), undefined, [], 10, 100);
      expect(tierOf(game.word), `${packId} starter "${game.word}"`).toBe(1);
    }
  });
});
