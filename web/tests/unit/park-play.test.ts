// People at leisure in the parks: on open grass, apart from each other, by day and weather.
import { describe, expect, it } from 'vitest';
import { GROUNDS, outNow, PLAY, ROOM_M, roam, settle } from '../../src/core/park-play';

describe('park play', () => {
  it('settles only where the whole ground is open, and never in each other', () => {
    for (const g of GROUNDS) {
      const open = (x: number, z: number) => Math.hypot(x - g.x, z - g.z) < g.r && x > g.x - 0.3 * g.r;
      const got = settle(g, open);
      for (const [i, a] of got.entries()) {
        for (let q = 0; q < 12; q++) {
          const t = (q * Math.PI) / 6;
          const r = ROOM_M[a.play] * 0.9;
          expect(open(a.x + r * Math.cos(t), a.z + r * Math.sin(t))).toBe(true);
        }
        for (const b of got.slice(i + 1))
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(ROOM_M[a.play] + ROOM_M[b.play]);
      }
      expect(settle(g, open)).toEqual(got);
      expect(settle(g, () => false)).toHaveLength(0);
    }
  });
  it('nobody plays at night or in the rain, few when it is cold', () => {
    const fine = { day: 0.6, temp: 22, rain: 0, wind: 2 };
    expect(outNow(fine, PLAY.ball)).toBe(1);
    expect(outNow({ ...fine, day: 1.2 }, PLAY.ball)).toBe(0);
    expect(outNow({ ...fine, rain: 2 }, PLAY.dogs)).toBe(0);
    expect(outNow({ ...fine, temp: 2 }, PLAY.ball)).toBe(0);
    expect(outNow({ ...fine, temp: 2 }, PLAY.dogs)).toBe(1);
  });
  it('runs about within its room, without jumps', () => {
    const o = { x: 0, z: 0, h: 0, v: 0 };
    let [px, pz] = [NaN, NaN];
    for (let t = 0; t < 200; t += 0.1) {
      roam(t, 3, 0.4, 10, 2.5, o);
      expect(Math.hypot(o.x, o.z)).toBeLessThan(10.1);
      if (t) expect(Math.hypot(o.x - px, o.z - pz)).toBeLessThan(0.9);
      [px, pz] = [o.x, o.z];
    }
  });
});
