// Umbrellas over people walking in the rain: a small batch of their own beside the people (as the dogs and
// prams), so everyone else does not run their vertices. Who has one follows from the agent id; the share
// grows with the rain (sim/weather-effects.ts), and each opens over its own part of that growth.
import { EFFECT, factorsOf, CALM, type SkyState, type WeatherFactors } from '../../sim/weather-effects';
import type { KindLook } from '../../sim/kinds';
import { ModelBatch } from './batch';
import { fixed, GeoBuilder } from './geo-builder';
import { palette } from './ped-look';

/** Mostly dark ones, some bright (estimate). */
const COLORS = palette([0x17181b, 0x1d2a44, 0x23262b, 0x7a1f28, 0x17181b, 0x2f5d5a, 0xd9c23f, 0x5d6f86]);
/** Share of umbrellas over which one of them opens. */
const OPENING = 0.05;
/** The share grows by this much a second at most: one opens in about half a second. */
const GROWS = 0.1;
/** aPose.z of a person holding one (person-pose.ts). */
export const HOLDS_UMBRELLA = 2;

function shape(length: number, width: number) {
  const b = new GeoBuilder();
  b.set(1, fixed(0x2a2c30));
  // (upright from the hand, past the right side of the head)
  b.beam([0.27, 1.0, 0.155], [0.16, 2.12, 0.14], 0.018);
  b.set(1, null);
  b.lathe(
    0.16,
    0.14,
    0.52,
    0.52,
    [
      [1, 1.84],
      [0.86, 1.95],
      [0.5, 2.05],
      [0.06, 2.1],
    ],
    8,
  );
  return b.build(length, 1.72, width);
}

export class Umbrellas {
  readonly batch: ModelBatch;
  /** Share of walkers under one now. */
  private share = 0;
  /** ... and where that goes (the simulation's message comes once a second). */
  private aim = 0;
  private last = 0;
  private readonly f: WeatherFactors = { ...CALM };

  constructor(
    readonly capacity: number,
    look: KindLook,
  ) {
    this.batch = new ModelBatch(capacity, 'agents-umbrellas', shape(look.length, look.width));
  }

  setWeather(sky: SkyState): void {
    this.aim = Math.min(EFFECT.heavy_rain.umbrella, factorsOf(sky, this.f).umbrella);
  }

  /** Every frame: the first ones open, then more and more. */
  update(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const d = this.aim - this.share;
    this.share += Math.sign(d) * Math.min(Math.abs(d), dt * GROWS);
  }

  /** How far person `id` has theirs open (0–1). */
  open(id: number): number {
    if (this.share < 0.01) return 0;
    const r = (Math.imul(id, 0x9e3779b1) >>> 16) / 65536;
    return Math.min(1, Math.max(0, (this.share - r) / OPENING));
  }

  push(look: KindLook, x: number, y: number, z: number, h: number, id: number, hi: number): void {
    if (this.batch.n < this.capacity) this.batch.push(look, x, y, z, h, COLORS, (id >> 5) & 7, 0, hi);
  }
}
