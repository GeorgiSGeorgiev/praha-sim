// The tools the computer-made sounds are built with: noise through a band, hums, struck metal, calls, strings, drops.
import type { Rng } from '../core/rng';
import { level, SR } from './samples';

export const TAU = 2 * Math.PI;

export type Make = (r: Rng) => Float32Array;

export const secs = (s: number): Float32Array => new Float32Array(Math.round(s * SR));

/** Noise through a band (two one-pole filters each way); the ends of a loop are blended into each other. */
export function noise(r: Rng, s: number, lo: number, hi: number, loop = true): Float32Array {
  const n = Math.round(s * SR);
  const over = loop ? Math.round(0.25 * SR) : 0;
  const a = new Float32Array(n + over);
  const kh = 1 - Math.exp((-TAU * hi) / SR);
  const kl = 1 - Math.exp((-TAU * lo) / SR);
  let [p, q, l1, l2] = [0, 0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const w = r.next() * 2 - 1;
    p += kh * (w - p);
    q += kh * (p - q);
    l1 += kl * (q - l1);
    l2 += kl * (l1 - l2);
    a[i] = q - l1 - 0.4 * l2;
  }
  if (!loop) return level(a);
  const out = a.slice(0, n);
  for (let i = 0; i < over; i++) {
    const t = i / over;
    out[i] = a[i]! * Math.sqrt(t) + a[n + i]! * Math.sqrt(1 - t);
  }
  return level(out);
}

export function mix(...parts: readonly (readonly [Float32Array, number])[]): Float32Array {
  const out = new Float32Array(Math.max(...parts.map(([a]) => a.length)));
  for (const [a, g] of parts) for (let i = 0; i < a.length; i++) out[i]! += a[i]! * g;
  return level(out);
}

/** A hum whose tones fit a whole number of times into the loop. */
export function hum(s: number, tones: readonly (readonly [number, number])[]): Float32Array {
  const a = secs(s);
  for (const [hz, g] of tones) {
    const f = Math.round(hz * s) / s;
    for (let i = 0; i < a.length; i++) a[i]! += g * Math.sin((TAU * f * i) / SR);
  }
  return level(a);
}

/** Puts `b` into `a` from `at` seconds on, round the end of the loop. */
export function lay(a: Float32Array, b: Float32Array, at: number, g: number): void {
  const o = Math.round(at * SR);
  for (let i = 0; i < b.length; i++) a[(o + i) % a.length]! += b[i]! * g;
}

/** A struck piece of metal: partials [ratio, strength, seconds to die away]. */
export function strike(
  hz: number,
  s: number,
  parts: readonly (readonly [number, number, number])[],
): Float32Array {
  const a = secs(s);
  for (const [k, g, d] of parts) {
    const w = (TAU * hz * k) / SR;
    if (hz * k > SR * 0.45) continue;
    for (let i = 0; i < a.length; i++) a[i]! += g * Math.sin(w * i) * Math.exp(-i / (SR * d));
  }
  const soft = Math.round(0.002 * SR);
  for (let i = 0; i < soft; i++) a[i]! *= i / soft;
  const end = Math.round(0.15 * SR);
  for (let i = 0; i < end; i++) a[a.length - 1 - i]! *= i / end;
  return level(a);
}

/** A call: pitch and loudness over 0–1 of its length, with harmonics and breath. */
export function call(
  r: Rng,
  s: number,
  hz: (t: number) => number,
  loud: (t: number) => number,
  harm: readonly number[],
  breath = 0,
  loop = false,
): Float32Array {
  const a = secs(s);
  let ph = 0;
  // a loop holds a whole number of waves
  let k0 = 1;
  if (loop) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += hz(i / a.length) / SR;
    k0 = Math.round(sum) / sum;
  }
  for (let i = 0; i < a.length; i++) {
    const t = i / a.length;
    ph += (TAU * k0 * hz(t)) / SR;
    let v = 0;
    for (let k = 0; k < harm.length; k++) v += harm[k]! * Math.sin((k + 1) * ph);
    a[i] = (v + breath * (r.next() * 2 - 1)) * loud(t);
  }
  return level(a);
}
export const arch = (t: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, t)));

/** Bubbles and small eddies: each a short tone that rises as the bubble closes, at random, soft ones most. */
export function gurgle(r: Rng, s: number, perS: number, hz: readonly [number, number]): Float32Array {
  const a = secs(s);
  for (let k = 0; k < s * perS; k++) {
    const f = r.range(hz[0], hz[1]);
    const n = Math.round(SR * r.range(0.025, 0.09));
    const o = r.int(0, a.length);
    const g = 0.25 + 0.75 * r.next() ** 2;
    const up = r.range(0.05, 0.5);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      ph += (TAU * f * (1 + up * u)) / SR;
      a[(o + i) % a.length]! += g * Math.min(1, u * 8) * Math.exp(-4 * u) * Math.sin(ph);
    }
  }
  return level(a);
}

