// The people at a market walk about, go round the stalls and each other, and nobody stays half see-through
// (render/fairs/folk.ts; user 2026-12-24: they stood still and many looked like ghosts).
import { describe, expect, it } from 'vitest';
import type { Fair, FairsFile } from '../../src/core/fairs';
import { Doing, Folk } from '../../src/render/fairs/folk';
import { hasPilot, pilotGlobal } from './pilot';

const N = 100; // half-metre cells each way: 50 × 50 m
/** Two rows of five stalls back to back, open ground round them. */
function market(): Fair {
  const stalls: number[] = [];
  for (let k = 0; k < 5; k++)
    for (const s of [1, -1]) stalls.push(-6.6 + k * 3.3, s * 1.25, (s * Math.PI) / 2);
  const walk = [-250, -250, N, N];
  let [free, run] = [false, 0];
  for (let c = 0; c < N * N; c++) {
    const x = -25 + ((c % N) + 0.5) / 2;
    const z = -25 + (Math.floor(c / N) + 0.5) / 2;
    const now = !(Math.abs(x) < 8.6 && Math.abs(z) < 2.9);
    if (now !== free) {
      walk.push(run);
      [free, run] = [now, 0];
    }
    run++;
  }
  walk.push(run);
  return { id: 'm', kind: 'xmas', x: 0, z: 0, crowd: 900, stalls, walk, hours: [0, 24], name: { cs: '', en: '' } } as Fair; // prettier-ignore
}

describe('people at a market', () => {
  const F = new Folk(market(), 3);
  for (let t = 0; t < 600; t++) F.step(0.05, 0.05, 1, 0, 40, 30);

  it('come, and none of them is see-through once the market is full', () => {
    let here = 0;
    for (let i = 0; i < F.n; i++) {
      if (F.on[i]! > 0) here++;
      expect(F.on[i] === 0 || F.on[i] === 1).toBe(true);
    }
    expect(here).toBeGreaterThan(30);
  });

  it('nor from far away, where fewer are drawn', () => {
    const G = new Folk(market(), 4);
    for (let t = 0; t < 400; t++) G.step(0.05, 0.05, 1, 0, 200, 40);
    const half = Array.from(G.on).filter((o) => o > 0 && o < 1).length;
    expect(Array.from(G.on).filter((o) => o === 1).length).toBeGreaterThan(5);
    expect(half).toBe(0);
  });

  it('walk about on free ground only, apart from each other', () => {
    const x0 = F.x.slice();
    const z0 = F.z.slice();
    let walking = 0;
    let close = 0;
    let looks = 0;
    let most = 0;
    for (let t = 0; t < 1200; t++) {
      const [px, pz] = [F.x.slice(), F.z.slice()];
      F.step(0.05, 0.05, 1, 0, 40, 30);
      if (t % 20) continue;
      const on: number[] = [];
      for (let i = 0; i < F.n; i++) {
        if (F.on[i] !== 1 || F.doing[i] === Doing.post) continue;
        on.push(i);
        if (F.doing[i] === Doing.walk) walking++;
        expect(F.free(F.x[i]!, F.z[i]!), `${F.x[i]} ${F.z[i]}`).toBe(true);
        most = Math.max(most, Math.hypot(F.x[i]! - px[i]!, F.z[i]! - pz[i]!));
      }
      for (const i of on)
        for (const j of on) if (j > i && Math.hypot(F.x[i]! - F.x[j]!, F.z[i]! - F.z[j]!) < 0.35) close++;
      looks += on.length;
    }
    let moved = 0;
    let all = 0;
    for (let i = 0; i < F.n; i++)
      if (F.on[i] === 1 && F.doing[i] !== Doing.post) {
        all++;
        if (Math.hypot(F.x[i]! - x0[i]!, F.z[i]! - z0[i]!) > 2) moved++;
      }
    expect(walking / looks).toBeGreaterThan(0.25);
    expect(moved / all).toBeGreaterThan(0.8);
    expect(close / looks).toBeLessThan(0.02);
    expect(most).toBeLessThan(0.08); // nobody jumps
  });

  it('stand still while the clock is paused', () => {
    const x = F.x.slice();
    for (let t = 0; t < 40; t++) F.step(0.05, 0, 1, 0, 40, 30);
    expect(F.x).toEqual(x);
  });
});

/** Six seconds at a time: who turned round and round on the spot, who got on; how many stood in each other. */
function crowd(
  f: Fair,
  dt: number,
): { looks: number; spins: number; moved: number; inside: number; off: number } {
  const G = new Folk(f, 5);
  const step = (): void => G.step(dt, dt, 1, f.x, f.z, 20);
  for (let t = 0; t < 40 / dt; t++) step();
  let [spins, looks, moved, inside, off] = [0, 0, 0, 0, 0];
  for (let w = 0; w < 10; w++) {
    const turned = new Float64Array(G.n);
    const [x0, z0] = [G.x.slice(), G.z.slice()];
    for (let t = 0; t < 6 / dt; t++) {
      const h = G.h.slice();
      step();
      for (let i = 0; i < G.n; i++) {
        const d = G.h[i]! - h[i]!;
        turned[i]! += Math.abs(d - 2 * Math.PI * Math.round(d / (2 * Math.PI)));
      }
    }
    for (let i = 0; i < G.n; i++) {
      if (G.on[i] !== 1 || G.doing[i] === Doing.post) continue;
      looks++;
      if (!G.free(G.x[i]!, G.z[i]!)) off++;
      const net = Math.hypot(G.x[i]! - x0[i]!, G.z[i]! - z0[i]!);
      if (net > 1) moved++;
      if (turned[i]! > 2 * Math.PI && net < 1.5) spins++;
      for (let j = i + 1; j < G.n; j++)
        if (G.on[j] === 1 && Math.hypot(G.x[i]! - G.x[j]!, G.z[i]! - G.z[j]!) < 0.3) inside++;
    }
  }
  return { looks, spins: spins / looks, moved: moved / looks, inside: inside / looks, off };
}

// (user 2026-12-28: some turned round and round on one spot, mostly in the thick of a Christmas market)
const real = ((hasPilot && pilotGlobal<FairsFile>('fairs')?.fairs) || []).filter(
  (f) => f.kind === 'xmas' && f.walk,
);
describe.each(real.map((f) => [f.id, f] as const))('the crowd of %s', (_, f) => {
  it.each([0.033, 0.2])('gets on without spinning on the spot or being pushed into a stall (%f s)', (dt) => {
    const c = crowd(f, dt);
    if (process.env.SHOW) console.log(f.id, dt, JSON.stringify(c));
    expect(c.off).toBe(0);
    // (at a small market two who step round somebody and then turn to a counter are more than that)
    expect(c.spins).toBeLessThan(Math.max(0.002, 2.5 / c.looks));
    expect(c.moved).toBeGreaterThan(0.3);
    expect(c.inside).toBeLessThan(0.02);
  });
});
