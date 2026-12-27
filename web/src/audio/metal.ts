// Struck metal: church bells, the bells and the cock of the Astronomical Clock, gongs. Pitches, strengths and times to
// die away were measured on recordings (St Adalbert's in the New Town, the clock itself: docs/SOUND_ROUND_REPORT.md).
import { level, SR } from './samples';
import { call, mix, noise, room, strike, type Make } from './synth-kit';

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

/**
 * The tones of a real bell, St Adalbert's (measured on its recording, CC0; strike note 590 Hz): beside the few the
 * books name there are many more, and those that make its stroke sound like bronze die away within half a second.
 */
const BRONZE: readonly Part[] = [
  [0.71, 0.36, 4.6], [1.294, 0.23, 1.35], [2, 1, 0.42], [2.685, 0.07, 0.95], [2.816, 0.15, 0.53], [2.957, 0.16, 0.52],
  [3.27, 0.075, 0.53], [3.378, 0.075, 0.7], [3.74, 0.16, 0.25], [3.774, 0.1, 0.36], [3.825, 0.12, 0.41], [4.324, 0.23, 0.33],
  [4.743, 0.32, 0.27], [4.944, 0.05, 0.39], [5.2, 0.065, 0.24], [5.687, 0.09, 0.2], [6.55, 0.06, 0.4], [6.99, 0.06, 0.22],
  [8.2, 0.08, 0.2], [9.6, 0.05, 0.13], [11.3, 0.045, 0.1], [13.2, 0.035, 0.08],
]; // prettier-ignore

/**
 * A church bell by its strike note. A larger bell is the same bell slower: its tones lie lower and last longer. The
 * heavy ones have a fuller hum and prime under them. (The lighter ones ring from recordings: ringing.ts.)
 */
export function bell(hz: number, seconds = Math.min(11, Math.max(5, 7 * (300 / hz) ** 0.5))): Float32Array {
  const slow = Math.min(3.2, (590 / hz) ** 0.72);
  const heavy = Math.min(1, Math.max(0, (420 - hz) / 250));
  const parts = BRONZE.map(([k, g, d]): Part => [k, g, d * slow]);
  parts.push(
    [0.5, 0.2 + 0.4 * heavy, 2.6 * slow],
    [1, 0.12 + 0.4 * heavy, 1.3 * slow],
    [1.51, 0.1, 0.6 * slow],
  );
  return room(cast(hz, seconds, parts, 0.42), 1.2, 0.16, false).slice(0, Math.round(seconds * SR));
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
