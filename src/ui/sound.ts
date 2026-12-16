/**
 * Sound effects synthesized with Web Audio: no audio files, nothing to license.
 * Mute choice persists on this device.
 */

import { ALL_GAMES } from '../games/catalog';

export type SoundName = 'move' | 'capture' | 'explosion' | 'win' | 'timeout' | 'good' | 'close' | 'wrong' | 'surprise';
type SoundTheme = 'board' | 'cards' | 'dice' | 'brain' | 'expression' | 'experienced';
const SOUND_OF: Partial<Record<string, SoundTheme>> = { trivia: 'brain' };
const themeOf = (id?: string): SoundTheme | undefined => {
  const game = ALL_GAMES.find((g) => g.id === id);
  if (!game) return undefined;
  // Chess and Spades keep the deeper "experienced" sound they always had.
  if (game.id === 'chess' || game.id === 'spades') return 'experienced';
  return SOUND_OF[game.category] ?? (game.category as SoundTheme);
};

const MUTE_KEY = 'gamenight.muted';
let ctx: AudioContext | null = null;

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

/** One master bus: a compressor and make-up gain, so the sounds can be loud without clipping. */
let bus: { ctx: AudioContext; node: AudioNode } | null = null;
function out(a: AudioContext): AudioNode {
  if (bus?.ctx !== a) {
    const comp = a.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    const gain = a.createGain();
    gain.gain.value = 1.6;
    comp.connect(gain).connect(a.destination);
    bus = { ctx: a, node: comp };
  }
  return bus.node;
}

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

function tone(a: AudioContext, freq: number, start: number, dur: number, type: OscillatorType, peak = 0.2, attack = 0.01): void {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain).connect(out(a));
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

function noise(a: AudioContext, start: number, dur: number): void {
  const buffer = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const src = a.createBufferSource();
  const filter = a.createBiquadFilter();
  const gain = a.createGain();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1800, start);
  filter.frequency.exponentialRampToValueAtTime(120, start + dur);
  gain.gain.setValueAtTime(0.6, start);
  src.buffer = buffer;
  src.connect(filter).connect(gain).connect(out(a));
  src.start(start);
}

export function play(name: SoundName, gameId?: string): void {
  if (mutedNow) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  const theme = themeOf(gameId);
  switch (name) {
    case 'move':
      if (gameId === 'settable') {
        tone(a, 190, t, 0.085, 'sine', 0.065, 0.016);
      } else if (theme === 'board' || theme === 'experienced') {
        tone(a, 160, t, 0.11, 'sine', 0.10, 0.018);
        tone(a, 320, t, 0.065, 'sine', 0.027);
      } else if (theme === 'cards' || theme === 'dice') {
        tone(a, theme === 'cards' ? 370 : 235, t, 0.10, 'triangle', 0.09);
      } else tone(a, 520, t, 0.08, 'triangle');
      break;
    case 'capture':
      if (gameId === 'settable') {
        tone(a, 245, t, 0.15, 'sine', 0.09, 0.015);
        tone(a, 585, t + 0.015, 0.11, 'sine', 0.043, 0.012);
      } else if (theme === 'board' || theme === 'experienced') {
        tone(a, 178, t, 0.17, 'sine', 0.13);
        tone(a, 294, t + 0.06, 0.19, 'triangle', 0.07);
      } else {
        tone(a, 330, t, 0.1, 'square', 0.12);
        tone(a, 220, t + 0.08, 0.14, 'square', 0.12);
      }
      break;
    case 'explosion':
      noise(a, t, 0.7);
      tone(a, 70, t, 0.5, 'sine', 0.4);
      break;
    case 'win':
      // The signature "All Here" win, the same in every game.
      signatureAt(a, t, true);
      break;
    case 'good':
      // Every right answer in the suite sounds the same: the signature.
      signatureAt(a, t, false);
      break;
    case 'close':
      tone(a, 392, t, 0.14, 'sine', 0.10, 0.018);
      tone(a, 440, t + 0.09, 0.18, 'sine', 0.10, 0.018);
      break;
    case 'wrong':
      tone(a, 246, t, 0.12, 'triangle', 0.07, 0.02);
      tone(a, 165, t + 0.095, 0.17, 'sine', 0.09, 0.02);
      break;
    case 'surprise':
      tone(a, 145, t, 0.22, 'sine', 0.10, 0.02);
      tone(a, 310, t + 0.06, 0.16, 'triangle', 0.075);
      tone(a, 275, t + 0.13, 0.18, 'sine', 0.070);
      break;
    case 'timeout':
      if (theme === 'board' || theme === 'experienced') {
        tone(a, 196, t, 0.16, 'sine', 0.08, 0.022);
        tone(a, 130, t + 0.12, 0.24, 'triangle', 0.07, 0.027);
      } else {
        tone(a, 300, t, 0.15, 'sawtooth', 0.1);
        tone(a, 200, t + 0.15, 0.25, 'sawtooth', 0.1);
      }
      break;
  }
}

