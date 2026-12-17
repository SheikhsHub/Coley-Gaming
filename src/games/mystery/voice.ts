/**
 * Re-engineered Murder Mystery narrator engine.
 *
 * Replaces raw single-utterance Web Speech (which defaults to compact robotic
 * system voices and flat monotone delivery) with:
 * 1. Quality-ranked selection prioritizing Neural, Natural, Premium, and
 *    Enhanced voices while filtering out novelty/robotic synthesizers.
 * 2. Clause-by-clause dramatic storytelling pacing with natural breath pauses
 *    between sentences, colons, dashes, and questions.
 */

export interface SpeechClause {
  text: string;
  pauseAfterMs: number;
  rate: number;
  pitch: number;
}

const ROBOTIC_VOICE_RE =
  /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|compact|deranged|espeak|fred|good news|hysterical|jester|junior|kathy|organ|ralph|superstar|trinoids|whisper|wobble|zarvox)\b/i;

const PREMIUM_RE = /\b(premium|natural|neural|online|enhanced|siri)\b/i;
const WARM_STORYTELLER_RE =
  /\b(ava|zoe|evan|daniel|serena|arthur|martha|nicky|aaron|aria|guy|jenny|davis|steffan|brian|emma|amy|oliver|moira|karen|tessa|samantha|google uk english)\b/i;

/** Scores a SpeechSynthesisVoice for warm, natural English storytelling. */
export function scoreVoice(voice: Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService'>): number {
  const lang = (voice.lang ?? '').toLowerCase();
  if (!lang.startsWith('en')) return -100;
  const name = voice.name ?? '';
  if (ROBOTIC_VOICE_RE.test(name)) return -50;

  let score = 10;
  if (PREMIUM_RE.test(name)) score += 60;
  if (/\bpremium\b/i.test(name)) score += 20;
  if (/\b(neural|natural)\b/i.test(name)) score += 18;
  if (/\benhanced\b/i.test(name)) score += 15;
  if (WARM_STORYTELLER_RE.test(name)) score += 25;
  if (lang === 'en-us' || lang === 'en-gb') score += 8;
  // Remote neural/cloud voices on Chrome/Edge often sound markedly more natural than basic local TTS.
  if (!voice.localService && /google|microsoft|natural|neural/i.test(name)) score += 12;
  return score;
}

/** Returns English voices sorted best-first, dropping robotic novelty voices. */
export function rankNarratorVoices(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return [...voices]
    .filter((v) => scoreVoice(v) > 0)
    .sort((a, b) => scoreVoice(b) - scoreVoice(a) || a.name.localeCompare(b.name));
}

export function formatVoiceLabel(voice: Pick<SpeechSynthesisVoice, 'name' | 'lang'>): string {
  const clean = voice.name
    .replace(/^Microsoft\s+/i, '')
    .replace(/^Google\s+/i, '')
    .replace(/\s+Online\s+\(Natural\)/i, ' · Natural')
    .replace(/\s+\(Enhanced\)/i, ' · Enhanced')
    .replace(/\s+\(Premium\)/i, ' · Premium')
    .replace(/\s+-\s+English.*$/i, '')
    .trim();
  return clean || voice.name;
}

/**
 * Splits narration text into natural spoken clauses with human breathing pauses
 * and gentle noir storytelling inflection.
 */
