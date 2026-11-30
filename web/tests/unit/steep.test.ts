import { describe, expect, it } from 'vitest';
import { KIND, Out, ROLE_TOWER, ROLE_UPPER } from '../../src/render/worker/mesh-out';
import { steepFace, upperRole } from '../../src/render/worker/steep';

const FACADE = new Uint8Array(32); // bay width 0 -> 3 m default

/** Newell normal of a polygon given as flat xz and heights. */
function newell(xz: number[], ys: number[]): [number, number, number] {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  const n = ys.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    nx += (ys[i]! - ys[j]!) * (xz[2 * i + 1]! + xz[2 * j + 1]!);
    ny += (xz[2 * i + 1]! - xz[2 * j + 1]!) * (xz[2 * i]! + xz[2 * j]!);
    nz += (xz[2 * i]! - xz[2 * j]!) * (ys[i]! + ys[j]!);
  }
  return [nx, ny, nz];
}

function run(xz: number[], ys: number[], yr = 10) {
  const o = new Out();
  const [nx, ny, nz] = newell(xz, ys);
  steepFace(o, xz, ys, [], nx, ny, nz, 0, yr, 0, FACADE);
  return o.take();
}

describe('steep roof faces', () => {
  it('draw a vertical face from both sides, each copy front-facing towards its normal', () => {
    // a 6 m wide vertical face in the plane z = 0, from y 10 to 16
    const m = run([0, 0, 6, 0, 6, 0, 0, 0], [10, 10, 16, 16]);
    expect(m.index.length).toBe(12); // 2 triangles × 2 sides
    for (let t = 0; t < m.index.length; t += 3) {
      const [a, b, c] = [m.index[t]!, m.index[t + 1]!, m.index[t + 2]!];
      const p = (i: number) => [m.position[3 * i]!, m.position[3 * i + 1]!, m.position[3 * i + 2]!];
      const [pa, pb, pc] = [p(a), p(b), p(c)];
      const e1 = pb.map((v, k) => v - pa[k]!);
      const e2 = pc.map((v, k) => v - pa[k]!);
      const gz = e1[0]! * e2[1]! - e1[1]! * e2[0]!;
      expect(Math.sign(gz)).toBe(Math.sign(m.normal[3 * a + 2]!));
    }
    expect(m.kind.every((k) => k === KIND.wall)).toBe(true);
  });

  it('keep a spire face that narrows to a point as roof', () => {
    // a triangle leaning slightly back: base 4 m at y 20, apex at y 40 set back 2 m
    const m = run([0, 0, 4, 0, 2, -2], [20, 20, 40], 20);
    expect(m.kind.every((k) => k === KIND.roof)).toBe(true);
    expect(m.normal[1]).toBeGreaterThan(0); // the front copy's normal points up
  });

  it('give tall slim volumes above the eave the tower role', () => {
    expect(upperRole(50, 8, 0, 10)).toBe(ROLE_TOWER);
    expect(upperRole(16, 8, 0, 10)).toBe(ROLE_UPPER); // one storey above the eave
    expect(upperRole(50, 30, 0, 10)).toBe(ROLE_UPPER); // too wide for a tower
  });
});
