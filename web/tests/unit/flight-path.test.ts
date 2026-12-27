// The flyovers' way (core/flight-path.ts) over a made-up city: houses of 10 to 40 m, some towers and thin spires. It never comes
// near anything, climbs and turns gently, and nothing on it jumps.
import { describe, expect, it } from 'vitest';
import { AIR, Circle, Flight, FlightPath, GAZE, leastHeight, sample, STEP } from '../../src/core/flight-path';
import { LOOP, SCENES, SIGHTS } from '../../src/core/flight-route';

const hash = (i: number, j: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const ground = (x: number, z: number): number => 190 + 25 * Math.sin(x / 900) + 18 * Math.cos(z / 700);
const roof = (x: number, z: number): number => {
  const [i, j] = [Math.floor(x / 40), Math.floor(z / 40)];
  const h = hash(i, j);
  const [u, v] = [x - 40 * i, z - 40 * j];
  // streets between the houses, spires of 6 m on some, now and then a tower of 90 m
  const street = u < 8 || v < 8;
  const spire = h > 0.93 && Math.abs(u - 24) < 3 && Math.abs(v - 24) < 3;
  return ground(x, z) + (h > 0.995 ? 90 : street ? 0 : 10 + 30 * h + (spire ? 35 : 0));
};

describe('the flyover', () => {
  it('goes round in equal steps, with wide curves and closed', () => {
    const p = sample(LOOP);
    const n = p.length / 3;
    let sharpest = 0;
    for (let i = 0; i < n; i++) {
      const at = (k: number): [number, number] => [p[3 * ((i + k) % n)]!, p[3 * ((i + k) % n) + 1]!];
      const [a, b, c] = [at(0), at(1), at(2)];
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(STEP, 0);
      const t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
      sharpest = Math.max(sharpest, Math.abs(t - 2 * Math.PI * Math.round(t / (2 * Math.PI))) / STEP);
    }
    // no curve tighter than 90 m
    expect(1 / sharpest).toBeGreaterThan(90);
  });

  it('is over everything on the whole way, and turns and climbs gently', () => {
    const path = new FlightPath(LOOP, roof, ground);
    const V = 22;
    const f = new Flight(path, SIGHTS, roof, ground, 0, V);
    const dt = 1 / 30;
    let was = [...f.pos];
    let v0: number[] | null = null;
    for (let s = 0; s < path.length + 200; s += V * dt) {
      f.step(dt);
      const [x, y, z] = f.pos;
      expect(y - roof(x, z), `at ${x.toFixed()},${z.toFixed()}`).toBeGreaterThan(AIR - 3);
      expect(Math.abs(f.turning)).toBeLessThanOrEqual(GAZE.v + 1e-9);
      const v = f.pos.map((q, k) => (q - was[k]!) / dt);
      expect(Math.abs(v[1]!)).toBeLessThan(V * 0.26);
      if (v0) expect(Math.hypot(...v.map((q, k) => q - v0![k]!))).toBeLessThan(0.8);
      [was, v0] = [[...f.pos], v];
    }
  });

  it('circles over everything too', () => {
    for (const s of SCENES) {
      const c = new Circle(s, roof, ground);
      for (let u = 0; u <= 1; u += 0.01) {
        c.go(u);
        expect(c.pos[1]).toBeGreaterThanOrEqual(leastHeight(roof, c.pos[0], c.pos[2]) - 1);
      }
    }
  });
});
