/**
 * Sound effects synthesized with Web Audio: no audio files, nothing to license.
 *
 * Acoustic philosophy (inspired by luminous modern UI chimes):
 * - Warm pure harmonics (sine + soft overtone + slight chorus detune through a
 *   low-pass filter), velvet attack, and airy room-echo tail. Zero harsh square
 *   or sawtooth buzzes.
 * - One cohesive "All Here" acoustic halo reserved for wins & milestones, paired
 *   with distinct tactile foley and musical voices for each of the 10 flagship games.
 * - Mute choice persists on this device.
 */

import { ALL_GAMES } from '../games/catalog';

export type SoundName = 'move' | 'capture' | 'explosion' | 'win' | 'timeout' | 'good' | 'close' | 'wrong' | 'surprise' | 'promotion';
export type UiSoundName = 'folder' | 'tap' | 'ready' | 'enter';

type SoundTheme = 'board' | 'cards' | 'dice' | 'brain' | 'expression' | 'experienced';
const SOUND_OF: Partial<Record<string, SoundTheme>> = { trivia: 'brain' };
const themeOf = (id?: string): SoundTheme | undefined => {
  const game = ALL_GAMES.find((g) => g.id === id);
  if (!game) return undefined;
  if (game.id === 'chess' || game.id === 'spades') return 'experienced';
  return SOUND_OF[game.category] ?? (game.category as SoundTheme);
};

const MUTE_KEY = 'gamenight.muted';
let ctx: AudioContext | null = null;
let audioUnlocked = false;

export function isMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* storage unavailable: mute still applies for this page */
  }
  mutedNow = muted;
}

let mutedNow = typeof localStorage === 'undefined' ? false : isMuted();

/** One master bus: a gentle low-pass warmth filter, compressor, and make-up gain. */
let bus: { ctx: AudioContext; node: AudioNode } | null = null;
function out(a: AudioContext): AudioNode {
  if (bus?.ctx !== a) {
    const warmth = a.createBiquadFilter();
    warmth.type = 'lowpass';
    warmth.frequency.value = 6400;
    warmth.Q.value = 0.5;
    const comp = a.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 14;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    const gain = a.createGain();
    gain.gain.value = 1.45;
    warmth.connect(comp).connect(gain).connect(a.destination);
    bus = { ctx: a, node: warmth };
  }
  return bus.node;
}

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  // A closed context (iOS can do this after a long background) is dead for good: build a new one.
  if (ctx && ctx.state === 'closed') {
    ctx = null;
    bus = null;
  }
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    // iOS "interrupts" the context for calls, Siri, the silent switch and app switches. Bring it
    // back as soon as it is allowed instead of waiting for the next sound to find it asleep.
    ctx.addEventListener('statechange', () => {
      if (ctx && ctx.state !== 'running' && ctx.state !== 'closed' && typeof document !== 'undefined' && !document.hidden) void ctx.resume().catch(() => {});
    });
  }
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  return ctx;
}

/** Wakes the audio context from a user gesture, a page show or a return to the app. Safe to call often. */
export function wakeSound(): void {
  if (mutedNow) return;
  const a = audio();
  if (!a) return;
  // A context that fell asleep needs the silent-buffer kick again, from inside this gesture.
  if (a.state !== 'running') audioUnlocked = false;
  primeSound();
}

let keepAliveInstalled = false;

/**
 * Keeps sound alive on iOS: the context is resumed on every touch or key press (iOS only allows
 * resuming inside a gesture), and again when the app comes back to the front.
 */
export function installSoundKeepAlive(): () => void {
  if (keepAliveInstalled || typeof document === 'undefined') return () => {};
  keepAliveInstalled = true;
  const wake = () => wakeSound();
  const opts = { passive: true, capture: true } as const;
  const events = ['touchend', 'pointerup', 'click', 'keydown'] as const;
  for (const e of events) document.addEventListener(e, wake, opts);
  const onShow = () => {
    if (!document.hidden) wakeSound();
  };
  document.addEventListener('visibilitychange', onShow);
  window.addEventListener('pageshow', onShow);
  window.addEventListener('focus', onShow);
  return () => {
    keepAliveInstalled = false;
    for (const e of events) document.removeEventListener(e, wake, opts);
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('pageshow', onShow);
    window.removeEventListener('focus', onShow);
  };
}

/**
 * Runs a sound only once the context is really running. A sound scheduled on a sleeping context
 * piles up and bursts out together later (the "cutting in and out"); here it waits for the resume,
 * and is dropped if it would arrive late.
 */
function whenRunning<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  return (...args: A) => {
    if (mutedNow) return;
    const a = audio();
    if (!a) return;
    if (a.state === 'running') {
      fn(...args);
      return;
    }
    const asked = typeof performance !== 'undefined' ? performance.now() : 0;
    a.resume()
      .then(() => {
        const waited = (typeof performance !== 'undefined' ? performance.now() : 0) - asked;
        if (a.state === 'running' && waited < 500) fn(...args);
      })
      .catch(() => {});
  };
}

