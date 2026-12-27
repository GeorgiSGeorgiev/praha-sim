// The voices of birds, made as a throat makes them: a wavering pitch, many overtones shaped by the beak, a rough
// edge and breath, and a little of the open air's echo. Pure tones of one pitch sounded like beeps (user
// 2026-12-24). Pitches, lengths and numbers of calls are typical of each kind (estimates). Every kind has
// several calls (`VARIANTS`), so that one bird does not repeat itself.
import type { Rng } from '../core/rng';
import { level, SR } from './samples';

const TAU = 2 * Math.PI;
export const VARIANTS = 4;

interface Cry {
  /** Length (s). */
  s: number;
  /** Pitch (Hz) over 0–1 of the length. */
  hz: (t: number) => number;
  /** Loudness over 0–1. */
  loud: (t: number) => number;
  /** Overtones, and where the beak lets most through: [Hz, width in Hz, strength]. */
  tones: number;
  beak: readonly (readonly [number, number, number])[];
  /** Beats a second of a rough voice, and how deep (0–1). */
  rough?: readonly [number, number];
  /** Breath in the voice (0–1), and how unsteady the pitch is (share). */
  breath: number;
  waver: number;
}

/** Up fast, held, down slowly. */
const swell =
  (up: number, down: number) =>
  (t: number): number =>
    Math.min(1, t / up) * Math.min(1, (1 - t) / down) ** 1.4;

function cry(r: Rng, c: Cry): Float32Array {
  const a = new Float32Array(Math.round(c.s * SR));
  const w = new Float32Array(c.tones);
  const p1 = r.range(0, TAU);
  const p2 = r.range(0, TAU);
  const beat = c.rough ? c.rough[0] * r.range(0.9, 1.1) : 0;
  let ph = r.range(0, TAU);
  let drift = 0;
  let [b1, b2] = [0, 0];
  for (let i = 0; i < a.length; i++) {
    const t = i / a.length;
    const at = i / SR;
    drift = drift * 0.9992 + (r.next() - 0.5) * 0.035;
    const f =
      c.hz(t) *
      (1 + c.waver * (drift + 0.35 * Math.sin(TAU * 23 * at + p1) + 0.25 * Math.sin(TAU * 41 * at + p2)));
    if (i % 48 === 0)
      for (let k = 0; k < c.tones; k++) {
        const h = (k + 1) * f;
        let g = 0.05 / (k + 1);
        for (const [hz, wide, much] of c.beak) g += much * Math.exp(-(((h - hz) / wide) ** 2));
        w[k] = h > SR * 0.45 ? 0 : g;
      }
    ph += (TAU * f) / SR;
    let v = 0;
    for (let k = 0; k < c.tones; k++) v += w[k]! * Math.sin((k + 1) * ph + k * k * 0.7);
    // breath through the same beak
    const n = r.next() * 2 - 1;
    const [hz, wide] = c.beak[0]!;
    const q = Math.exp((-Math.PI * wide) / SR);
    const y = n + 2 * q * Math.cos((TAU * hz) / SR) * b1 - q * q * b2;
    [b2, b1] = [b1, y];
    v += c.breath * y * (1 - q);
    if (c.rough) v *= 1 - c.rough[1] * (0.5 + 0.5 * Math.sin(TAU * beat * at + 0.8 * Math.sin(TAU * 7 * at)));
    a[i] = v * c.loud(t);
  }
  return a;
}

/** Calls one after another: [the call, seconds until the next begins, loudness]. */
function row(calls: readonly (readonly [Float32Array, number, number])[]): Float32Array {
  let at = 0;
  let end = 0;
  for (const [a, gap] of calls) {
    end = Math.max(end, at * SR + a.length);
    at += gap;
  }
  const out = new Float32Array(Math.ceil(end + 0.4 * SR));
  at = 0;
  for (const [a, gap, g] of calls) {
    const o = Math.round(at * SR);
    for (let i = 0; i < a.length; i++) out[o + i]! += a[i]! * g;
    at += gap;
  }
  return air(out);
}

/** Houses and banks give back a little, duller each time; it takes away the dry electric edge. */
function air(a: Float32Array): Float32Array {
  const out = a.slice();
  for (const [s, g, k] of [
    [0.047, 0.2, 0.42],
    [0.083, 0.14, 0.32],
    [0.141, 0.1, 0.24],
    [0.219, 0.06, 0.18],
  ] as const) {
    // prettier-ignore
    const o = Math.round(s * SR);
    let l = 0;
    for (let i = o; i < a.length; i++) {
      l += k * (a[i - o]! - l);
      out[i]! += g * l;
    }
  }
  const end = Math.min(out.length, Math.round(0.08 * SR));
  for (let i = 0; i < end; i++) out[out.length - 1 - i]! *= i / end;
  return level(out);
}