/** A plucked string (Karplus–Strong). */
export function pluck(r: Rng, hz: number, s: number): Float32Array {
  const a = secs(s);
  const n = Math.max(2, Math.round(SR / hz));
  for (let i = 0; i < n; i++) a[i] = r.next() * 2 - 1;
  for (let i = n; i < a.length; i++) a[i] = 0.4975 * (a[i - n]! + a[Math.max(0, i - n - 1)]!);
  const end = Math.round(0.05 * SR);
  for (let i = 0; i < end; i++) a[a.length - 1 - i]! *= i / end;
  return level(a);
}

export const note = (n: number): number => 440 * 2 ** ((n - 69) / 12);

/** A tune of our own, drawn note by note from a scale over simple chords: nobody's song. */
export function tune(
  r: Rng,
  s: number,
  beat: number,
  scale: readonly number[],
  chords: readonly number[],
  play: (hz: number) => Float32Array,
  bass: (hz: number) => Float32Array,
): Float32Array {
  // prettier-ignore
  const a = secs(s);
  const beats = Math.round(s / beat);
  let at = 4;
  for (let b = 0; b < beats; b++) {
    const root = chords[Math.floor(b / 4) % chords.length]!;
    if (b % 2 === 0) lay(a, bass(note(root - 12 + (b % 4 ? 7 : 0))), b * beat, 0.5);
    for (const half of [0, 0.5]) {
      if (half && r.next() < 0.45) continue;
      at = Math.min(scale.length - 1, Math.max(0, at + r.int(-2, 3)));
      lay(a, play(note(root + scale[at]!)), (b + half) * beat, half ? 0.5 : 0.8);
    }
  }
  return level(a);
}

/** Clicks and thuds at random (drops, embers). */
export function specks(
  r: Rng,
  s: number,
  perS: number,
  hz: readonly [number, number],
  d: number,
): Float32Array {
  const a = secs(s);
  for (let k = 0; k < s * perS; k++) {
    const f = r.range(hz[0], hz[1]);
    const n = Math.round(d * SR * r.range(0.5, 1.5));
    const o = r.int(0, a.length);
    const g = r.next() ** 2;
    for (let i = 0; i < n; i++)
      a[(o + i) % a.length]! += g * Math.exp((-4 * i) / n) * Math.sin((TAU * f * i) / SR);
  }
  return level(a);
}

/**
 * The sound with what the houses round about give back of it: `s` seconds until the echo is gone, `wet` its share.
 * Of a loop the echo of the end lies under the beginning; a single sound gets longer by the echo.
 */
export function room(a: Float32Array, s: number, wet: number, loop: boolean): Float32Array {
  const n = a.length;
  const out = new Float32Array(loop ? n : n + Math.round(s * 0.7 * SR));
  const m = out.length;
  const back = new Float32Array(m);
  for (const [k, late] of [0.0297, 0.0371, 0.0411, 0.0533, 0.0677].entries()) {
    const line = new Float32Array(Math.round(late * SR));
    const keep = 10 ** ((-3 * late) / s);
    let [at, soft] = [0, 0];
    for (let i = loop ? -m : 0; i < m; i++) {
      const j = i < 0 ? i + m : i;
      const v = line[at]!;
      // (each way round takes some of the high tones)
      soft += 0.6 * (v - soft);
      line[at] = (j < n ? a[j]! : 0) + keep * soft;
      at = (at + 1) % line.length;
      if (i >= 0) back[j]! += k % 2 ? -v : v;
    }
  }
  let [e, f] = [1e-9, 1e-9];
  for (let i = 0; i < m; i++) {
    e += (i < n ? a[i]! : 0) ** 2;
    f += back[i]! ** 2;
  }
  const g = wet * Math.sqrt(e / f);
  for (let i = 0; i < m; i++) out[i] = (i < n ? a[i]! : 0) + g * back[i]!;
  return level(out);
}

/** Knocks at random, each a short burst of noise with a body: nothing in it that whistles. */
export function knocks(
  r: Rng,
  s: number,
  perS: number,
  body: readonly [number, number],
  d: readonly [number, number],
  sharp = 0.5,
): Float32Array {
  const a = secs(s);
  for (let k = 0; k < s * perS; k++) {
    const g = r.next() ** 1.6;
    const ds = r.range(d[0], d[1]);
    const f = r.range(body[0], body[1]);
    const one = noise(r, Math.max(0.02, 5 * ds), f * 0.7, f * 1.5, false);
    const o = r.int(0, a.length);
    let was = 0;
    for (let i = 0; i < one.length; i++) {
      const w = r.next() * 2 - 1;
      const click = (w - was) * Math.exp(-i / (0.0012 * SR));
      was = w;
      a[(o + i) % a.length]! +=
        g * (one[i]! * Math.min(1, i / 12) * Math.exp(-i / (ds * SR)) + sharp * click);
    }
  }
  return level(a);
}
