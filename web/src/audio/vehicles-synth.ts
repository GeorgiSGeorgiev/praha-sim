// What drives. The tram's motor tone was measured on a ride of line 1 and on starts and stops of a T3
// (docs/SOUND_ROUND_REPORT.md).
import { level, SR } from './samples';
import { arch, hum, mix, noise, secs, TAU, type Make } from './synth-kit';

/** Tyres on asphalt or stone over an engine that hums at `hz`. */
const car =
  (hz: number, lo: number, hi: number, engine: number): Make =>
  (r) =>
    mix(
      [noise(r, 9, lo, hi), 1],
      [noise(r, 9, 55, 300), 0.85],
      [hum(9, [[hz, 1], [2 * hz, 0.7], [3 * hz, 0.35], [4 * hz, 0.2]]), engine], // prettier-ignore
    );

/** The motors' tone, about 100 Hz for each metre a second (T3, from its starts and stops on a recording). */
export const WHINE_MS = 10;
const WHINE_HZ = 1000;

export const ENGINES = {
  car: car(55, 190, 1200, 0.2),
  car2: car(46, 170, 1000, 0.34),
  car3: car(71, 260, 1450, 0.08),
  /** On a wet road: the same car, and the water its tyres throw, soft and without a hard edge. */
  carwet: (r) => {
    const spray = noise(r, 9, 650, 2100);
    const wave = noise(r, 9, 0.6, 4);
    for (let i = 0; i < spray.length; i++) spray[i]! *= 0.8 + 0.4 * wave[i]!;
    return mix([noise(r, 9, 190, 1100), 1], [noise(r, 9, 55, 300), 0.8], [spray, 0.62], [hum(9, [[55, 1], [110, 0.7], [165, 0.35]]), 0.16]); // prettier-ignore
  },
  /**
   * The electric motors of a tram and their gears (here at WHINE_MS; the pitch follows the speed): each of the four
   * a hair off the others and never quite steady, so that they beat and shimmer, with the growl of the gears below.
   */
  whine: (r) => {
    const s = 11;
    const a = secs(s);
    const n = a.length;
    const wander = Array.from({ length: 4 }, () => noise(r, s, 0.5, 9));
    const own = [1, 1.0072, 0.9913, 1.0151];
    for (let m = 0; m < 4; m++) {
      const k = Math.round(WHINE_HZ * own[m]! * s);
      const w = wander[m]!;
      const w2 = wander[(m + 1) % 4]!;
      for (let i = 0; i < n; i++) {
        const p = (TAU * k * i) / n + 2.6 * w[i]!;
        const g = 0.6 + 0.7 * w2[i]!;
        a[i]! += g * (Math.sin(p) + 0.14 * Math.sin(2 * p + 1) + 0.05 * Math.sin(3 * p));
      }
      // a quarter and a half of the tone: the slower wheels of the gear
      const [q, h] = [Math.round(0.29 * k), Math.round(0.49 * k)];
      for (let i = 0; i < n; i++)
        a[i]! +=
          0.2 * Math.sin((TAU * q * i) / n + 3 * w2[i]!) + 0.12 * Math.sin((TAU * h * i) / n + 2 * w[i]!);
    }
    return mix([level(a), 1], [noise(r, s, 0.8 * WHINE_HZ, 1.25 * WHINE_HZ), 0.22], [noise(r, s, 0.15 * WHINE_HZ, 0.5 * WHINE_HZ), 0.2]); // prettier-ignore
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
} satisfies Record<string, Make>;
