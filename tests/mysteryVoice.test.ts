import { describe, expect, it } from 'vitest';
import { formatVoiceLabel, rankNarratorVoices, splitSpeechClauses } from '../src/games/mystery/voice';

const mockVoice = (name: string, lang = 'en-US', localService = true): SpeechSynthesisVoice =>
  ({ name, lang, localService, default: false, voiceURI: name } as SpeechSynthesisVoice);

describe('Murder Mystery natural narrator voice engine', () => {
  it('ranks enhanced/natural/premium English voices ahead of compact voices and filters robotic novelty voices', () => {
    const voices = [
      mockVoice('Fred', 'en-US'),
      mockVoice('Zarvox', 'en-US'),
      mockVoice('Albert', 'en-US'),
      mockVoice('Samantha (Compact)', 'en-US'),
      mockVoice('Samantha', 'en-US'),
      mockVoice('Ava (Premium)', 'en-US'),
      mockVoice('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false),
      mockVoice('Amélie', 'fr-FR'),
    ];
    const ranked = rankNarratorVoices(voices);
    const names = ranked.map((v) => v.name);
    expect(names[0]).toMatch(/Premium|Natural/);
    expect(names.slice(0, 2).sort()).toEqual([
      'Ava (Premium)',
      'Microsoft Aria Online (Natural) - English (United States)',
    ]);
    expect(names.some((n) => /Fred|Zarvox|Albert|Compact|Amélie/.test(n))).toBe(false);
    expect(formatVoiceLabel(mockVoice('Microsoft Aria Online (Natural) - English (United States)'))).toBe('Aria · Natural');
  });

  it('splits narration into dramatic storytelling clauses with breathing pauses and preserves titles like Mr. and Dr.', () => {
    const clauses = splitSpeechClauses('Friday night at Dr. Sullivan’s lounge: candles, a trumpet, and a blackout. Who turned out the lights?');
    expect(clauses.length).toBe(3);
    expect(clauses[0]!.text).toContain('Dr. Sullivan’s lounge:');
    expect(clauses[0]!.pauseAfterMs).toBeGreaterThanOrEqual(200);
    expect(clauses[2]!.text).toBe('Who turned out the lights?');
    expect(clauses[2]!.pitch).toBeGreaterThan(clauses[1]!.pitch);
  });
});
