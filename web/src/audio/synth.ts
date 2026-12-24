// Every sound of the city is made here from sines and noise: no recordings, nothing to download, no licence to
// keep. Loops end where they begin. Plain arrays at SR samples a second, so tests can listen too.
import { Rng } from '../core/rng';

export const SR = 22050;
const TAU = 2 * Math.PI;

type Make = (r: Rng) => Float32Array;

const secs = (s: number): Float32Array => new Float32Array(Math.round(s * SR));

/** Brings the loudest sample to `peak`. */
function level(a: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (const v of a) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < a.length; i++) a[i]! *= peak / m;
  return a;
}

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

function repeat(one: Float32Array, times: number, gap: number): Float32Array {
  const step = one.length + Math.round(gap * SR);
  const a = new Float32Array(step * times);
  for (let k = 0; k < times; k++) a.set(one, k * step);
  return a;
}

/** People talking: many voices, each a string of syllables with its own pitch and pace. No words. */
function voices(r: Rng, s: number, n: number): Float32Array {
  const a = secs(s);
  for (let v = 0; v < n; v++) {
    const f0 = r.next() < 0.5 ? r.range(95, 145) : r.range(170, 240);
    let t = r.range(0, 1);
    while (t < s) {
      const d = r.range(0.09, 0.24);
      const [f1, f2] = [r.range(320, 760), r.range(900, 2100)];
      const g = r.range(0.4, 1);
      const o = Math.round(t * SR);
      const m = Math.round(d * SR);
      const pitch = f0 * r.range(0.88, 1.15);
      for (let i = 0; i < m; i++) {
        const u = i / m;
        const w = (TAU * i) / SR;
        const buzz = 0.6 + 0.4 * Math.sin(w * pitch);
        a[(o + i) % a.length]! += g * arch(u) * buzz * (0.8 * Math.sin(w * f1) + 0.4 * Math.sin(w * f2));
      }
      t += d + (r.next() < 0.18 ? r.range(0.3, 1.4) : r.range(0.01, 0.06));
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
  siren: (r) => call(r, 4, (t) => 640 + 620 * arch((t * 2) % 1), () => 1, [1, 0.45, 0.3, 0.12], 0, true), // prettier-ignore
  crowd: (r) => voices(r, 7, 26),
  few: (r) => voices(r, 7, 5),
  weir: (r) => mix([noise(r, 5, 250, 3200), 1], [noise(r, 5, 60, 300), 0.7]),
  river: (r) => {
    const a = noise(r, 6, 180, 900);
    for (let i = 0; i < a.length; i++) a[i]! *= 0.45 + 0.35 * Math.sin((TAU * i * 2) / a.length) + 0.2 * Math.sin((TAU * i * 5) / a.length); // prettier-ignore
    return mix([a, 1], [specks(r, 6, 5, [500, 1300], 0.03), 0.25]);
  },
  rain: (r) => mix([noise(r, 5, 900, 7000), 1], [specks(r, 5, 90, [1200, 4200], 0.012), 0.7]),
  wind: (r) => {
    const a = noise(r, 9, 160, 620);
    for (let i = 0; i < a.length; i++) a[i]! *= 0.55 + 0.3 * Math.sin((TAU * i) / a.length) + 0.15 * Math.sin((TAU * i * 3) / a.length); // prettier-ignore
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
  trambell: () => repeat(strike(1180, 0.42, [[1, 1, 0.16], [2.76, 0.6, 0.09], [5.4, 0.3, 0.04]]), 2, 0.02), // prettier-ignore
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
  cock: (r) => call(r, 1.7, (t) => (t < 0.25 ? 520 : t < 0.4 ? 700 : 820 - 260 * Math.max(0, t - 0.7) * 3), (t) => (t < 0.22 || (t > 0.26 && t < 0.38) || t > 0.42 ? arch(t) ** 0.4 : 0), [1, 0.8, 0.6, 0.35, 0.2], 0.1), // prettier-ignore
  gull: (r) => repeat(call(r, 0.34, (t) => 1150 + 480 * arch(t * 1.2) - 260 * t, arch, [1, 0.7, 0.5, 0.25], 0.12), 3, 0.09), // prettier-ignore
  duck: (r) => repeat(call(r, 0.17, (t) => 330 - 60 * t, (t) => arch(t) ** 0.6, [0.4, 0.7, 1, 0.8, 0.6, 0.4, 0.25], 0.3), 4, 0.09), // prettier-ignore
  pigeon: (r) => mix([call(r, 1.5, (t) => 270 + 45 * arch((t * 3) % 1), (t) => arch((t * 3) % 1) ** 0.7, [1, 0.25]), 1], [noise(r, 1.5, 200, 500, false), 0.05]), // prettier-ignore
  rook: (r) => repeat(call(r, 0.36, (t) => 560 - 130 * t, (t) => arch(t) ** 0.5, [0.7, 1, 0.8, 0.6, 0.45, 0.3], 0.7), 2, 0.22), // prettier-ignore
  jackdaw: (r) => repeat(call(r, 0.13, (t) => 1050 + 500 * arch(t), arch, [1, 0.5, 0.3], 0.15), 2, 0.12), // prettier-ignore
  swift: (r) => call(r, 1.1, (t) => 5200 + 500 * Math.sin(t * 60) - 700 * t, (t) => arch(t) * (0.6 + 0.4 * Math.sin(t * 190)), [1], 0.15), // prettier-ignore
  tit: (r) => repeat(mix([call(r, 0.13, () => 4300, arch, [1]), 1]), 3, 0.14),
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
