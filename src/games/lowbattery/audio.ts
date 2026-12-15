/**
 * Low Battery's own sounds, synthesized exactly as in Sheikh's original Vault Arcade sound pack
 * (code/arcade/audio.js) and Party Pack sounds (code/party-pack/pp-audio.js). No audio files.
 * Honors Porchlight's mute switch.
 */
import { isMuted, playChime } from '../../ui/sound';
import type { LbSound } from './rules';

let ctx: AudioContext | null = null;
let out: GainNode | null = null;

function ensure(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.75; // the original's default effects volume
    out.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function env(g: GainNode, t: number, a: number, p: number, dur: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(p, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

function tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, p = 0.3) {
  const c = ctx!;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, 0.01, p, dur);
  o.connect(g);
  g.connect(out!);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** Filtered noise; f1 sweeps the filter when given (Vault Arcade form). */
function noise(t: number, dur: number, f0: number, f1: number, q = 1, p = 0.4, type: BiquadFilterType = 'bandpass') {
  const c = ctx!;
  const b = c.createBuffer(1, Math.floor(c.sampleRate * (dur + 0.1)), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource();
  const f = c.createBiquadFilter();
  const g = c.createGain();
  s.buffer = b;
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, 0.02, p, dur);
  s.connect(f);
  f.connect(g);
  g.connect(out!);
  s.start(t);
  s.stop(t + dur + 0.1);
}

/** Party Pack form: noise(t, dur, freq, q, peak, type), no sweep, faster attack. */
const ppNoise = (t: number, dur: number, f: number, q: number, p: number, type: BiquadFilterType = 'bandpass') => noise(t, dur, f, 0, q, p, type);

const S: Record<LbSound, (t: number) => void> = {
  // Vault Arcade
  buzz: (t) => { tone('sawtooth', 220, 0, t, 0.45, 0.16); tone('square', 223, 0, t, 0.45, 0.1); },
  lockout: (t) => { tone('square', 180, 120, t, 0.5, 0.18); tone('sawtooth', 120, 80, t + 0.05, 0.5, 0.14); },
  wrong: (t) => { tone('square', 150, 95, t, 0.32, 0.18); tone('square', 110, 72, t + 0.06, 0.34, 0.14); },
  whoosh: (t) => noise(t, 0.45, 300, 4200, 2.5, 0.22),
  drumroll: (t) => { for (let i = 0; i < 18; i++) noise(t + i * 0.055, 0.05, 900, 500, 1, 0.08 + i * 0.006); tone('sine', 90, 40, t + 1.0, 0.4, 0.6); },
  startup: (t) => { [262, 330, 392, 523, 659].forEach((f, i) => tone('triangle', f, 0, t + i * 0.08, 0.5, 0.12)); tone('sine', 1046, 0, t + 0.45, 0.8, 0.06); },
  // Party Pack
  // A right answer: the suite's shared chime.
  chime: () => playChime(),
  stamp: (t) => { ppNoise(t, 0.09, 700, 0.7, 0.55, 'lowpass'); tone('sine', 110, 55, t, 0.18, 0.45); },
  letter: (t) => { tone('sine', 1319, 0, t, 0.25, 0.16); tone('sine', 1976, 0, t + 0.05, 0.3, 0.06); },
  drain: (t) => { tone('sine', 880, 220, t, 0.55, 0.18); tone('square', 440, 110, t + 0.05, 0.5, 0.05); ppNoise(t + 0.4, 0.2, 200, 0.5, 0.2, 'lowpass'); },
  lowbatt: (t) => { [0, 0.25].forEach((d) => { tone('sine', 1047, 0, t + d, 0.12, 0.18); tone('sine', 784, 0, t + d + 0.12, 0.12, 0.18); }); },
  phonedead: (t) => { tone('sine', 523, 65, t, 1.3, 0.22); ppNoise(t, 0.25, 4000, 1, 0.2, 'highpass'); ppNoise(t + 1.1, 0.4, 150, 0.5, 0.4, 'lowpass'); },
  charge: (t) => { [523, 784, 1047, 1568, 2093].forEach((f, i) => tone('triangle', f, 0, t + i * 0.08, 0.3, 0.14)); tone('sine', 196, 392, t, 0.5, 0.12); },
};

export function playLb(names: LbSound[]): void {
  if (!names.length || isMuted()) return;
  try {
    const c = ensure();
    if (!c) return;
    for (const n of names) S[n](c.currentTime);
  } catch {
    /* audio unavailable: play silently */
  }
}
