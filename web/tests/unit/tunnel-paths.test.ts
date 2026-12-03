import { describe, expect, it } from 'vitest';
import { dedupeRuns, resample, runLength, straighten } from '../../src/render/agents/tunnel-paths';

const line = (x0: number, z0: number, x1: number, z1: number, y = -20, step = 5): number[] => {
  const n = Math.max(Math.round(Math.hypot(x1 - x0, z1 - z0) / step), 1);
  const p: number[] = [];
  for (let i = 0; i <= n; i++) p.push(x0 + ((x1 - x0) * i) / n, y, z0 + ((z1 - z0) * i) / n);
  return p;
};
const run = (pts: number[], color = 0x8a9bb0) => ({ pts, rx: 3.6, ry: 3.6, color });

describe('x-ray tunnel paths', () => {
  it('draws a tunnel shared by several route variants once', () => {
    // three GTFS shapes along one tunnel, a metre or two apart, with wobbly heights
    const wobble = (dz: number) =>
      line(0, dz, 400, dz).map((v, i) => (i % 3 === 1 ? v + Math.sin(i) * 0.6 : v));
    const out = dedupeRuns([run(wobble(0)), run(wobble(1.5)), run(wobble(-2))]);
    expect(out).toHaveLength(1);
    expect(runLength(out[0]!.pts)).toBeGreaterThan(395);
    expect(out[0]!.pts.length / 3).toBeLessThanOrEqual(4); // straight: a handful of points, not 80
  });

  it('keeps a branch where it leaves the trunk, joined to it, and other kinds apart', () => {
    const trunk = line(0, 0, 400, 0);
    const branch = [...line(0, 0, 200, 0), ...line(200, 0, 300, 100).slice(3)];
    const metro = line(0, 0, 400, 0, -20);
    const out = dedupeRuns([run(trunk), run(branch), run(metro, 0x00a562)]);
    expect(out).toHaveLength(3);
    const b = out.find((r) => r.color !== 0x00a562 && runLength(r.pts) < 300)!;
    expect(Math.hypot(b.pts[0]! - 200, b.pts[2]!)).toBeLessThan(5); // starts on the trunk
  });

  it('resamples evenly and straightens within the tolerance', () => {
    const p = resample(line(0, 0, 100, 0, 0, 7));
    expect(p.length / 3).toBe(26);
    expect(straighten(p)).toEqual([0, 0, 0, 100, 0, 0]);
  });
});
