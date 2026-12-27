// The computer-made sounds of the city, from sines and noise (more in metal.ts, vehicles-synth.ts, bird-calls.ts). A
// recording can take the place of any of them (recordings.ts). Loops end where they begin. Plain arrays at SR samples a second, so tests can listen too.
import { Rng } from '../core/rng';
import { BIRD_CALLS } from './bird-calls';
import { bell, METAL } from './metal';
import { level, SR } from './samples';
import {
  call,
  gurgle,
  hum,
  knocks,
  lay,
  mix,
  noise,
  pluck,
  secs,
  specks,
  strike,
  tune,
  TAU,
  type Make,
} from './synth-kit';
import { MACHINES, steamhorn } from './machines';
import { buzzer, closing, octave, SIRENS, sirentest, steady } from './sirens';
import { jingle, musicbox } from './tunes';
import { ENGINES } from './vehicles-synth';

export { bell, SR };

/** Beats of the blades over a turbine. */
function rotor(r: Rng, hz: number): Float32Array {
  const s = Math.round(8 * hz) / hz;
  const a = noise(r, s, 60, 700);
  for (let i = 0; i < a.length; i++) a[i]! *= 0.25 + 0.75 * (0.5 + 0.5 * Math.cos((TAU * hz * i) / SR)) ** 4;
  return mix([a, 1], [hum(s, [[hz * 2, 0.5], [610, 0.12]]), 0.35]); // prettier-ignore
}

/** A lorry's or a bus's engine. */
// prettier-ignore
const heavy: Make = (r) => mix([noise(r, 8, 60, 700), 1], [noise(r, 8, 700, 2200), 0.2], [hum(8, [[34, 1], [68, 0.9], [102, 0.5], [136, 0.3]]), 0.6]);

const { airbrake, doors, ...RUNNING } = ENGINES;

const LOOPS = {
  ...RUNNING,
  ...SIRENS,
  ...MACHINES,
  // wheels on rails: a dark roll, little above it (the motors have a sound of their own: whine)
  tram: (r) => mix([noise(r, 11, 45, 170), 1], [noise(r, 11, 170, 600), 0.42], [noise(r, 11, 600, 1600), 0.09], [hum(11, [[92, 1], [184, 0.4]]), 0.14], [knocks(r, 11, 1.4, [120, 260], [0.02, 0.05], 0.05), 0.22]), // prettier-ignore
  train: (r) => mix([noise(r, 12, 30, 320), 1], [noise(r, 12, 320, 1500), 0.4], [hum(12, [[60, 1], [120, 0.6], [241, 0.3]]), 0.35], [specks(r, 12, 5, [120, 220], 0.06), 0.4]), // prettier-ignore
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
  motor: (r) => mix([hum(9, [[42, 1], [84, 0.8], [126, 0.4], [168, 0.25]]), 1], [noise(r, 9, 200, 1500), 0.5]), // prettier-ignore
  rotor: (r) => rotor(r, 15.7),
  // the buskers and the markets play tunes of our own
  guitar: (r) => tune(r, 19.2, 0.6, [0, 3, 5, 7, 10, 12, 15, 17], [57, 53, 48, 55], (f) => pluck(r, f, 1.4), (f) => pluck(r, f, 1.8)), // prettier-ignore
  musicbox,
  jingle,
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
  // two soft notes of our own before a stop is announced
  chime: () => {
    const a = secs(1.5);
    lay(a, strike(659, 1.4, [[1, 1, 0.45], [2, 0.18, 0.2]]), 0, 0.9); // prettier-ignore
    lay(a, strike(523, 1.0, [[1, 1, 0.45], [2, 0.18, 0.2]]), 0.38, 0.9); // prettier-ignore
    return level(a);
  },
  horn: (r) => call(r, 0.55, () => 415, (t) => Math.min(1, 12 * t, 12 * (1 - t)), [1, 0.7, 0.5, 0.3, 0.2]), // prettier-ignore
  steamhorn,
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
  ...METAL,
  airbrake,
  doors,
  // doors that close: the warning first (each type of tram its own, and the suburban trains)
  closet3: (r) => closing(r, 4.1, buzzer(), doors(r)),
  close15: (r) => closing(r, 3.9, steady(), doors(r)),
  closetrain: (r) => closing(r, 4.6, octave(), doors(r)),
  sirentest,
  ...BIRD_CALLS,
} satisfies Record<string, Make>;

export type LoopName = keyof typeof LOOPS;
export type OnceName = keyof typeof ONCE;
export type SoundName = LoopName | OnceName;
export const LOOP_NAMES = Object.keys(LOOPS) as LoopName[];
export const ONCE_NAMES = Object.keys(ONCE) as OnceName[];

/** Is there a computer-made one of this name? */
export const isMade = (name: string): boolean => name in LOOPS || name in ONCE;

/** The samples of a sound (always the same ones). */
export function make(name: SoundName): Float32Array {
  const f = ((LOOPS as Record<string, Make>)[name] ?? (ONCE as Record<string, Make>)[name])!;
  let seed = 7;
  for (const c of name) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  return f(new Rng(seed));
}
