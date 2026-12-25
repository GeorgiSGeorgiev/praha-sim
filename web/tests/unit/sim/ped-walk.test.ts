// People walk smoothly (user 2026-12-25: "they wiggle left and right"): on an empty pavement, meeting head-on, over a
// crossing and through a crowd at a stop; and nobody walks through anybody. The same is measured on the real city
// by tests/e2e/tools/pedwiggle.ts.
import { describe, expect, it } from 'vitest';
import { Gait } from '../../../src/render/agents/gait';
import { PedScene, type Seen } from './ped-scene';

/** The street between the grid's nodes (1, 1) and (1, 2): 60 m long, straight. */
const LINK = 2 * 13;

/** What holds for everybody everywhere: no sudden turn, no jolt, no one inside another. */
function smooth(s: Seen): void {
  expect(s.turn).toBeLessThan(20);
  expect(s.jerk).toBeLessThan(0.6);
  expect(s.near).toBeGreaterThan(0.33);
}

describe('people walk smoothly', () => {
  it('on an empty pavement: straight on, no swaying', () => {
    const S = new PedScene();
    S.add(LINK, 5, 1, 0.2, 1.3);
    const s = S.run(30);
    smooth(s);
    expect(s.zigzags).toBe(0);
    expect(s.gone[0]).toBeGreaterThan(30);
    expect(s.walked[0]! / s.gone[0]!).toBeLessThan(1.02);
  });

  it('two who meet head-on: one small step aside each, early, and on', () => {
    for (const off of [0, 0.04, -0.2, 0.2]) {
      const S = new PedScene();
      S.add(LINK, 5, 1, 0, 1.3);
      S.add(LINK ^ 1, 5, -1, off, 1.2);
      const s = S.run(32);
      smooth(s);
      expect(s.near).toBeGreaterThan(0.45);
      expect(s.zigzags, `off ${off}`).toBeLessThanOrEqual(2);
      for (const g of s.gone) expect(g).toBeGreaterThan(28);
    }
  });

  it('who is faster goes round who is slower', () => {
    const S = new PedScene();
    S.add(LINK, 9, 1, 0, 0.8);
    S.add(LINK, 4, 1, 0.02, 1.5);
    const s = S.run(28);
    smooth(s);
    expect(s.zigzags).toBeLessThanOrEqual(1);
    expect(s.gone[1]! - s.gone[0]!).toBeGreaterThan(8);
  });

  it('two streams that meet on a crossing', () => {
    const S = new PedScene(LINK >> 1);
    for (let k = 0; k < 6; k++) {
      S.add(LINK, 2 + 1.1 * (k >> 1), 1, k & 1 ? 0.3 : -0.25, 1.2 + 0.05 * k);
      S.add(LINK ^ 1, 14 + 1.1 * (k >> 1), -1, k & 1 ? 0.25 : -0.3, 1.25 + 0.04 * k);
    }
    const s = S.run(28);
    smooth(s);
    expect(s.zigzags / s.walked.length).toBeLessThan(3);
    for (const g of s.gone) expect(g === -1 || g > 20).toBe(true);
  });

  it('through a crowd waiting at a stop', () => {
    const S = new PedScene();
    for (let k = 0; k < 14; k++) S.add(LINK, 24 + (k % 5) * 1.5, 1, -0.45 + ((k * 7) % 14) / 15, 1, true);
    for (let k = 0; k < 6; k++) {
      const back = k % 3 === 0;
      S.add(back ? LINK ^ 1 : LINK, 4 + 2 * k, back ? -1 : 1, 0.1 * (k - 3), 1.1 + 0.08 * k);
    }
    const s = S.run(40);
    smooth(s);
    expect(s.zigzags).toBeLessThanOrEqual(12);
    for (const g of s.gone.slice(14)) expect(g === -1 || g > 20).toBe(true);
  });
});

describe('their legs', () => {
  it('go as fast as they walk, and come to rest when they stop', () => {
    const G = new Gait(1);
    let x = 0;
    let most = 0;
    let last = 1;
    const run = (v: number, secs: number): number => {
      const p0 = G.phase[0]!;
      let turned = 0;
      let p = p0;
      for (let t = 0; t < secs; t += 1 / 60) {
        x += v / 60;
        G.at(0, 7, x, 0, true, 6.5, 1, 1 / 60);
        const d = G.phase[0]! - p;
        turned += d < 0 ? d + 2 * Math.PI : d;
        p = G.phase[0]!;
        most = Math.max(most, Math.abs(G.step[0]! - last));
        last = G.step[0]!;
      }
      return turned / secs;
    };
    const quick = run(1.3, 3);
    expect(quick).toBeGreaterThan(5.5);
    expect(run(0.5, 3)).toBeLessThan(0.75 * quick);
    run(0, 1.5);
    expect(G.step[0]!).toBeLessThan(0.02);
    expect(most).toBeLessThan(0.15);
  });
});
