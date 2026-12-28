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
   * The electric motors of a tram and their gears (here at WHINE_MS; the pitch follows the speed). It was heard as the
   * wind howling (user 2026-12-28): the tones swam and swelled, with a band of noise round them. Measured on a KT8D5
   * pulling away: one narrow line 20 dB clear of the noise, its double 14 dB below it, a steady line of the slower
   * gears; it swells by hardly 3 dB. So one motor leads and the others, a hair off it, only make it shimmer.
   */
  whine: (r) => {
    const s = 11;
    const a = secs(s);
    const n = a.length;
    // [part of the tone, how loud]: the teeth of the motor's pinion, its double, the wheels of the slower gears
    const lines = [[1, 1], [2, 0.2], [3, 0.08], [0.5, 0.3], [0.29, 0.34], [0.145, 0.22], [0.79, 0.1], [1.21, 0.09]] as const; // prettier-ignore
    for (const [m, own] of [1, 1.0031, 0.9958, 1.0074].entries()) {
      const shake = noise(r, s, 3, 30);
      const loud = [1, 0.12, 0.09, 0.06][m]!;
      for (const [part, g] of lines) {
        const k = Math.round(WHINE_HZ * own * part * s);
        const ph = r.range(0, TAU);
        // (a little roughness, as teeth have it; no swell)
        for (let i = 0; i < n; i++) a[i]! += loud * g * Math.sin((TAU * k * i) / n + ph + 0.2 * shake[i]!);
      }
    }
    return mix([level(a), 1], [noise(r, s, 0.12 * WHINE_HZ, 0.45 * WHINE_HZ), 0.1]);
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
