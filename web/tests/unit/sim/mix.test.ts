import { describe, expect, it } from 'vitest';
import { HOURLY_WEIGHT, Mix, MIX_KINDS } from '../../../src/sim/traffic/mix';
import { parseLogistics } from '../../../src/sim/data/logistics';
import { isCarKind, isRareCar, KIND, RARE_CARS } from '../../../src/sim/kinds';
import { carBodyFor, everydayCar, RARE_ONE_IN } from '../../../src/sim/traffic/car-mix';
import { Rng } from '../../../src/core/rng';

const morning = [0, 0, 0, 0, 0, 0.1, 0.2, 0.2, 0.2, 0.1, 0.1, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const data = parseLogistics({
  version: 1,
  profiles: {
    'supermarket-deliveries': { share: morning, days: [], estimate: true },
    'centre-shop-van-deliveries': { share: morning, days: [], estimate: true },
    'parcel-vans': { share: morning, days: [], estimate: true },
  },
  mix: {
    values: {
      vans_up_to_3_5_t: 0.12,
      rigid_3_5_to_7_5_t: 0.01,
      rigid_7_5_to_12_t: 0.006,
      rigid_over_12_t: 0.004,
      articulated_trucks: 0.005,
    },
    estimate: true,
  },
  sites: [],
});

describe('vehicle mix', () => {
  it('follows the delivery profiles by hour within 10 % and keeps the daily shares', () => {
    const mix = new Mix(data);
    const rng = new Rng(4);
    const vanIdx = MIX_KINDS.indexOf(KIND.van);
    const lorryIdx = MIX_KINDS.indexOf(KIND.truck18);
    for (const h of [3, 7, 10, 15]) {
      mix.setHour(h + 0.5);
      const n = 200_000;
      let vans = 0;
      let lorries = 0;
      for (let k = 0; k < n; k++) {
        const kind = mix.pick(rng.next());
        if (kind === KIND.van) vans++;
        if (kind === KIND.truck18) lorries++;
      }
      const f = 1 - HOURLY_WEIGHT + HOURLY_WEIGHT * morning[h]! * 24;
      expect(Math.abs(vans / n / (0.1 * f) - 1)).toBeLessThan(0.1);
      expect(Math.abs(lorries / n / (0.01 * f) - 1)).toBeLessThan(0.1);
      expect(mix.share(vanIdx)).toBeCloseTo(0.1 * f, 6);
      expect(mix.share(lorryIdx)).toBeCloseTo(0.01 * f, 6);
    }
    // the day's mean share is the daily share
    let sum = 0;
    for (let h = 0; h < 24; h++) {
      mix.setHour(h + 0.5);
      sum += mix.share(vanIdx);
    }
    expect(sum / 24).toBeCloseTo(0.1, 6);
  });

  it("takes a link's lorry share from the macro heavy class", () => {
    const mix = new Mix();
    mix.setHour(10);
    const rng = new Rng(7);
    const lorries = (heavy: number): number => {
      let n = 0;
      for (let i = 0; i < 40000; i++) {
        const k = mix.pick(rng.next(), heavy);
        if (k === KIND.truck || k === KIND.truck18 || k === KIND.tractor) n++;
      }
      return n / 40000;
    };
    const base = lorries(-1);
    expect(lorries(0)).toBe(0);
    expect(lorries(0.06) / base).toBeGreaterThan(2.3);
    expect(lorries(0.06) / base).toBeLessThan(4);
    expect(lorries(0.9)).toBeLessThan(base * 6.5); // capped
  });

  it('falls back to the published split without logistics.json', () => {
    const mix = new Mix();
    expect(mix.daily.reduce((a, b) => a + b, 0)).toBeCloseTo(0.159, 6);
    expect(isCarKind(mix.pick(0.999))).toBe(true);
  });

  it('has cars of several bodies, a rare guest now and then, classics and open ones only in the fair season', () => {
    const N = 200_000;
    for (const fair of [true, false]) {
      const n = new Map<number, number>();
      for (let i = 0; i < N; i++) {
        const k = carBodyFor((i + 0.5) / N, fair);
        expect(isCarKind(k)).toBe(true);
        n.set(k, (n.get(k) ?? 0) + 1);
      }
      const share = (k: number) => (n.get(k) ?? 0) / N;
      const all = RARE_CARS.reduce((s, k) => s + share(k), 0);
      expect(share(KIND.car)).toBeGreaterThan(share(KIND.saloon));
      expect(all).toBeCloseTo(fair ? 1 / RARE_ONE_IN : 0.5 / RARE_ONE_IN, 4);
      expect(share(KIND.roadster) > 0).toBe(fair);
      expect(share(KIND.classicBritish) > 0).toBe(fair);
    }
    // whoever parks has an everyday car
    for (let i = 0; i < 1000; i++) expect(isRareCar(everydayCar(i / 1000))).toBe(false);
  });

  it('sends garbage trucks only in their schedule and gritters only from November to March', () => {
    const waste = [
      0, 0, 0, 0, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ];
    const mix = new Mix(
      parseLogistics({
        version: 1,
        profiles: {
          'waste-collection-prazske-sluzby': {
            share: waste,
            days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
            estimate: true,
          },
          'winter-maintenance-tsk': { share: null, days: [], season: ['11-01', '03-31'], estimate: true },
        },
        sites: [],
      }),
    );
    mix.setTime(2026, 12, 16, 9.5); // Wednesday
    expect(mix.serviceShareOf(KIND.garbage)).toBeGreaterThan(0);
    mix.setTime(2026, 12, 16, 20.5);
    expect(mix.serviceShareOf(KIND.garbage)).toBe(0); // after hours
    mix.setTime(2026, 12, 20, 9.5); // Sunday
    expect(mix.serviceShareOf(KIND.garbage)).toBe(0);
    for (const [m, d, on] of [
      [12, 16, true],
      [1, 20, true],
      [3, 31, true],
      [4, 1, false],
      [7, 15, false],
      [10, 31, false],
      [11, 1, true],
    ] as [number, number, boolean][]) {
      mix.setTime(2026, m, d, 5.5);
      expect(mix.serviceShareOf(KIND.gritter) > 0).toBe(on);
      mix.setTime(2026, m, d, 14.5);
      expect(mix.serviceShareOf(KIND.gritter)).toBe(0); // the early hours only (until M7 weather)
    }
    // without logistics.json the season still holds
    const bare = new Mix();
    bare.setTime(2026, 7, 15, 5.5);
    expect(bare.serviceShareOf(KIND.gritter)).toBe(0);
    // picks reach the service kinds: draws just below the top of the cumulative shares
    mix.setTime(2026, 12, 16, 5.5);
    const rng = new Rng(9);
    const seen = new Set<number>();
    for (let k = 0; k < 400_000; k++) seen.add(mix.pick(rng.next()));
    expect(seen.has(KIND.garbage) && seen.has(KIND.gritter) && seen.has(KIND.sweeper)).toBe(true);
  });
});
