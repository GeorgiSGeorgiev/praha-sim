// The sounds of the city, made from sines and noise: nothing to download, no licence to keep. A recording can take
// the place of any of them (recordings.ts). Loops end where they begin. Plain arrays at SR samples a second, so tests can listen too.
import { Rng } from '../core/rng';
import { BIRD_CALLS } from './bird-calls';
import { level, SR } from './samples';

export { SR };

const TAU = 2 * Math.PI;

type Make = (r: Rng) => Float32Array;

const secs = (s: number): Float32Array => new Float32Array(Math.round(s * SR));

/** Noise through a band (two one-pole filters each way); the ends of a loop are blended into each other. */
function noise(r: Rng, s: number, lo: number, hi: number, loop = true): Float32Array {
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

function mix(...parts: readonly (readonly [Float32Array, number])[]): Float32Array {
  const out = new Float32Array(Math.max(...parts.map(([a]) => a.length)));
  for (const [a, g] of parts) for (let i = 0; i < a.length; i++) out[i]! += a[i]! * g;
  return level(out);
}

/** A hum whose tones fit a whole number of times into the loop. */
function hum(s: number, tones: readonly (readonly [number, number])[]): Float32Array {
  const a = secs(s);
  for (const [hz, g] of tones) {
    const f = Math.round(hz * s) / s;
    for (let i = 0; i < a.length; i++) a[i]! += g * Math.sin((TAU * f * i) / SR);
  }
  return level(a);
}

/** Puts `b` into `a` from `at` seconds on, round the end of the loop. */
function lay(a: Float32Array, b: Float32Array, at: number, g: number): void {
  const o = Math.round(at * SR);
  for (let i = 0; i < b.length; i++) a[(o + i) % a.length]! += b[i]! * g;
}

/** A struck piece of metal: partials [ratio, strength, seconds to die away]. */
function strike(hz: number, s: number, parts: readonly (readonly [number, number, number])[]): Float32Array {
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

/** A church bell by its strike note: hum, prime, minor third, fifth, octave and above. */
export function bell(hz: number, seconds = 7): Float32Array {
  return strike(hz, seconds, [
    [0.5, 0.55, 5],
    [1, 0.7, 3],
    [1.19, 0.6, 2.4],
    [1.5, 0.25, 1.4],
    [2, 1, 1.8],
    [2.52, 0.3, 0.9],
    [3.01, 0.35, 0.8],
    [4.1, 0.25, 0.5],
    [5.4, 0.15, 0.3],
  ]);
}

/** A call: pitch and loudness over 0–1 of its length, with harmonics and breath. */
function call(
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
const arch = (t: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, t)));

/** A gong beaten `times` times: it keeps ringing under the next stroke, the mode pairs beat against each other. */
function clang(hz: number, times: number, gap: number, ring: number): Float32Array {
  const one = strike(hz, ring + 0.2, [[1, 1, ring * 0.4], [1.006, 0.6, ring * 0.45], [2.31, 0.55, ring * 0.22], [3.94, 0.35, ring * 0.12], [5.87, 0.25, ring * 0.05]]); // prettier-ignore
  const a = new Float32Array(one.length + Math.round((times - 1) * gap * SR));
  for (let k = 0; k < times; k++) {
    const o = Math.round(k * gap * SR);
    const g = k % 2 ? 0.82 : 1;
    for (let i = 0; i < one.length; i++) a[o + i]! += one[i]! * g;
  }
  return level(a);
}

/** Bubbles and small eddies: each a short tone that rises as the bubble closes, at random, soft ones most. */
function gurgle(r: Rng, s: number, perS: number, hz: readonly [number, number]): Float32Array {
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
function pluck(r: Rng, hz: number, s: number): Float32Array {
  const a = secs(s);
  const n = Math.max(2, Math.round(SR / hz));
  for (let i = 0; i < n; i++) a[i] = r.next() * 2 - 1;
  for (let i = n; i < a.length; i++) a[i] = 0.4975 * (a[i - n]! + a[Math.max(0, i - n - 1)]!);
  const end = Math.round(0.05 * SR);
  for (let i = 0; i < end; i++) a[a.length - 1 - i]! *= i / end;
  return level(a);
}

const note = (n: number): number => 440 * 2 ** ((n - 69) / 12);

/** A tune of our own, drawn note by note from a scale over simple chords: nobody's song. */
function tune(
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
function specks(r: Rng, s: number, perS: number, hz: readonly [number, number], d: number): Float32Array {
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

/** Beats of the blades over a turbine. */
function rotor(r: Rng, hz: number): Float32Array {
  const s = Math.round(4 * hz) / hz / 1;
  const a = noise(r, s, 60, 700);
  for (let i = 0; i < a.length; i++) a[i]! *= 0.25 + 0.75 * (0.5 + 0.5 * Math.cos((TAU * hz * i) / SR)) ** 4;
  return mix([a, 1], [hum(s, [[hz * 2, 0.5], [610, 0.12]]), 0.35]); // prettier-ignore
}

/** A lorry's or a bus's engine. */
// prettier-ignore
const heavy: Make = (r) => mix([noise(r, 3, 60, 700), 1], [hum(3, [[34, 1], [68, 0.9], [102, 0.5], [136, 0.3]]), 0.6]);

const LOOPS = {
  tram: (r) => mix([noise(r, 4, 40, 260), 1], [hum(4, [[92, 1], [184, 0.4], [371, 0.25]]), 0.28], [specks(r, 4, 3, [140, 260], 0.05), 0.35]), // prettier-ignore
  train: (r) => mix([noise(r, 4, 30, 320), 1], [hum(4, [[60, 1], [120, 0.6], [241, 0.3]]), 0.35], [specks(r, 4, 6, [120, 220], 0.06), 0.4]), // prettier-ignore
  car: (r) => mix([noise(r, 3, 120, 1100), 1], [hum(3, [[55, 1], [110, 0.7], [165, 0.3]]), 0.22]), // prettier-ignore
  heavy,
  // the round brushes of a sweeper: bristles rushing over stone, a swish at each turn (nine bunches: a flutter)
  brush: (r) => {
    const a = noise(r, 4, 900, 5200);
    for (let i = 0; i < a.length; i++) {
      const t = (i / a.length) * 4;
      a[i]! *= 0.55 + 0.3 * (0.5 + 0.5 * Math.cos(TAU * 1.5 * t)) ** 2 + 0.15 * Math.cos(TAU * 13.5 * t);
    }
    return mix([a, 1], [noise(r, 4, 120, 500), 0.5], [specks(r, 4, 14, [1200, 3600], 0.006), 0.3]);
  },
  // wheels in a tight curve: a few high tones that come and go, over the flanges grinding
  squeal: (r) => {
    const a = secs(6);
    for (const [hz, g, wave, ph] of [
      [1420, 1, 3, 0],
      [1433, 0.7, 2, 1.7],
      [2290, 0.4, 5, 0.6],
      [2840, 0.3, 4, 2.9],
      [3710, 0.14, 7, 4],
    ] as const)
      // prettier-ignore
      for (let i = 0; i < a.length; i++) {
        const u = i / a.length;
        const up = Math.max(0, 0.45 + 0.55 * Math.sin(TAU * wave * u + ph)) ** 2;
        a[i]! += g * up * Math.sin(TAU * hz * 6 * u + 5 * Math.sin(TAU * 11 * u + ph));
      }
    return mix([a, 1], [noise(r, 6, 1300, 4200), 0.35], [noise(r, 6, 90, 420), 0.4]);
  },
  siren: (r) => call(r, 4, (t) => 640 + 620 * arch((t * 2) % 1), () => 1, [1, 0.45, 0.3, 0.12], 0, true), // prettier-ignore
  // water that runs evenly: no swell, which made a sea of the river (user 2026-12-24)
  weir: (r) => mix([noise(r, 11, 350, 2600), 1], [noise(r, 11, 120, 420), 0.45], [gurgle(r, 11, 60, [300, 1100]), 0.5]), // prettier-ignore
  river: (r) => mix([noise(r, 17, 200, 560), 0.75], [gurgle(r, 17, 34, [260, 700]), 1], [gurgle(r, 17, 9, [600, 1200]), 0.3]), // prettier-ignore
  // drops on stone, leaves and puddles over a soft rush, not a hiss (snow has no sound at all)
  drizzle: (r) => mix([noise(r, 9, 300, 1500), 0.12], [specks(r, 9, 45, [900, 2600], 0.007), 1], [specks(r, 9, 14, [350, 800], 0.014), 0.5]), // prettier-ignore
  rain: (r) => mix([noise(r, 9, 260, 2400), 1], [specks(r, 9, 170, [700, 2800], 0.008), 0.75], [specks(r, 9, 40, [250, 600], 0.018), 0.4]), // prettier-ignore
  wind: (r) => {
    const a = noise(r, 13, 110, 420);
    for (let i = 0; i < a.length; i++) a[i]! *= 0.8 + 0.12 * Math.sin((TAU * i) / a.length) + 0.08 * Math.sin((TAU * i * 3) / a.length); // prettier-ignore
    return level(a);
  },
  fire: (r) => mix([noise(r, 4, 40, 500), 0.8], [specks(r, 4, 26, [700, 3800], 0.008), 1]),
  works: (r) => {
    const hit = mix([noise(r, 0.05, 300, 5000, false), 1], [strike(180, 0.05, [[1, 1, 0.02]]), 0.6]);
    const a = secs(6);
    for (let k = 0; k < 33; k++) lay(a, hit, 0.6 + k / 13, 0.8);
    return mix([a, 1], [heavy(r), 0.25]);
  },
  motor: (r) => mix([hum(3, [[42, 1], [84, 0.8], [126, 0.4], [168, 0.25]]), 1], [noise(r, 3, 200, 1500), 0.5]), // prettier-ignore
  paddle: (r) => {
    const a = noise(r, 4, 150, 1400);
    for (let i = 0; i < a.length; i++) a[i]! *= 0.2 + 0.8 * arch(((i / a.length) * 10) % 1) ** 2;
    return level(a);
  },
  rotor: (r) => rotor(r, 14),
  jet: (r) => mix([noise(r, 6, 50, 900), 1], [noise(r, 6, 900, 3000), 0.25]),
  // the buskers and the markets play tunes of our own
  guitar: (r) => tune(r, 19.2, 0.6, [0, 3, 5, 7, 10, 12, 15, 17], [57, 53, 48, 55], (f) => pluck(r, f, 1.4), (f) => pluck(r, f, 1.8)), // prettier-ignore
  musicbox: (r) => tune(r, 19.2, 0.6, [0, 2, 4, 7, 9, 12, 14, 16], [72, 69, 65, 67], (f) => strike(f, 1.4, [[1, 1, 0.5], [3, 0.3, 0.15], [5.4, 0.12, 0.06]]), (f) => strike(f, 1.6, [[1, 1, 0.7]])), // prettier-ignore
  stage: (r) => {
    const kick = call(
      r,
      0.25,
      (t) => 120 - 80 * t,
      (t) => (1 - t) ** 2,
      [1],
    );
    const a = tune(r, 15.36, 0.48, [0, 2, 4, 5, 7, 9, 12, 14], [48, 55, 57, 53], (f) => call(r, 0.4, () => f, (t) => (1 - t) ** 1.5, [1, 0.6, 0.4, 0.25]), (f) => call(r, 0.44, () => f, (t) => 1 - t, [1, 0.5, 0.2])); // prettier-ignore
    for (let b = 0; b < 32; b++) lay(a, kick, b * 0.48, 0.8);
    return level(a);
  },
} satisfies Record<string, Make>;

const ONCE = {
  // tram bells by type, made by ear from how such bells work (no recording, estimates): the T3's hammer beats
  // fast on a steel gong under its floor and the gong rings on; the low-floor 15T and 52T sound a clear stroke
  trambell: () => clang(1040, 9, 0.105, 0.5),
  trambell15: () => mix([clang(1390, 2, 0.32, 0.75), 1], [clang(695, 2, 0.32, 0.6), 0.45]),
  trambell52: () => mix([clang(1175, 3, 0.24, 0.6), 1], [clang(1762, 3, 0.24, 0.4), 0.4]),
  // two soft notes of our own before a stop is announced
  chime: () => {
    const a = secs(1.5);
    lay(a, strike(659, 1.4, [[1, 1, 0.45], [2, 0.18, 0.2]]), 0, 0.9); // prettier-ignore
    lay(a, strike(523, 1.0, [[1, 1, 0.45], [2, 0.18, 0.2]]), 0.38, 0.9); // prettier-ignore
    return level(a);
  },
  horn: (r) => call(r, 0.55, () => 415, (t) => Math.min(1, 12 * t, 12 * (1 - t)), [1, 0.7, 0.5, 0.3, 0.2]), // prettier-ignore
  steamhorn: (r) => call(r, 1.8, () => 196, (t) => Math.min(1, 6 * t, 5 * (1 - t)), [1, 0.6, 0.45, 0.3], 0.25), // prettier-ignore
  thunder: (r) => {
    const a = noise(r, 6, 25, 170, false);
    let g = 0;
    for (let i = 0; i < a.length; i++) {
      const t = i / SR;
      if (i % 2205 === 0) g = r.range(0.3, 1);
      a[i]! *= Math.min(1, t * 9) * Math.exp(-t / 1.7) * (0.6 + 0.4 * g);
    }
    return level(a);
  },
  // a blank fired in a street: a crack, its echo off the houses
  shot: (r) => {
    const a = noise(r, 0.9, 300, 5200, false);
    const low = noise(r, 0.9, 70, 420, false);
    for (let i = 0; i < a.length; i++) {
      const t = i / SR;
      const echo = 0.22 * Math.exp(-Math.abs(t - 0.13) * 40) + 0.12 * Math.exp(-Math.abs(t - 0.27) * 26);
      a[i] = a[i]! * (Math.exp(-t * 46) + echo) + low[i]! * 0.8 * Math.exp(-t * 17);
    }
    return level(a);
  },
  // a car that blows up: a thump, then a roar that rolls off
  boom: (r) => {
    const a = noise(r, 4, 28, 260, false);
    const top = noise(r, 4, 300, 3000, false);
    for (let i = 0; i < a.length; i++) {
      const t = i / SR;
      a[i] =
        a[i]! * Math.min(1, t * 400) * (Math.exp(-t * 2.1) + 0.8 * Math.exp(-t * 13)) +
        top[i]! * 0.5 * Math.exp(-t * 9);
    }
    return level(a);
  },
  // metal on metal, then glass that rains down
  crash: (r) => {
    const a = noise(r, 1.8, 90, 1500, false);
    for (let i = 0; i < a.length; i++) a[i]! *= Math.exp((-i / SR) * 8);
    const glass = specks(r, 1.8, 60, [2400, 6200], 0.03);
    for (let i = 0; i < glass.length; i++)
      glass[i]! *= Math.min(1, (i / SR) * 14) * Math.exp((-i / SR) * 2.6);
    return mix([a, 1], [strike(170, 1.7, [[1, 1, 0.16], [2.7, 0.6, 0.1], [4.3, 0.3, 0.07]]), 0.6], [glass, 0.35]); // prettier-ignore
  },
  cock: (r) => call(r, 1.7, (t) => (t < 0.25 ? 520 : t < 0.4 ? 700 : 820 - 260 * Math.max(0, t - 0.7) * 3), (t) => (t < 0.22 || (t > 0.26 && t < 0.38) || t > 0.42 ? arch(t) ** 0.4 : 0), [1, 0.8, 0.6, 0.35, 0.2], 0.1), // prettier-ignore
  ...BIRD_CALLS,
} satisfies Record<string, Make>;

export type LoopName = keyof typeof LOOPS;
export type OnceName = keyof typeof ONCE;
export type SoundName = LoopName | OnceName;
export const LOOP_NAMES = Object.keys(LOOPS) as LoopName[];
export const ONCE_NAMES = Object.keys(ONCE) as OnceName[];

/** The samples of a sound (always the same ones). */
export function make(name: SoundName): Float32Array {
  const f = ((LOOPS as Record<string, Make>)[name] ?? (ONCE as Record<string, Make>)[name])!;
  let seed = 7;
  for (const c of name) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  return f(new Rng(seed));
}