const CALLS = {
  /** Black-headed gull: a harsh, falling "kree-ar", once or a few times. */
  gull: (r: Rng) => {
    const base = r.range(980, 1180);
    const n = r.int(1, 5);
    return row(
      Array.from({ length: n }, (_, k) => {
        const s = r.range(0.24, 0.46) * (k ? 0.85 : 1);
        const top = base * r.range(1.12, 1.3);
        const hz = (t: number): number => (t < 0.18 ? base + ((top - base) * t) / 0.18 : top - (top - base * 0.78) * ((t - 0.18) / 0.82) ** 1.3); // prettier-ignore
        const one = cry(r, { s, hz, loud: swell(0.08, 0.45), tones: 7, beak: [[2500, 900, 1], [4300, 900, 0.45], [1200, 400, 0.4]], rough: [62, 0.55], breath: 0.35, waver: 0.03 }); // prettier-ignore
        return [one, s + r.range(0.05, 0.2), r.range(0.6, 1)] as const;
      }),
    );
  },
  /** Mallard: a row of quacks, the first the loudest. */
  duck: (r: Rng) => {
    const f = r.range(215, 260);
    const n = r.int(2, 7);
    return row(
      Array.from({ length: n }, (_, k) => {
        const s = r.range(0.13, 0.19);
        const one = cry(r, { s, hz: (t) => f * (1.08 - 0.22 * t), loud: swell(0.1, 0.5), tones: 22, beak: [[1250, 420, 1], [2500, 600, 0.55], [600, 250, 0.4]], rough: [88, 0.3], breath: 0.3, waver: 0.05 }); // prettier-ignore
        return [one, s + r.range(0.05, 0.12), 0.95 ** k * (k ? r.range(0.45, 0.8) : 1)] as const;
      }),
    );
  },
  /** Feral pigeon: a soft rolling coo in two or three parts, deep in the throat. */
  pigeon: (r: Rng) => {
    const f = r.range(245, 300);
    const coo = (s: number, up: number, roll: number): Float32Array =>
      cry(r, { s, hz: (t) => f * (0.94 + up * Math.sin(Math.PI * t)), loud: (t) => Math.sin(Math.PI * t) ** 0.8, tones: 4, beak: [[330, 160, 1], [620, 160, 0.18]], rough: [roll, 0.75], breath: 0.12, waver: 0.02 }); // prettier-ignore
    return row([
      [coo(r.range(0.35, 0.5), 0.1, 21), 0.5, 0.7],
      [coo(r.range(0.55, 0.8), 0.24, 17), r.range(0.75, 0.95), 1],
      [coo(r.range(0.25, 0.4), 0.08, 24), 0.4, r.range(0.3, 0.6)],
    ]);
  },
  /** Rook: a flat, hoarse "kaah". */
  rook: (r: Rng) => {
    const n = r.int(1, 4);
    const f = r.range(330, 420);
    return row(
      Array.from({ length: n }, () => {
        const s = r.range(0.3, 0.48);
        const one = cry(r, { s, hz: (t) => f * (1.05 - 0.16 * t), loud: swell(0.12, 0.35), tones: 14, beak: [[1450, 480, 1], [2700, 700, 0.4], [800, 260, 0.35]], rough: [74, 0.55], breath: 0.75, waver: 0.09 }); // prettier-ignore
        return [one, s + r.range(0.18, 0.4), r.range(0.7, 1)] as const;
      }),
    );
  },
  /** Jackdaw: a short bright "tchack". */
  jackdaw: (r: Rng) => {
    // "kjack": a bark of a fifth of a second that falls, bright and hoarse; alone, or two close together (measured
    // on a recording that is not ours to use)
    const n = r.int(1, 3);
    const f = r.range(500, 580);
    return row(
      Array.from({ length: n }, (_, k) => {
        const s = n > 1 && k === 0 ? r.range(0.12, 0.15) : r.range(0.17, 0.21);
        const one = cry(r, { s, hz: (t) => f * (0.94 + 0.12 * Math.min(1, t * 9)) * (1 - 0.3 * t), loud: (t) => Math.min(1, t / 0.06) * Math.exp(-2.6 * t) * Math.min(1, (1 - t) / 0.2), tones: 19, beak: [[1750, 420, 1], [2450, 420, 0.5], [4700, 700, 0.3], [6300, 1300, 0.55]], rough: [92, 0.35], breath: 0.8, waver: 0.03 }); // prettier-ignore
        return [one, r.next() < 0.6 ? s + 0.02 : r.range(0.42, 0.5), k ? 1 : 0.8] as const;
      }),
    );
  },
  /** Swift: a thin buzzing scream, often two birds together. */
  swift: (r: Rng) => {
    const one = (): Float32Array => {
      const f = r.range(4700, 5300);
      return cry(r, { s: r.range(0.7, 1.3), hz: (t) => f * (0.92 + 0.14 * Math.sin(Math.PI * t ** 0.7)), loud: swell(0.2, 0.4), tones: 1, beak: [[5000, 1500, 1]], rough: [96, 0.8], breath: 0.7, waver: 0.03 }); // prettier-ignore
    };
    return row([
      [one(), r.range(0.15, 0.5), 1],
      [one(), 1, r.range(0.3, 0.6)],
    ]);
  },
} satisfies Record<string, (r: Rng) => Float32Array>;

export type BirdName = keyof typeof CALLS;
type Nth = 2 | 3 | 4;
export type BirdCall = BirdName | `${BirdName}${Nth}`;

/** Every call by its name: `gull`, `gull2`, `gull3` … (each name has a seed of its own). */
export const BIRD_CALLS = Object.fromEntries(
  (Object.keys(CALLS) as BirdName[]).flatMap((b) =>
    Array.from({ length: VARIANTS }, (_, k) => [k ? `${b}${k + 1}` : b, CALLS[b]]),
  ),
) as Record<BirdCall, (r: Rng) => Float32Array>;

/** One of the four takes of a sound: `gull`, `gull2` … ; `u` 0–1. */
export function oneOf<T extends string>(name: T, u: number): T | `${T}${Nth}` {
  const k = Math.min(VARIANTS - 1, Math.floor(u * VARIANTS)) + 1;
  return k === 1 ? name : (`${name}${k}` as `${T}${Nth}`);
}
/** The kind a call belongs to (other sounds: themselves). */
export const kindOf = <T extends string>(name: T): string => name.replace(/\d+$/, '');
