import { describe, expect, it } from 'vitest';
import { HOURLY_WEIGHT, Mix, MIX_KINDS } from '../../../src/sim/traffic/mix';
import { parseLogistics } from '../../../src/sim/data/logistics';
import { KIND } from '../../../src/sim/kinds';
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

  it('falls back to the published split without logistics.json', () => {
    const mix = new Mix();
    expect(mix.daily.reduce((a, b) => a + b, 0)).toBeCloseTo(0.159, 6);
    expect(mix.pick(0.999)).toBe(KIND.car);
  });
});
