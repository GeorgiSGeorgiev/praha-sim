// Sirens and what drives: the patterns, pitches and rhythms of the sirens were measured on recordings of a Prague
// police car and of fire engines, the tram's motor on a ride of line 1 (docs/SOUND_ROUND_REPORT.md).
import { level, SR } from './samples';
import { arch, call, hum, mix, noise, secs, specks, TAU, type Make } from './synth-kit';

/** A horn loudspeaker: sharp, strongest between one and two thousand Hz. */
const HORN = [1, 0.42, 0.34, 0.16, 0.1];
const horn = (r: Parameters<Make>[0], s: number, hz: (t: number) => number, tones = HORN): Float32Array =>
  call(r, s, hz, () => 1, tones, 0, true);
/** From `lo` to `hi` and back, even to the ear (by octaves). */
const between = (lo: number, hi: number, u: number): number => lo * (hi / lo) ** u;

export const SIRENS = {
  /** Slow howl, up and down in 5.3 s. */
  siren: (r) => horn(r, 10.6, (t) => between(630, 1980, arch((t * 2) % 1) ** 0.85)),
  /** The same quickly, four times a second. */
  sirenyelp: (r) => horn(r, 10, (t) => between(870, 1690, 0.5 - 0.5 * Math.cos(TAU * 43 * t))),
  /** So fast that it is a growl. */
  sirenphaser: (r) => horn(r, 6, (t) => between(800, 1640, 1 - ((t * 84) % 1)), [1, 0.4, 0.25, 0.1]),
  /** Two tones by turns, a fourth apart. */
  sirenhilo: (r) => horn(r, 8, (t) => ((t * 10) % 1 < 0.5 ? 1063 : 798), [1, 0.4, 0.3, 0.2, 0.08]),
  /** The deep one of the fire engines: up and down in 4.9 s, rich in overtones. */
  sirenfire: (r) => horn(r, 9.8, (t) => 620 + 570 * (1 - Math.abs(((t * 4) % 2) - 1)), [1, 0.7, 0.55, 0.4, 0.25, 0.12]), // prettier-ignore
} satisfies Record<string, Make>;

/** Tyres on asphalt or stone over an engine that hums at `hz`. */
const car =
  (hz: number, lo: number, hi: number, engine: number): Make =>
  (r) =>
    mix(
      [noise(r, 9, lo, hi), 1],
      [noise(r, 9, 55, 300), 0.85],
      [hum(9, [[hz, 1], [2 * hz, 0.7], [3 * hz, 0.35], [4 * hz, 0.2]]), engine], // prettier-ignore
    );

/** The sirens on the roofs in their monthly test: a steady tone that swells up and runs down. */
export const sirentest: Make = (r) =>
  call(r, 24, (t) => 416 * Math.min(1, 0.45 + 6 * t, 0.4 + 7 * (1 - t)), (t) => Math.min(1, 12 * t, 9 * (1 - t)), [0.5, 1, 0.8, 0.3, 0.15]); // prettier-ignore

export const ENGINES = {
  car: car(55, 190, 1200, 0.2),
  car2: car(46, 170, 1000, 0.34),
  car3: car(71, 260, 1450, 0.08),
  /** On a wet road the tyres hiss. */
  carwet: (r) =>
    mix([noise(r, 9, 900, 5000), 1], [noise(r, 9, 180, 1100), 0.75], [noise(r, 9, 50, 260), 0.8]),
  /** The motors of a tram: one clear tone that climbs with the speed (here as at 10 m/s). */
  whine: (r) => {
    const s = 7;
    const a = secs(s);
    const k = Math.round(800 * s);
    for (let i = 0; i < a.length; i++) {
      const u = i / a.length;
      const p = TAU * k * u + 0.8 * Math.sin(TAU * 3 * u) + 0.25 * Math.sin(TAU * 41 * u);
      a[i] = (Math.sin(p) + 0.22 * Math.sin(2 * p) + 0.1 * Math.sin(3 * p)) * (0.85 + 0.15 * Math.sin(TAU * 13 * u)); // prettier-ignore
    }
    return mix([level(a), 1], [noise(r, s, 600, 1100), 0.25]);
  },
  /** A bus or a lorry lets the air out of its brakes. */
  airbrake: (r) => {
    const a = noise(r, 0.75, 1500, 6500, false);
    for (let i = 0; i < a.length; i++) {
      const t = i / SR;
      a[i]! *= Math.min(1, t * 90) * Math.exp(-t * 6.5);
    }
    return level(a);
  },
  /** Folding doors: a breath of air, the leaves slide, they stop. */
  doors: (r) => {
    const n = Math.round(1.5 * SR);
    const [hiss, slide, thud] = [noise(r, 1.5, 1800, 6000, false), noise(r, 1.5, 160, 900, false), noise(r, 1.5, 60, 380, false)]; // prettier-ignore
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const end = Math.max(0, t - 1.05);
      a[i] =
        0.3 * hiss[i]! * Math.min(1, t * 60) * Math.exp(-t * 9) +
        0.45 * slide[i]! * arch(t / 1.1) ** 0.7 * (0.8 + 0.2 * Math.sin(TAU * 11 * t)) +
        (t > 1.05 ? 1 * thud[i]! * Math.min(1, end * 300) * Math.exp(-end * 26) : 0);
    }
    return level(a);
  },
  /** A building site from the street: an engine, knocks on steel and wood, now and then. */
  site: (r) => {
    const s = 17;
    const a = specks(r, s, 1.6, [260, 900], 0.09);
    const b = specks(r, s, 0.7, [1100, 2600], 0.16);
    return mix([a, 1], [b, 0.5], [noise(r, s, 60, 420), 0.35], [hum(s, [[38, 1], [76, 0.8], [114, 0.4]]), 0.22]); // prettier-ignore
  },
} satisfies Record<string, Make>;
