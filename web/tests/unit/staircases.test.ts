// Staircases: treads where the pipeline put the risers, blocks that carry them (user 2026-12-28: real steps).
import { describe, expect, it } from 'vitest';
import { STAIR, STAIR_LIFT, Staircase, Staircases, type StairRow } from '../../src/core/staircases';
import { BLOCK, blocks } from '../../src/render/props/stair-shapes';

/** Ten steps east, a landing with a corner, ten steps south; 2.4 m wide, 16 cm each. */
const cm = [...Array.from({ length: 10 }, () => 30), 400, ...Array.from({ length: 9 }, () => 30)];
const row: StairRow = [[0, 0, 5, 0, 5, 5], 2.4, 200, 0.16, cm, STAIR.left | STAIR.right, 0, 'schody'];

describe('a staircase', () => {
  const q = new Staircase(row);
  it('knows the height of every tread', () => {
    expect(q.tread(0.1)).toBeCloseTo(200 + STAIR_LIFT);
    expect(q.tread(0.45)).toBeCloseTo(200 + STAIR_LIFT + 0.16);
    expect(q.tread(5)).toBeCloseTo(200 + STAIR_LIFT + 1.6);
    expect(q.tread(q.length)).toBeCloseTo(200 + STAIR_LIFT + 3.2);
  });
  it('is found by place, and only there', () => {
    const all = new Staircases({ version: 1, stairs: [row] });
    expect(all.heightAt(0.45, 1)).toBeCloseTo(q.tread(0.45));
    expect(all.heightAt(5.5, 4.5)).toBeCloseTo(q.tread(9.5));
    expect(all.heightAt(0.45, 2)).toBeNaN();
    expect(all.heightAt(900, 2)).toBeNaN();
  });
  it('has a stone under every tread, all of its width, and rails a hand can hold', () => {
    const b = blocks(q);
    expect(b.length % BLOCK).toBe(0);
    const tops: { x: number; z: number; y: number; ax: number; az: number; wx: number; wz: number }[] = [];
    let rails = 0;
    for (let o = 0; o < b.length; o += BLOCK) {
      expect(b.slice(o, o + BLOCK).every(Number.isFinite)).toBe(true);
      const high = b[o + 4]!;
      if (high < 0.05) {
        rails++;
        continue;
      }
      if (b[o + 1] !== 0 || high > 0.5) continue; // walls and posts
      tops.push({ x: b[o + 9]!, z: b[o + 11]!, y: b[o + 10]! + high / 2, ax: b[o]!, az: b[o + 2]!, wx: b[o + 6]!, wz: b[o + 8]! }); // prettier-ignore
    }
    expect(rails).toBeGreaterThanOrEqual(4);
    const covered = (x: number, z: number): number => {
      let y = -Infinity;
      for (const t of tops) {
        const [l, w] = [Math.hypot(t.ax, t.az), Math.hypot(t.wx, t.wz)];
        const u = ((x - t.x) * t.ax + (z - t.z) * t.az) / l;
        const v = ((x - t.x) * t.wx + (z - t.z) * t.wz) / w;
        if (Math.abs(u) <= l / 2 + 1e-6 && Math.abs(v) <= w / 2 + 1e-6) y = Math.max(y, t.y);
      }
      return y;
    };
    for (let s = 0.35; s < q.length; s += 0.13)
      for (const v of [-1.1, 0, 1.1]) {
        const [x, z] = q.at(s, v);
        const y = covered(x, z);
        // (round the corner the outer side is on the same landing)
        expect(y, `${s} ${v}`).toBeGreaterThanOrEqual(q.tread(s) - 0.17);
        expect(y).toBeLessThanOrEqual(q.tread(s) + 0.17);
      }
  });
});