export function primeSound(): void {
  if (!mutedNow) audio();
}

/** A low, rounded pulse in the final seconds on board games. */
export function playBoardCountdown(seconds: number): void {
  if (mutedNow || seconds < 1 || seconds > 5 || (typeof document !== 'undefined' && document.hidden)) return;
  const a = audio();
  if (!a) return;
  const at = a.currentTime;
  tone(a, 150, at, 0.15, 'sine', 0.055, 0.025);
  if (seconds <= 2) tone(a, 185, at + 0.21, 0.12, 'sine', 0.045, 0.022);
}

/** A bright, sparkling chime for a correct answer: a quick rising arpeggio with a shimmer on top. */
export function playChime(): void {
  if (mutedNow || (typeof document !== 'undefined' && document.hidden)) return;
  const a = audio();
  if (!a) return;
  signatureAt(a, a.currentTime, false);
}

/**
 * The All Here signature, built in code (no audio files): a bold rising three-note
 * motif, "all - here - now", in a bell-like stack of sine, triangle and square, with a
 * bright shimmer on top. `full` adds a held major chord underneath for wins.
 */
function signatureAt(a: AudioContext, t: number, full: boolean): void {
  const notes = [523.25, 659.25, 783.99]; // C5 E5 G5
  notes.forEach((f, i) => {
    const at = t + i * 0.12;
    const len = i === 2 && !full ? 0.5 : 0.2;
    tone(a, f, at, len, 'triangle', 0.34, 0.004);
    tone(a, f * 2, at, len * 0.8, 'sine', 0.2, 0.004);
    tone(a, f, at, len * 0.6, 'square', 0.06, 0.004);
  });
  // The top note rings out with a shimmer.
  tone(a, 1046.5, t + 0.36, full ? 0.9 : 0.55, 'sine', 0.3, 0.006);
  [2093, 3135.96].forEach((f, i) => tone(a, f, t + 0.38 + i * 0.05, 0.4, 'sine', 0.08, 0.004));
  if (full) {
    // A held C major chord and a low root underneath.
    [523.25, 659.25, 783.99].forEach((f) => tone(a, f, t + 0.36, 1.1, 'triangle', 0.16, 0.02));
    tone(a, 130.81, t + 0.36, 1.1, 'sine', 0.3, 0.03);
  }
}

/** A light tick each second in the last ten seconds of a Dine-In Dash; brighter in the last three. */
export function playDashTick(seconds: number): void {
  if (mutedNow || seconds < 1 || seconds > 10 || (typeof document !== 'undefined' && document.hidden)) return;
  const a = audio();
  if (!a) return;
  const at = a.currentTime;
  tone(a, seconds <= 3 ? 880 : 660, at, 0.06, 'sine', seconds <= 3 ? 0.06 : 0.04, 0.004);
}