function tone(
  a: AudioContext,
  freq: number,
  start: number,
  dur: number,
  type: OscillatorType,
  peak = 0.18,
  attack = 0.008,
  slideTo?: number,
): void {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain).connect(out(a));
  osc.start(start);
  osc.stop(start + dur + 0.03);
}

/**
 * Antigravity-inspired crystalline bell tone:
 * pure sine fundamental + gentle twin chorus (+3.5 cents) + warm harmonic bloom + soft room echo.
 */
function bell(
  a: AudioContext,
  freq: number,
  start: number,
  dur = 0.45,
  peak = 0.16,
  opts?: { shimmer?: boolean; echo?: boolean; harmonic?: number; cutoff?: number },
): void {
  const filter = a.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(opts?.cutoff ?? 3600, start);
  filter.frequency.exponentialRampToValueAtTime(1200, start + dur);
  filter.connect(out(a));

  const playVoice = (f: number, t: number, d: number, p: number, atk = 0.007) => {
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, p), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(g).connect(filter);
    osc.start(t);
    osc.stop(t + d + 0.03);
  };

  // Fundamental + velvety twin detune for airy width.
  playVoice(freq, start, dur, peak, 0.006);
  playVoice(freq * 1.002, start, dur * 0.92, peak * 0.36, 0.009);
  // Gentle upper harmonic (octave by default) that decays faster than the root.
  playVoice(freq * (opts?.harmonic ?? 2), start, dur * 0.55, peak * 0.24, 0.005);
  if (opts?.shimmer) {
    playVoice(freq * 3, start + 0.015, dur * 0.42, peak * 0.09, 0.008);
  }
  if (opts?.echo !== false) {
    // Soft room reflection ~105ms later.
    playVoice(freq, start + 0.105, dur * 0.72, peak * 0.2, 0.014);
  }
}

/** Warm wooden marimba / kalimba strike: woody fundamental + crisp 4x mallet overtone. */
function marimba(a: AudioContext, freq: number, start: number, dur = 0.22, peak = 0.17): void {
  tone(a, freq, start, dur, 'sine', peak, 0.004);
  tone(a, freq * 4, start, Math.min(0.045, dur * 0.25), 'sine', peak * 0.22, 0.002);
  tone(a, freq * 2, start, dur * 0.45, 'triangle', peak * 0.12, 0.005);
}

/** Velvety noir Rhodes / muted parlor tone for Double Take, Spades, and Murder Mystery. */
function rhodes(a: AudioContext, freq: number, start: number, dur = 0.38, peak = 0.14): void {
  tone(a, freq, start, dur, 'sine', peak, 0.01);
  tone(a, freq * 1.0025, start, dur * 0.95, 'sine', peak * 0.35, 0.014);
  tone(a, freq * 3, start, dur * 0.28, 'sine', peak * 0.12, 0.005);
}

