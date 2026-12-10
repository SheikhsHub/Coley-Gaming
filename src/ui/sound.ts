/**
 * Sound effects synthesized with Web Audio: no audio files, nothing to license.
 * Mute choice persists on this device.
 */

export type SoundName = 'move' | 'capture' | 'explosion' | 'win' | 'timeout';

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
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(a: AudioContext, freq: number, start: number, dur: number, type: OscillatorType, peak = 0.2): void {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.01);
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

export function play(name: SoundName): void {
  if (mutedNow) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  switch (name) {
    case 'move':
      tone(a, 520, t, 0.08, 'triangle');
      break;
    case 'capture':
      tone(a, 330, t, 0.1, 'square', 0.12);
      tone(a, 220, t + 0.08, 0.14, 'square', 0.12);
      break;
    case 'explosion':
      noise(a, t, 0.7);
      tone(a, 70, t, 0.5, 'sine', 0.4);
      break;
    case 'win':
      [523, 659, 784, 1047].forEach((f, i) => tone(a, f, t + i * 0.12, 0.25, 'triangle'));
      break;
    case 'timeout':
      tone(a, 300, t, 0.15, 'sawtooth', 0.1);
      tone(a, 200, t + 0.15, 0.25, 'sawtooth', 0.1);
      break;
  }
}
