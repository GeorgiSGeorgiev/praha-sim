// Sirens and the warning tones of closing doors. Pitches, rhythms and overtones were measured on recordings of a Prague
// police car, of fire engines, trams and a train (docs/SOUND_ROUND_REPORT.md); no part of those recordings is used.
// What the measuring showed: a siren is almost a pure tone, its overtones 20 to 35 dB softer, blurred by the street.
import { level, SR } from './samples';
import { call, noise, room, TAU, type Make } from './synth-kit';

type Curve = readonly (readonly [at: number, hz: number])[];

/** The pitch along a curve of points, by octaves, softly bent at them. */
function along(c: Curve, u: number): number {
  let k = 1;
  while (k < c.length - 1 && c[k]![0] < u) k++;
  const [a, b] = [c[k - 1]!, c[k]!];
  return a[1] * (b[1] / a[1]) ** Math.min(1, Math.max(0, (u - a[0]) / (b[0] - a[0])));
}

/** Overtones of the loudspeaker on the roof. */
const HORN = [1, 0.03, 0.045, 0.012];
/** The loudspeaker gives most between 1.2 and 2 kHz. */
const horn = (hz: number): number => 0.28 + 0.72 * Math.min(1, Math.max(0, (hz - 760) / 560));

function siren(
  r: Parameters<Make>[0],
  s: number,
  hz: (t: number) => number,
  tones = HORN,
  wet = 0.4,
): Float32Array {
  const a = call(r, s, hz, (t) => horn(hz(t)), tones, 0.004, true);
  return room(a, 0.7, wet, true);
}

/** One swing of the quick howl: up in a bound, a moment at the top, down. */
const YELP: Curve = [[0, 840], [0.1, 1190], [0.22, 1345], [0.34, 1450], [0.48, 1640], [0.54, 1675], [0.7, 1670], [0.78, 1480], [0.86, 1190], [0.94, 940], [1, 840]]; // prettier-ignore
/** One swing of the slow howl (5.3 s): up in two seconds, down in three. */
const WAIL: Curve = [[0, 1000], [0.06, 1390], [0.11, 1620], [0.17, 1800], [0.24, 1910], [0.33, 1985], [0.4, 1960], [0.55, 1710], [0.7, 1440], [0.85, 1190], [1, 1000]]; // prettier-ignore

export const SIRENS = {
  /** The howl of the police: 2.7 swings a second. */
  siren: (r) => siren(r, 10, (t) => along(YELP, (t * 27) % 1)),
  sirenwail: (r) => siren(r, 10.6, (t) => along(WAIL, (t * 2) % 1)),
  /** So fast that it is a growl. */
  sirenphaser: (r) => siren(r, 6, (t) => along(YELP, (t * 84) % 1)),
  /** Two tones by turns, a fourth apart, 0.3 s each. */
  sirenhilo: (r) => siren(r, 9, (t) => ((t * 15) % 1 < 0.5 ? 1063 : 800), [1, 0.035, 0.07, 0.02]),
  /** The deep one of the fire engines: evenly up and down in 4.9 s. */
  sirenfire: (r) =>
    room(call(r, 9.8, (t) => 620 * (1195 / 620) ** (1 - Math.abs(((t * 4) % 2) - 1)), () => 1, [1, 0.09, 0.035, 0.012], 0.004, true), 0.7, 0.4, true), // prettier-ignore
} satisfies Record<string, Make>;

/** Doors that close after a warning: `tone` for `s` seconds, then the leaves slide shut. */
export function closing(
  r: Parameters<Make>[0],
  s: number,
  tone: (t: number) => number,
  shut: Float32Array,
): Float32Array {
  const a = new Float32Array(Math.round(s * SR) + shut.length);
  const n = Math.round(s * SR);
  for (let i = 0; i < n; i++) a[i] = 0.3 * tone(i / SR) * Math.min(1, i / 200, (n - i) / 200);
  for (let i = 0; i < shut.length; i++) a[n + i]! += 0.9 * shut[i]!;
  const air = noise(r, s, 300, 2000, false);
  for (let i = 0; i < n; i++) a[i]! += 0.012 * air[i]!;
  return level(room(a, 0.35, 0.18, false));
}

const sines =
  (...tones: readonly (readonly [number, number])[]) =>
  (t: number): number => {
    let v = 0;
    for (const [hz, g] of tones) v += g * Math.sin(TAU * hz * t);
    return v;
  };
/** T3 and its kin: a buzzer that changes between two tones 6.4 times a second. */
export const buzzer = (): ((t: number) => number) => {
  const [a, b] = [sines([1292, 1], [3876, 0.3], [6460, 0.1]), sines([1796, 1], [5388, 0.3])];
  return (t) => ((t * 6.4) % 1 < 0.5 ? a(t) : b(t));
};
/** 15T and other low-floor trams: one steady high tone. */
export const steady = (): ((t: number) => number) => sines([2863, 1], [2647, 0.09], [5726, 0.04]);
/** The suburban trains (Pesa Elf): a tone and its octave. */
export const octave = (): ((t: number) => number) => sines([1900, 0.7], [3801, 0.8], [5702, 0.15]);

/** A steady tone that swells up and runs down: the sirens on the roofs in their monthly test. */
export const sirentest: Make = (r) =>
  call(r, 24, (t) => 416 * Math.min(1, 0.45 + 6 * t, 0.4 + 7 * (1 - t)), (t) => Math.min(1, 12 * t, 9 * (1 - t)), [0.5, 1, 0.8, 0.3, 0.15]); // prettier-ignore