/** Filtered noise burst for tactile physical foley (cards, bone clacks, ceramic, chalk, paper). */
function foley(
  a: AudioContext,
  start: number,
  dur: number,
  centerHz: number,
  q = 2,
  peak = 0.22,
  filterType: BiquadFilterType = 'bandpass',
  endHz?: number,
): void {
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buffer = a.createBuffer(1, len, a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2.2;
  const src = a.createBufferSource();
  const filter = a.createBiquadFilter();
  const gain = a.createGain();
  filter.type = filterType;
  filter.frequency.setValueAtTime(centerHz, start);
  if (endHz) filter.frequency.exponentialRampToValueAtTime(endHz, start + dur);
  filter.Q.value = q;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + Math.min(0.004, dur * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  src.buffer = buffer;
  src.connect(filter).connect(gain).connect(out(a));
  src.start(start);
}

/**
 * The All Here signature halo (Antigravity-inspired):
 * a luminous rising perfect fifth + warm add9 bloom in pure velvety glass-bell voices.
 * Reserved for wins, milestones, and room-ready so it stays special.
 */
function allHereHalo(a: AudioContext, t: number, full: boolean): void {
  // D5 -> A5 -> E6 (airy open fifth + ninth — calm, luminous, zero harshness)
  bell(a, 587.33, t, full ? 0.65 : 0.42, 0.16, { echo: false, cutoff: 3400 });
  bell(a, 880.0, t + 0.095, full ? 0.78 : 0.52, 0.17, { shimmer: true, cutoff: 4000 });
  if (full) {
    bell(a, 1174.66, t + 0.2, 0.95, 0.16, { shimmer: true, cutoff: 4400 });
    bell(a, 1318.51, t + 0.3, 1.05, 0.12, { shimmer: true, cutoff: 4600 });
    // Warm supportive major-9 pad underneath.
    rhodes(a, 293.66, t + 0.18, 1.1, 0.11); // D4
    rhodes(a, 369.99, t + 0.22, 1.05, 0.09); // F#4
    rhodes(a, 440.0, t + 0.26, 1.0, 0.09); // A4
  }
}

/** Per-game signature voices for the 10 flagship games. Returns true if handled. */
function playFlagship(a: AudioContext, t: number, name: SoundName, gameId?: string): boolean {
  switch (gameId) {
    case 'redherring': {
      // Double Take — Noir glass & felt on a dark table (Dm9 / velvet bell).
      if (name === 'move') {
        foley(a, t, 0.032, 950, 1.6, 0.1, 'lowpass');
        tone(a, 310, t, 0.048, 'sine', 0.075, 0.004, 210);
        return true;
      }
      if (name === 'good') {
        // Velvety Dm9 resolving bloom: D5 -> F5 -> A5 -> E6
        rhodes(a, 587.33, t, 0.38, 0.12);
        bell(a, 698.46, t + 0.075, 0.42, 0.13, { echo: false });
        bell(a, 880.0, t + 0.15, 0.58, 0.16, { shimmer: true });
        return true;
      }
      if (name === 'close') {
        // Gentle intrigued rising 2nd (one away / flip revealed!)
        bell(a, 523.25, t, 0.26, 0.12, { echo: false });
        bell(a, 587.33, t + 0.085, 0.36, 0.13);
        return true;
      }
      if (name === 'wrong') {
        // Soft low felt-and-glass thud (never jarring)
        tone(a, 165, t, 0.19, 'sine', 0.15, 0.006, 78);
        foley(a, t, 0.06, 420, 1.2, 0.09, 'lowpass');
        return true;
      }
      if (name === 'surprise') {
        // Caught by the Double Take decoy: intriguing low swell + minor drop
        tone(a, 196, t, 0.24, 'sine', 0.16, 0.008, 92);
        rhodes(a, 349.23, t + 0.05, 0.28, 0.1);
        rhodes(a, 329.63, t + 0.14, 0.34, 0.11);
        return true;
      }
      return false;
    }

    case 'crosswords': {
      // Crosswise — Crisp key/pen tick + signature Antigravity-inspired 2-note fifth!
      if (name === 'move') {
        foley(a, t, 0.022, 2400, 2.2, 0.12);
        marimba(a, 620, t, 0.045, 0.06);
        return true;
      }
      if (name === 'good' || name === 'capture') {
        // Clean luminous two-note fifth (D5 -> A5) with airy room bloom
        bell(a, 587.33, t, 0.36, 0.15, { echo: false });
        bell(a, 880.0, t + 0.09, 0.56, 0.17, { shimmer: true });
        return true;
      }
      if (name === 'wrong' || name === 'timeout') {
        marimba(a, 246.94, t, 0.13, 0.1);
        marimba(a, 207.65, t + 0.085, 0.18, 0.1);
        return true;
      }
      return false;
    }

    case 'settable': {
      // Set the Table (Dine-in Dash) — Ceramic plate clink & brass kitchen service bell!
      if (name === 'move') {
        foley(a, t, 0.026, 3200, 4.5, 0.12);
        tone(a, 1480, t, 0.065, 'sine', 0.055, 0.003);
        tone(a, 240, t, 0.07, 'sine', 0.065, 0.008);
        return true;
      }
      if (name === 'capture') {
        // Ceramic match clink
        foley(a, t, 0.03, 3400, 5, 0.14);
        bell(a, 987.77, t, 0.22, 0.12, { echo: false, harmonic: 2.5 });
        bell(a, 1318.51, t + 0.05, 0.3, 0.12, { harmonic: 2 });
        return true;
      }
      if (name === 'good') {
        // Bright brass kitchen service-bell ping!
        bell(a, 1567.98, t, 0.62, 0.15, { shimmer: true, harmonic: 2.02, cutoff: 5200 });
        bell(a, 1046.5, t + 0.02, 0.45, 0.09, { echo: false });
        return true;
      }
      if (name === 'timeout') {
        tone(a, 330, t, 0.16, 'sine', 0.1, 0.01, 220);
        tone(a, 220, t + 0.14, 0.24, 'triangle', 0.09, 0.012);
        return true;
      }
      return false;
    }

    case 'clockclash': {
      // Clock Clash — Mechanical chess-clock plunger + crisp wooden clock ticks!
      if (name === 'move') {
        foley(a, t, 0.018, 1700, 2.5, 0.2);
        tone(a, 360, t, 0.04, 'triangle', 0.11, 0.002, 180);
        return true;
      }
      if (name === 'good' || name === 'capture') {
        // Punchy clock-pass click + rising bright double bell
        foley(a, t, 0.016, 1900, 2.6, 0.16);
        bell(a, 659.25, t + 0.01, 0.26, 0.14, { echo: false });
        bell(a, 987.77, t + 0.08, 0.42, 0.16, { shimmer: true });
        return true;
      }
      if (name === 'wrong' || name === 'timeout') {
        foley(a, t, 0.03, 900, 1.5, 0.14);
        marimba(a, 220, t, 0.15, 0.12);
        marimba(a, 164.81, t + 0.1, 0.22, 0.12);
        return true;
      }
      return false;
    }

    case 'spades': {
      // Spades — Card snap flick, resonant table slap on cut, warm soulful Rhodes chord!
      if (name === 'move') {
        // Crisp card flick
        foley(a, t, 0.042, 2100, 1.4, 0.22, 'bandpass', 900);
        tone(a, 195, t + 0.006, 0.055, 'sine', 0.07, 0.004, 130);
        return true;
      }
      if (name === 'capture') {
        // Slamming a Spade / Big Joker on the table
        foley(a, t, 0.055, 1600, 1.2, 0.26, 'bandpass', 550);
        tone(a, 118, t, 0.14, 'sine', 0.22, 0.003, 56);
        rhodes(a, 293.66, t + 0.03, 0.22, 0.1);
        return true;
      }
      if (name === 'good') {
        // Warm soulful major-7 Rhodes chord for taking a book/bid
        rhodes(a, 349.23, t, 0.44, 0.12); // F4
        rhodes(a, 440.0, t + 0.045, 0.44, 0.12); // A4
        rhodes(a, 523.25, t + 0.09, 0.5, 0.13); // C5
        bell(a, 659.25, t + 0.13, 0.54, 0.11); // E5
        return true;
      }
      if (name === 'wrong' || name === 'timeout') {
        rhodes(a, 220, t, 0.2, 0.12);
        rhodes(a, 196, t + 0.11, 0.26, 0.11);
        return true;
      }
      return false;
    }

    case 'dominoes': {
      // Dominoes — Authentic ivory/bone double clack & heavy wooden table slam!
      if (name === 'move') {
        // Two crisp ivory bone impulses 5ms apart + wooden table body
        foley(a, t, 0.016, 2800, 4.2, 0.26);
        foley(a, t + 0.006, 0.02, 3900, 4.8, 0.18);
        tone(a, 240, t, 0.05, 'sine', 0.12, 0.002, 130);
        return true;
      }
      if (name === 'capture' || name === 'good') {
        // Heavy table slam ("Domino!" / Slammer)
        foley(a, t, 0.024, 2400, 3.2, 0.34);
        foley(a, t + 0.008, 0.03, 3600, 4.0, 0.22);
        tone(a, 96, t, 0.18, 'sine', 0.28, 0.002, 46);
        marimba(a, 523.25, t + 0.05, 0.24, 0.12);
        marimba(a, 783.99, t + 0.12, 0.32, 0.13);
        return true;
      }
      if (name === 'wrong' || name === 'timeout') {
        foley(a, t, 0.022, 1200, 2.5, 0.16);
        tone(a, 160, t, 0.14, 'sine', 0.12, 0.005, 110);
        return true;
      }
      return false;
    }

    case 'ludi': {
      // Ludi — Dice-cup rattle, wooden marimba token hop, cheeky send-home pop!
      if (name === 'move') {
        // Bouncy wooden token hop + light rattle tap
        foley(a, t, 0.018, 2200, 3.0, 0.11);
        marimba(a, 440, t, 0.1, 0.12);
        marimba(a, 587.33, t + 0.045, 0.12, 0.11);
        return true;
      }
      if (name === 'capture') {
        // Sending an opponent back to their yard: cheeky descending slide + pop!
        tone(a, 620, t, 0.16, 'sine', 0.15, 0.005, 220);
        foley(a, t + 0.12, 0.03, 1800, 2.2, 0.18);
        marimba(a, 392, t + 0.14, 0.18, 0.14);
        return true;
      }
      if (name === 'good') {
        // Rolled a 6 / token reached Home: playful rising marimba triad
        marimba(a, 523.25, t, 0.16, 0.15);
        marimba(a, 659.25, t + 0.07, 0.18, 0.15);
        bell(a, 783.99, t + 0.14, 0.44, 0.15, { shimmer: true });
        return true;
      }
      return false;
    }

    case 'sketch': {
      // Sketch It — Soft marker whisper, kalimba pluck, luminous studio sparkle!
      if (name === 'move') {
        foley(a, t, 0.055, 2800, 1.1, 0.1, 'bandpass', 1600);
        marimba(a, 587.33, t + 0.01, 0.09, 0.08);
        return true;
      }
      if (name === 'capture' || name === 'good') {
        // Playful kalimba + bright Antigravity-style studio sparkle!
        marimba(a, 659.25, t, 0.14, 0.13);
        bell(a, 783.99, t + 0.06, 0.36, 0.15, { echo: false });
        bell(a, 1174.66, t + 0.13, 0.56, 0.16, { shimmer: true });
        return true;
      }
      if (name === 'timeout') {
        marimba(a, 392, t, 0.14, 0.11);
        marimba(a, 293.66, t + 0.11, 0.22, 0.11);
        return true;
      }
      return false;
    }

    case 'imposter': {
      // Imposter — Subtle felt pulse, hushed breathy swell & dramatic 2-tone reveal sting!
      if (name === 'move') {
        tone(a, 140, t, 0.09, 'sine', 0.1, 0.012, 108);
        return true;
      }
      if (name === 'surprise' || name === 'capture') {
        // Hushed breathy swell into crisp 2-tone mystery sting
        foley(a, t, 0.14, 1100, 1.0, 0.08, 'lowpass', 2200);
        rhodes(a, 329.63, t + 0.05, 0.3, 0.13);
        bell(a, 466.16, t + 0.16, 0.52, 0.14, { cutoff: 2600 });
        return true;
      }
      if (name === 'good') {
        // Imposter caught: resolving crisp glass chord
        bell(a, 523.25, t, 0.38, 0.14, { echo: false });
        bell(a, 783.99, t + 0.09, 0.52, 0.16, { shimmer: true });
        return true;
      }
      return false;
    }

    case 'mystery': {
      // Murder Mystery — Soft envelope/paper rustle, muted parlor piano & suspenseful chord!
      if (name === 'move') {
        foley(a, t, 0.075, 1900, 0.9, 0.11, 'bandpass', 1200);
        rhodes(a, 392, t + 0.015, 0.14, 0.07);
        return true;
      }
      if (name === 'good' || name === 'capture') {
        // Warm muted parlor piano deduction interval
        rhodes(a, 440.0, t, 0.36, 0.12);
        rhodes(a, 554.37, t + 0.09, 0.42, 0.12);
        bell(a, 659.25, t + 0.18, 0.55, 0.14);
        return true;
      }
      if (name === 'surprise' || name === 'wrong') {
        // Deep parlor minor suspense chord
        rhodes(a, 220.0, t, 0.48, 0.13);
        rhodes(a, 261.63, t + 0.06, 0.46, 0.11);
        rhodes(a, 311.13, t + 0.12, 0.5, 0.11);
        return true;
      }
      return false;
    }

    case 'chess': {
      // Chess — Smooth, low-treble weighted Staunton wood & brass chronometer (elegant, zero harshness).
      if (name === 'move') {
        foley(a, t, 0.024, 720, 2.2, 0.14, 'lowpass');
        tone(a, 178, t, 0.068, 'sine', 0.16, 0.003, 96);
        tone(a, 294, t + 0.005, 0.044, 'sine', 0.055, 0.003);
        return true;
      }
      if (name === 'capture') {
        foley(a, t, 0.02, 880, 2.1, 0.13, 'bandpass', 580);
        marimba(a, 220, t, 0.12, 0.105);
        foley(a, t + 0.028, 0.028, 660, 2.0, 0.15, 'lowpass');
        tone(a, 156, t + 0.028, 0.095, 'sine', 0.18, 0.003, 84);
        return true;
      }
      if (name === 'close') {
        // Mechanical brass-and-walnut chess clock plunger tap
        foley(a, t, 0.016, 1020, 2.6, 0.13, 'bandpass', 720);
        bell(a, 523.25, t + 0.008, 0.19, 0.088, { echo: false, cutoff: 1700, harmonic: 1.5 });
        tone(a, 261.63, t + 0.018, 0.088, 'sine', 0.09, 0.004, 196);
        return true;
      }
      if (name === 'good') {
        // Check / promotion: calm regal Em9 parlor bloom
        rhodes(a, 329.63, t, 0.34, 0.105);
        bell(a, 493.88, t + 0.055, 0.38, 0.095, { echo: false, cutoff: 1800 });
        bell(a, 659.25, t + 0.11, 0.46, 0.088, { cutoff: 2000 });
        return true;
      }
      if (name === 'wrong') {
        // Time running low: warm damped double timepiece pendulum (under 900 Hz, smooth & non-fatiguing)
        foley(a, t, 0.015, 620, 2.4, 0.075, 'lowpass');
        tone(a, 196.0, t, 0.085, 'sine', 0.11, 0.005, 146.83);
        tone(a, 174.61, t + 0.13, 0.11, 'sine', 0.095, 0.005, 130.81);
        return true;
      }
      if (name === 'timeout') {
        // Clock flag fallen: smooth downward walnut parlor cadence
        rhodes(a, 329.63, t, 0.42, 0.11);
        rhodes(a, 246.94, t + 0.14, 0.54, 0.105);
        bell(a, 196.0, t + 0.28, 0.72, 0.098, { echo: false, cutoff: 1450 });
        return true;
      }
      return false;
    }

    default:
      return false;
  }
}

/** Four rising horn calls, then a held major chord with a bright bell on top. About a second long. */
function royalFanfare(a: AudioContext, t: number): void {
  const calls: [number, number][] = [[392.0, 0], [523.25, 0.1], [659.25, 0.2], [783.99, 0.3]];
  for (const [f, d] of calls) {
    tone(a, f, t + d, 0.16, 'triangle', 0.15, 0.012);
    tone(a, f * 2, t + d, 0.12, 'sine', 0.05, 0.01);
  }
  for (const f of [523.25, 659.25, 783.99]) {
    tone(a, f, t + 0.42, 0.62, 'triangle', 0.1, 0.03);
    tone(a, f / 2, t + 0.42, 0.62, 'sine', 0.06, 0.03);
  }
  bell(a, 1046.5, t + 0.42, 0.9, 0.17, { shimmer: true, cutoff: 5200 });
  bell(a, 1567.98, t + 0.52, 0.8, 0.1, { shimmer: true, cutoff: 5200 });
}

function playNow(name: SoundName, gameId?: string): void {
  if (mutedNow) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime;

  // Match wins always carry the luminous All Here halo so every victory feels unified.
  if (name === 'win') {
    allHereHalo(a, t, true);
    return;
  }

  // A pawn becomes a queen: a short royal brass fanfare that is the same in every game.
  if (name === 'promotion') {
    royalFanfare(a, t);
    return;
  }

  // Flagship games get their own tailored acoustic instrument & foley.
  if (playFlagship(a, t, name, gameId)) return;

  // Clean, warm category fallbacks for vaulted/archived games (still zero harsh waves).
  const theme = themeOf(gameId);
  switch (name) {
    case 'move':
      if (theme === 'board' || theme === 'experienced') {
        marimba(a, 210, t, 0.1, 0.11);
      } else if (theme === 'cards') {
        foley(a, t, 0.036, 2000, 1.5, 0.18);
      } else if (theme === 'dice') {
        foley(a, t, 0.02, 2400, 3.2, 0.18);
        marimba(a, 290, t, 0.08, 0.09);
      } else {
        marimba(a, 460, t, 0.085, 0.09);
      }
      break;
    case 'capture':
      if (theme === 'board' || theme === 'experienced') {
        marimba(a, 196, t, 0.16, 0.14);
        marimba(a, 294, t + 0.055, 0.18, 0.11);
      } else {
        bell(a, 440, t, 0.22, 0.12, { echo: false });
        bell(a, 587.33, t + 0.07, 0.28, 0.12);
      }
      break;
    case 'explosion':
      foley(a, t, 0.55, 900, 0.8, 0.38, 'lowpass', 95);
      tone(a, 78, t, 0.45, 'sine', 0.34, 0.006, 42);
      break;
    case 'good':
      allHereHalo(a, t, false);
      break;
    case 'close':
      bell(a, 440, t, 0.2, 0.11, { echo: false });
      bell(a, 493.88, t + 0.085, 0.28, 0.11);
      break;
    case 'wrong':
      rhodes(a, 246.94, t, 0.15, 0.1);
      rhodes(a, 196.0, t + 0.09, 0.2, 0.1);
      break;
    case 'surprise':
      tone(a, 165, t, 0.22, 'sine', 0.12, 0.01, 110);
      rhodes(a, 311.13, t + 0.06, 0.24, 0.1);
      rhodes(a, 277.18, t + 0.13, 0.28, 0.1);
      break;
    case 'timeout':
      rhodes(a, 220, t, 0.16, 0.1);
      rhodes(a, 164.81, t + 0.12, 0.26, 0.1);
      break;
  }
}

/** Soft cosine-windowed breeze swell — a literal breath of fresh air with zero click. */
function airSwell(a: AudioContext, start: number, dur = 0.42, peak = 0.024): void {
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buffer = a.createBuffer(1, len, a.sampleRate);
  const data = buffer.getChannelData(0);
  // Smooth bell-shaped envelope (sin^1.6) so air fades in and out seamlessly.
  for (let i = 0; i < len; i++) {
    const env = Math.sin((Math.PI * i) / len) ** 1.6;
    data[i] = (Math.random() * 2 - 1) * env;
  }
  const src = a.createBufferSource();
  const filter = a.createBiquadFilter();
  const gain = a.createGain();
  filter.type = 'bandpass';
  filter.Q.value = 0.75;
  filter.frequency.setValueAtTime(520, start);
  filter.frequency.exponentialRampToValueAtTime(1900, start + dur * 0.72);
  filter.frequency.exponentialRampToValueAtTime(1100, start + dur);
  gain.gain.setValueAtTime(peak, start);
  src.buffer = buffer;
  src.connect(filter).connect(gain).connect(out(a));
  src.start(start);
}

/** Velvety slow-attack open-air harmonic note for relaxing game entry blooms. */
function silkNote(
  a: AudioContext,
  freq: number,
  start: number,
  dur = 0.9,
  peak = 0.11,
  cutoff = 2700,
): void {
  const filter = a.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, start);
  filter.frequency.exponentialRampToValueAtTime(920, start + dur);
  filter.connect(out(a));

  const voice = (f: number, t: number, d: number, p: number, atk: number) => {
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, p), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(g).connect(filter);
    osc.start(t);
    osc.stop(t + d + 0.04);
  };

  voice(freq, start, dur, peak, 0.028);
  voice(freq * 1.0022, start + 0.004, dur * 0.96, peak * 0.34, 0.036);
  voice(freq * 2, start + 0.006, dur * 0.48, peak * 0.13, 0.022);
  // Soft open-room reflection.
  voice(freq, start + 0.13, dur * 0.7, peak * 0.16, 0.034);
}