export function splitSpeechClauses(raw: string): SpeechClause[] {
  const guarded = raw.replace(/\b(Mr|Mrs|Ms|Dr|St|Jr|Sr)\./g, '$1\u2024').trim();
  if (!guarded) return [];

  // Break at sentence boundaries first, then long colon/em-dash beats.
  const sentences = (guarded.match(/[^.!?]+[.!?]+["”’]?\s*/g) ?? [guarded])
    .map((s) => s.trim().replace(/\u2024/g, '.'))
    .filter(Boolean);

  const clauses: SpeechClause[] = [];
  for (const sentence of sentences) {
    const parts = sentence
      .split(/(?<=[—:;])\s+/)
      .map((p) => p.trim())
      .filter(Boolean);

    parts.forEach((part, idx) => {
      const isLastPart = idx === parts.length - 1;
      const endsQuestion = /[?]["”’]?$/.test(part);
      const endsExclaim = /[!]["”’]?$/.test(part);
      const endsBeat = /[—:;]$/.test(part);
      const shortDramatic = part.length <= 42;

      const pauseAfterMs = !isLastPart || endsBeat ? 230 : endsQuestion || endsExclaim ? 440 : 350;
      const rate = shortDramatic ? 0.91 : 0.95;
      const pitch = endsQuestion ? 1.03 : endsExclaim ? 1.01 : 0.97;

      clauses.push({ text: part, pauseAfterMs, rate, pitch });
    });
  }
  return clauses;
}

/** Starts a subtle, warm noir lounge pad via Web Audio API behind the narrator. */
export function startNoirAmbience(): () => void {
  if (typeof window === 'undefined') return () => {};
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => {};
  try {
    const ctx = new Ctx();
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(0.035, ctx.currentTime + 1.2);
    master.connect(ctx.destination);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, ctx.currentTime);
    filter.connect(master);

    // Warm minor-9th lounge chord (D3, F3, A3, E4)
    const freqs = [146.83, 174.61, 220.0, 329.63];
    const oscs = freqs.map((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, ctx.currentTime);
      osc.detune.setValueAtTime((idx - 1.5) * 4, ctx.currentTime);
      const g = ctx.createGain();
      g.gain.setValueAtTime(idx === 0 ? 0.5 : 0.22, ctx.currentTime);
      osc.connect(g);
      g.connect(filter);
      osc.start();
      return osc;
    });

    return () => {
      try {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), ctx.currentTime);
        master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
        window.setTimeout(() => {
          oscs.forEach((o) => {
            try { o.stop(); } catch { /* already stopped */ }
          });
          void ctx.close().catch(() => {});
        }, 380);
      } catch {
        /* ignore cleanup errors */
      }
    };
  } catch {
    return () => {};
  }
}

/**
 * Plays a sequence of natural clauses via SpeechSynthesis (with optional speed multiplier
 * and noir lounge ambience) and returns a cancel function.
 */
export function speakNaturally(
  text: string,
  voice: SpeechSynthesisVoice | null,
  onState?: (speaking: boolean) => void,
  options: { speed?: number; ambience?: boolean } = {},
): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return () => {};
  const synth = window.speechSynthesis;
  const clauses = splitSpeechClauses(text);
  if (!clauses.length) return () => {};

  const speed = options.speed ?? 1;
  let cancelled = false;
  let timer: number | null = null;
  const stopAmbience = options.ambience ? startNoirAmbience() : () => {};

  const stop = () => {
    cancelled = true;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    stopAmbience();
    synth.cancel();
    onState?.(false);
  };

  synth.cancel();
  onState?.(true);

  const run = (index: number) => {
    if (cancelled || index >= clauses.length) {
      if (!cancelled) {
        stopAmbience();
        onState?.(false);
      }
      return;
    }
    const clause = clauses[index]!;
    const utter = new SpeechSynthesisUtterance(clause.text);
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = 'en-US';
    }
    utter.rate = Math.max(0.6, Math.min(1.4, clause.rate * speed));
    utter.pitch = clause.pitch;
    utter.volume = 1;

    utter.onend = () => {
      if (cancelled) return;
      if (index + 1 >= clauses.length) {
        stopAmbience();
        onState?.(false);
        return;
      }
      timer = window.setTimeout(() => run(index + 1), Math.round(clause.pauseAfterMs / speed));
    };
    utter.onerror = () => {
      if (!cancelled) {
        stopAmbience();
        onState?.(false);
      }
    };
    synth.speak(utter);
  };

  run(0);
  return stop;
}
