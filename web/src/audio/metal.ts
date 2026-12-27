// Struck metal: church bells, the bells and the cock of the Astronomical Clock, gongs. Pitches, strengths and times to
// die away were measured on recordings (St Adalbert's in the New Town, the clock itself: docs/SOUND_ROUND_REPORT.md).
import { level, SR } from './samples';
import { call, mix, noise, strike, type Make } from './synth-kit';

type Part = readonly [ratio: number, strength: number, seconds: number];

/**
 * A real bell is never quite round: each of its tones is a close pair, and the two beat slowly against each other.
 * The clapper adds a short knock.
 */
function cast(hz: number, s: number, parts: readonly Part[], knock: number, wide = 0.0011): Float32Array {
  const pairs = parts.flatMap(([k, g, d], i): Part[] => {
    const w = wide * (1 + ((i * 7) % 5) / 3);
    return [
      [k, g, d],
      [k * (1 + w), g * 0.45, d * 0.9],
    ];
  });
  const a = strike(hz, s, pairs);
  const n = Math.min(a.length, Math.round(0.03 * SR));
  let [low, x] = [0, 1];
  for (let i = 0; i < n; i++) {
    x = (x * 16807) % 2147483647; // (its own small noise: a bell is made from its pitch alone)
    low += 0.45 * ((x / 1073741824 - 1) * 1 - low);
    a[i]! += knock * low * (1 - i / n) ** 3;
  }
  return level(a);
}

/** A church bell by its strike note: hum, prime, minor third, fifth, octave and above. */
export function bell(hz: number, seconds = 7): Float32Array {
  // a small bell dies away sooner
  const d = Math.min(1.4, Math.max(0.45, (300 / hz) ** 0.5));
  return cast(
    hz,
    seconds,
    [
      [0.5, 0.5, 5 * d],
      [1, 0.72, 2.6 * d],
      [1.19, 0.55, 2.1 * d],
      [1.51, 0.35, 1.1 * d],
      [2, 1, 1.35 * d],
      [2.13, 0.34, 0.8 * d],
      [2.55, 0.28, 0.6 * d],
      [3.02, 0.36, 0.55 * d],
      [4.12, 0.24, 0.34 * d],
      [5.4, 0.15, 0.2 * d],
      [6.7, 0.09, 0.13 * d],
    ],
    0.3,
  );
}

export const METAL = {
  /** The small bell in the hand of Death. */
  deathbell: () =>
    cast(911, 2.4, [[1, 1, 0.9], [2.1, 0.56, 0.42], [2.44, 0.45, 0.3], [3.03, 0.12, 0.2], [4, 0.45, 0.16], [5.93, 0.22, 0.08]], 0.2), // prettier-ignore
  /** The bell of the tower that counts the hours. */
  hourbell: () =>
    cast(336, 5.5, [[1, 0.62, 3], [2.47, 0.56, 1.5], [4.375, 1, 0.75], [6.71, 0.45, 0.4], [9.4, 0.22, 0.2], [12.4, 0.1, 0.1]], 0.28), // prettier-ignore
  /** The cock: bellows blow a pipe, first a short arch, then a rise and a long wheezing fall. */
  cock: (r) => {
    const pipe = [1, 0.55, 0.42, 0.2, 0.12];
    const one = call(r, 0.46, (t) => 435 + 235 * Math.sin(Math.PI * t) ** 0.8, (t) => Math.min(1, 14 * t, 9 * (1 - t)), pipe, 0.1); // prettier-ignore
    const up = call(r, 0.36, (t) => 440 + 170 * t, (t) => Math.min(1, 12 * t, 8 * (1 - t)), pipe, 0.12); // prettier-ignore
    const fall = call(r, 1.75, (t) => 645 - 195 * t ** 0.8 + 9 * Math.sin(38 * t), (t) => Math.min(1, 14 * t) * (1 - t) ** 0.6, pipe, 0.2); // prettier-ignore
    const a = new Float32Array(Math.round(5 * SR));
    for (const [b, at, g] of [
      [one, 0, 0.9],
      [up, 2.75, 0.8],
      [fall, 3.2, 1],
    ] as const)
      // prettier-ignore
      for (let i = 0; i < b.length && i + at * SR < a.length; i++) a[Math.round(at * SR) + i]! += b[i]! * g;
    return level(a);
  },
  /** Tram bells, if their recordings do not come: a hammer beats thirty times a second on a steel gong. */
  trambell: (r) => gong(r, 2484, 9),
  trambell15: (r) => gong(r, 2440, 7),
  trambell52: (r) => gong(r, 2516, 11),
} satisfies Record<string, Make>;

function gong(r: Parameters<Make>[0], hz: number, times: number): Float32Array {
  const one = strike(hz, 0.55, [[0.69, 0.5, 0.05], [1, 1, 0.07], [1.36, 0.4, 0.06], [1.4, 0.35, 0.09], [1.757, 0.5, 0.06], [2.165, 0.75, 0.05], [2.26, 0.4, 0.07], [2.586, 0.55, 0.04], [3.17, 0.25, 0.03]]); // prettier-ignore
  const a = new Float32Array(one.length + Math.round(times * 0.046 * SR));
  let at = 0;
  for (let k = 0; k < times; k++) {
    const g = r.range(0.65, 1);
    const o = Math.round(at * SR);
    for (let i = 0; i < one.length && o + i < a.length; i++) a[o + i]! += one[i]! * g;
    at += r.range(0.033, 0.055);
  }
  return mix([level(a), 1], [noise(r, 0.02, 1500, 7000, false), 0.15]);
}