/**
 * Relaxing, smooth "breath of fresh air" entry bloom played when stepping into a game.
 * Each flagship game has its own serene chord color, contour, and whisper-soft texture
 * while sharing one cohesive airy All Here acoustic feel.
 */
function playEntryNow(gameId?: string): void {
  if (mutedNow || (typeof document !== 'undefined' && document.hidden)) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime;

  airSwell(a, t, 0.44, 0.024);

  switch (gameId) {
    case 'sketch': {
      // Sunlit morning Fmaj9 + whisper-soft pencil/paper breeze.
      foley(a, t + 0.02, 0.09, 2100, 1.4, 0.028, 'bandpass', 1400);
      silkNote(a, 349.23, t, 1.08, 0.085, 2200);       // F4
      silkNote(a, 523.25, t + 0.055, 0.98, 0.095, 2500); // C5
      silkNote(a, 783.99, t + 0.155, 0.94, 0.105, 2850); // G5
      silkNote(a, 880.0, t + 0.265, 1.02, 0.088, 3000);  // A5
      return;
    }
    case 'redherring': {
      // Double Take — cool twilight glass Ebmaj9 velvet bloom.
      silkNote(a, 311.13, t, 1.12, 0.085, 2000);        // Eb4
      silkNote(a, 466.16, t + 0.065, 1.0, 0.092, 2350); // Bb4
      silkNote(a, 698.46, t + 0.17, 0.96, 0.102, 2700); // F5
      silkNote(a, 783.99, t + 0.28, 1.05, 0.086, 2850); // G5
      return;
    }
    case 'crosswords': {
      // Crosswise — crisp bright morning Gmaj9 fifth shimmer.
      silkNote(a, 392.0, t, 1.02, 0.08, 2400);          // G4
      silkNote(a, 587.33, t + 0.05, 0.94, 0.092, 2750); // D5
      silkNote(a, 880.0, t + 0.14, 0.92, 0.098, 3100);  // A5
      silkNote(a, 987.77, t + 0.24, 1.0, 0.082, 3200);  // B5
      return;
    }
    case 'settable': {
      // Set the Table — warm welcoming Cmaj9 ceramic-bell breeze.
      silkNote(a, 261.63, t, 1.12, 0.09, 2100);         // C4
      silkNote(a, 392.0, t + 0.06, 1.0, 0.092, 2450);   // G4
      silkNote(a, 587.33, t + 0.15, 0.94, 0.1, 2800);   // D5
      silkNote(a, 659.25, t + 0.25, 1.04, 0.088, 2950); // E5
      return;
    }
    case 'clockclash': {
      // Clock Clash — calm, crystal-clear Amaj9 pulse.
      silkNote(a, 440.0, t, 0.96, 0.08, 2600);           // A4
      silkNote(a, 659.25, t + 0.05, 0.9, 0.09, 2950);    // E5
      silkNote(a, 987.77, t + 0.135, 0.88, 0.095, 3200); // B5
      silkNote(a, 1108.73, t + 0.23, 0.96, 0.075, 3300); // C#6
      return;
    }
    case 'spades': {
      // Spades — smooth parlor Bbmaj9 Rhodes swell + silk card riffle whisper.
      foley(a, t + 0.015, 0.075, 2400, 1.2, 0.032, 'bandpass', 1500);
      rhodes(a, 233.08, t, 1.05, 0.09);                 // Bb3
      silkNote(a, 349.23, t + 0.06, 0.98, 0.09, 2150);  // F4
      silkNote(a, 523.25, t + 0.16, 0.94, 0.095, 2500); // C5
      silkNote(a, 587.33, t + 0.27, 1.02, 0.082, 2650); // D5
      return;
    }
    case 'dominoes': {
      // Dominoes — warm sunset Dmaj9 wood-and-glass bloom.
      marimba(a, 293.66, t, 0.42, 0.075);               // D4 soft woody root
      silkNote(a, 440.0, t + 0.055, 0.98, 0.09, 2350);  // A4
      silkNote(a, 659.25, t + 0.15, 0.94, 0.098, 2700); // E5
      silkNote(a, 739.99, t + 0.255, 1.02, 0.085, 2850); // F#5
      return;
    }
    case 'ludi': {
      // Ludi — uplifting island Emaj9 marimba-silk breeze.
      marimba(a, 329.63, t, 0.34, 0.07);                // E4
      marimba(a, 493.88, t + 0.07, 0.34, 0.065);        // B4
      silkNote(a, 739.99, t + 0.14, 0.94, 0.095, 2850); // F#5
      silkNote(a, 830.61, t + 0.24, 1.02, 0.085, 3000); // G#5
      return;
    }
    case 'checkers': {
      // Checkers — calm kitchen-table oak Abmaj9 warm swell.
      rhodes(a, 207.65, t, 1.08, 0.09);                 // Ab3
      silkNote(a, 311.13, t + 0.065, 1.0, 0.09, 2100);  // Eb4
      silkNote(a, 466.16, t + 0.165, 0.96, 0.095, 2450); // Bb4
      silkNote(a, 523.25, t + 0.275, 1.04, 0.085, 2650); // C5
      return;
    }
    case 'four': {
      // Four in a Row — gentle cascading disc drop settling into a bright Dbmaj9 bloom.
      silkNote(a, 698.46, t, 0.85, 0.082, 2800);        // F5
      silkNote(a, 554.37, t + 0.07, 0.92, 0.09, 2600);  // Db5
      silkNote(a, 415.3, t + 0.145, 1.04, 0.092, 2300); // Ab4
      silkNote(a, 622.25, t + 0.245, 1.06, 0.092, 2900); // Eb5
      return;
    }
    case 'imposter': {
      // Imposter — intriguing misty F#m9 -> Amaj7 velvet breeze.
      silkNote(a, 369.99, t, 1.08, 0.082, 2050);        // F#4
      silkNote(a, 554.37, t + 0.07, 0.98, 0.088, 2400); // C#5
      silkNote(a, 659.25, t + 0.17, 0.96, 0.094, 2650); // E5
      silkNote(a, 880.0, t + 0.285, 1.04, 0.08, 2800);  // A5
      return;
    }
    case 'mystery': {
      // Murder Mystery — atmospheric candlelit Dm9 harp-Rhodes breeze.
      rhodes(a, 293.66, t, 1.15, 0.09);                 // D4
      silkNote(a, 440.0, t + 0.075, 1.02, 0.088, 2150); // A4
      silkNote(a, 659.25, t + 0.18, 0.98, 0.094, 2450); // E5
      silkNote(a, 698.46, t + 0.295, 1.08, 0.084, 2600); // F5
      return;
    }
    case 'chess': {
      // Chess — calm, prestigious walnut-and-ivory Em9 study room bloom (smooth, low treble).
      marimba(a, 164.81, t, 0.45, 0.068);               // E3
      silkNote(a, 246.94, t + 0.045, 1.08, 0.082, 1750); // B3
      silkNote(a, 369.99, t + 0.135, 1.0, 0.09, 1950);   // F#4
      silkNote(a, 493.88, t + 0.24, 1.08, 0.084, 2100);  // B4
      return;
    }
    default: {
      // Serene Dmaj9 All Here welcome across any other game.
      silkNote(a, 293.66, t, 1.08, 0.085, 2200);        // D4
      silkNote(a, 440.0, t + 0.055, 0.98, 0.095, 2500); // A4
      silkNote(a, 659.25, t + 0.155, 0.94, 0.105, 2850); // E5
      silkNote(a, 739.99, t + 0.265, 1.02, 0.088, 3000); // F#5
    }
  }
}

