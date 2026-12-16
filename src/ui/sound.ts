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

const WIN_NOTES: Record<SoundTheme, readonly number[]> = {
  board: [262, 330, 392, 523],
  experienced: [220, 330, 440, 554],
  cards: [294, 370, 494, 587],
  dice: [196, 294, 392, 494],
  brain: [523, 659, 784, 1047],
  expression: [330, 440, 554, 660],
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
  osc.connect(gain).connect(a.destination);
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
  src.connect(filter).connect(gain).connect(a.destination);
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
      if (gameId === 'settable') {
        [294, 370, 440, 587].forEach((f, i) => tone(a, f, t + i * 0.11, i === 3 ? 0.48 : 0.24, 'triangle', 0.09, 0.018));
        tone(a, 147, t + 0.33, 0.55, 'sine', 0.12, 0.032);
        break;
      }
      if (!theme || theme === 'brain') {
        WIN_NOTES.brain.forEach((f, i) => tone(a, f, t + i * 0.12, 0.25, 'triangle'));
        break;
      }
      WIN_NOTES[theme].forEach((f, i) => tone(a, f, t + i * 0.115, i === 3 ? 0.54 : 0.29, 'triangle', 0.09, 0.018));
      tone(a, WIN_NOTES[theme][0]! / 2, t + 0.345, 0.56, 'sine', 0.12, 0.035);
      break;
    case 'good':
      // Every right answer in the suite sounds the same: the bright chime.
      chimeAt(a, t);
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
  chimeAt(a, a.currentTime);
}

function chimeAt(a: AudioContext, t: number): void {
  [784, 988, 1175, 1568].forEach((f, i) => tone(a, f, t + i * 0.07, i === 3 ? 0.6 : 0.22, 'triangle', 0.09, 0.006));
  [2349, 3136].forEach((f, i) => tone(a, f, t + 0.26 + i * 0.06, 0.35, 'sine', 0.03, 0.004));
  tone(a, 392, t + 0.2, 0.5, 'sine', 0.08, 0.02);
}

/** A light tick each second in the last ten seconds of a Dine-In Dash; brighter in the last three. */
export function playDashTick(seconds: number): void {
  if (mutedNow || seconds < 1 || seconds > 10 || (typeof document !== 'undefined' && document.hidden)) return;
  const a = audio();
  if (!a) return;
  const at = a.currentTime;
  tone(a, seconds <= 3 ? 880 : 660, at, 0.06, 'sine', seconds <= 3 ? 0.06 : 0.04, 0.004);
}
