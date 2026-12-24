import { describe, expect, it } from 'vitest';
import { Pickers } from '../../src/render/fairs/pickers';

const rows = Array.from({ length: 60 }, (_, k) => [0, k * 1.9, 40, k * 1.9 + 4]);

describe('the grape harvest', () => {
  it('has people along the rows who pick, move on and never step into the vines', () => {
    const C = new Pickers(rows, 0, 0);
    expect(C.n).toBeGreaterThan(60);
    const x0 = C.x.slice();
    const z0 = C.z.slice();
    let picked = 0;
    let steps = 0;
    for (let t = 0; t < 1200; t++) {
      C.step(0.1, 0.1, true, () => true);
      for (let i = 0; i < C.n; i++) {
        if (!C.carries[i]) {
          steps++;
          if (!C.walks[i]) picked++;
        }
        if (t % 50) continue;
        const gap = Math.min(
          ...rows.map(([ax, az, bx, bz]) => {
            const l = Math.hypot(bx! - ax!, bz! - az!);
            return Math.abs((C.x[i]! - ax!) * (bz! - az!) - (C.z[i]! - az!) * (bx! - ax!)) / l;
          }),
        );
        expect(gap).toBeGreaterThan(0.5);
      }
    }
    expect(picked / steps).toBeGreaterThan(0.6);
    let moved = 0;
    for (let i = 0; i < C.n; i++) if (Math.hypot(C.x[i]! - x0[i]!, C.z[i]! - z0[i]!) > 1) moved++;
    expect(moved / C.n).toBeGreaterThan(0.7);
    expect(Array.from(C.on).every((o) => o === 1)).toBe(true);
  });

  it('is over when the day is', () => {
    const C = new Pickers(rows, 0, 0);
    for (let t = 0; t < 30; t++) C.step(0.1, 0.1, true, () => true);
    for (let t = 0; t < 30; t++) C.step(0.1, 0.1, false, () => true);
    expect(Array.from(C.on).every((o) => o === 0)).toBe(true);
  });
});