/** Subtle, tactile UI micro-sounds for lobby folders, game entry, and room readiness. */
function playUiNow(kind: UiSoundName): void {
  if (mutedNow) return;
  if (kind === 'enter') {
    playEntryNow();
    return;
  }
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  if (kind === 'folder') {
    // Soft fanned-cards whisper + gentle rising fifth whisper
    foley(a, t, 0.05, 1900, 1.3, 0.1, 'bandpass', 1100);
    bell(a, 523.25, t + 0.01, 0.18, 0.055, { echo: false, cutoff: 2600 });
    bell(a, 783.99, t + 0.055, 0.24, 0.06, { echo: false, cutoff: 2800 });
  } else if (kind === 'ready') {
    allHereHalo(a, t, false);
  } else {
    tone(a, 420, t, 0.04, 'sine', 0.05, 0.004, 340);
  }
}

export function primeSound(): void {
  if (mutedNow) return;
  const a = audio();
  if (!a || audioUnlocked) return;
  audioUnlocked = true;
  try {
    // 1-sample silent buffer unlocks Web Audio on iOS Safari from the very first tap.
    const buf = a.createBuffer(1, 1, 22050);
    const src = a.createBufferSource();
    src.buffer = buf;
    src.connect(a.destination);
    src.start(0);
  } catch {
    /* ignore */
  }
}

