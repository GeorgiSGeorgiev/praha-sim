import { describe, expect, it } from 'vitest';
import { Geom } from '../../src/render/landmarks/geom';
import { buildLandmark } from '../../src/render/landmarks/generators';
import { tube } from '../../src/render/landmarks/generators/works-kit';
import { bridge } from '../../src/render/landmarks/scrapers';
import type { Landmark, WorksTank } from '../../src/render/landmarks/types';

const tank = (roof: string): WorksTank => ({
  at: [0, 0],
  r: 11,
  y: 180,
  foot: 180,
  eave: 12,
  top: 17,
  roof,
  wall: '#83A08C',
});
const build = (works: object) => {
  const G = { main: new Geom(), near: new Geom(), far: new Geom() };
  const lm = {
    id: 'w',
    kind: 'works',
    x: 0,
    z: 0,
    ground: 180,
    colours: {},
    materials: {},
    parts: [{ type: 'works', works }],
  };
  buildLandmark(G, lm as unknown as Landmark);
  return G;
};
const points = (g: Geom): [number, number, number][] => {
  const p = g.build().getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]);
};

describe('technical works', () => {
  it.each(['hub', 'bell', 'disc', 'shaft', 'cone', 'flat'])('a tank with roof %s keeps its size', (roof) => {
    const p = points(build({ tanks: [tank(roof)] }).main);
    expect(p.every((v) => v.every(Number.isFinite))).toBe(true);
    const wide = Math.max(...p.map(([x, , z]) => Math.hypot(x, z)));
    expect(wide).toBeGreaterThan(10.9);
    expect(wide).toBeLessThan(11.6);
    const top = Math.max(...p.map(([, y]) => y));
    expect(top).toBeGreaterThan(191.9);
    expect(top).toBeLessThan(198);
  });

  it('a round pipe is as thick as it says, also where it turns down to the ground', () => {
    const g = new Geom();
    tube(g, [[0, 0, 5], [10, 0, 5], [10, 0, 0]], 1, 0, [1, 1, 1]); // prettier-ignore
    const p = points(g);
    expect(p.length).toBeGreaterThan(0);
    for (const [x, y, z] of p) {
      expect(Math.abs(z)).toBeLessThan(0.51);
      expect(x > 9 || Math.abs(y - 5) < 0.51).toBe(true);
    }
  });

  it.each([
    [
      'level, a bend and down',
      [
        [0, 0, 5],
        [19, 0, 5],
        [19.7, 0.3, 5],
        [20, 1, 5],
        [20, 12, 4],
        [20, 12, 0],
      ],
    ],
    [
      'straight up first',
      [
        [0, 0, 0],
        [0, 0, 4],
        [0, 9, 4],
      ],
    ],
  ])('every side of a pipe looks outwards: %s', (_, line) => {
    const g = new Geom();
    tube(g, line, 1, 0, [1, 1, 1]);
    const geo = g.build();
    const [p, n] = [geo.getAttribute('position'), geo.getAttribute('normal')];
    let inward = 0;
    for (let i = 0; i < p.count; i += 3) {
      const c = [0, 1, 2].map(
        (k) => (p.array[i * 3 + k]! + p.array[i * 3 + 3 + k]! + p.array[i * 3 + 6 + k]!) / 3,
      );
      // the nearest point of the middle line
      let best = [Infinity, 0, 0, 0];
      for (let j = 1; j < line.length; j++) {
        const [a, b] = [line[j - 1]!, line[j]!].map(([x, z, y]) => [x!, y!, z!]) as [number[], number[]];
        const d = b.map((v, k) => v - a[k]!);
        const l2 = d.reduce((q, v) => q + v * v, 0);
        const t = Math.min(1, Math.max(0, d.reduce((q, v, k) => q + v * (c[k]! - a[k]!), 0) / l2));
        const o = c.map((v, k) => v - a[k]! - t * d[k]!);
        const r = Math.hypot(...o);
        if (r < best[0]!) best = [r, ...o];
      }
      const dot = [n.getX(i), n.getY(i), n.getZ(i)].reduce((q, v, k) => q + v * best[k + 1]!, 0);
      if (best[0]! > 0.3 && dot < -0.05) inward++;
    }
    expect(inward).toBe(0);
  });

  it('a bridge reaches from the middle to the rim', () => {
    const p = points(bridge(21));
    expect(Math.min(...p.map(([, , z]) => z))).toBeCloseTo(-21, 0);
    expect(Math.max(...p.map(([, , z]) => z))).toBeLessThan(1.2);
  });

  it('small parts are in the band that dissolves, big ones are not', () => {
    const G = build({ tanks: [tank('bell')], lamps: [{ at: [30, 0], y: 180 }] });
    expect(G.near.triangles).toBeGreaterThan(500);
    expect(G.main.triangles).toBeGreaterThan(300);
    expect(G.main.triangles).toBeLessThan(2500);
  });

  it('the side trusses of a bridge arch over the deck and stand on both sides of it', () => {
    const q = { from: [0, 0, 181], to: [0, 60, 181], w: 5.6, h: 4.2, end: 1.4 };
    const p = points(build({ trusses: [q] }).main);
    const top = (z: number) => Math.max(...p.filter((v) => Math.abs(v[2] - z) < 1.5).map((v) => v[1]));
    expect(top(30)).toBeGreaterThan(185);
    expect(top(0)).toBeLessThan(183);
    // nothing in the way of who crosses
    expect(p.filter((v) => Math.abs(v[0]) < 2.4)).toHaveLength(0);
  });

  it('a support ends at its pipe also where the ground dips below it', () => {
    const line = [[0, 0, 185], [0, 60, 185]]; // prettier-ignore
    const posts = [[0, 30, 178, 182, 180]]; // the ground is 3 m lower here than at both ends
    const p = points(build({ pipes: [{ line, d: 0.6, posts }] }).main);
    const support = p.filter((v) => Math.abs(v[2] - 30) < 1).map((v) => v[1]);
    expect(Math.max(...support)).toBeCloseTo(184.72, 1);
  });
});