/** A low, rounded pulse in the final seconds on board games. */
function playBoardCountdownNow(seconds: number): void {
  if (mutedNow || seconds < 1 || seconds > 5 || (typeof document !== 'undefined' && document.hidden)) return;
  const a = audio();
  if (!a) return;
  const at = a.currentTime;
  tone(a, 150, at, 0.15, 'sine', 0.055, 0.025);
  if (seconds <= 2) tone(a, 185, at + 0.21, 0.12, 'sine', 0.045, 0.022);
}

/** A luminous chime for a correct answer; routes to the game's own voice when `gameId` is given. */
function playChimeNow(gameId?: string): void {
  if (mutedNow || (typeof document !== 'undefined' && document.hidden)) return;
  const a = audio();
  if (!a) return;
  if (gameId && playFlagship(a, a.currentTime, 'good', gameId)) return;
  allHereHalo(a, a.currentTime, false);
}

/** A light tick each second in the last ten seconds of a Dine-In Dash; brighter in the last three. */
function playDashTickNow(seconds: number): void {
  if (mutedNow || seconds < 1 || seconds > 10 || (typeof document !== 'undefined' && document.hidden)) return;
  const a = audio();
  if (!a) return;
  const at = a.currentTime;
  marimba(a, seconds <= 3 ? 987.77 : 740, at, 0.065, seconds <= 3 ? 0.07 : 0.045);
}

export const play = whenRunning(playNow);
export const playEntry = whenRunning(playEntryNow);
export const playUi = whenRunning(playUiNow);
export const playBoardCountdown = whenRunning(playBoardCountdownNow);
export const playChime = whenRunning(playChimeNow);
export const playDashTick = whenRunning(playDashTickNow);
