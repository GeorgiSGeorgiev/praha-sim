// Small pieces of the landmark models lose contrast before they shrink to a pixel and flicker (user 2026-12-25).
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { backdrops, FADE_MAX_M } from '../../src/render/landmarks/detail-fade';
import { Geom, frame, type Rgb } from '../../src/render/landmarks/geom';
import { buildLandmark } from '../../src/render/landmarks/generators';
import type { LandmarkFile } from '../../src/render/landmarks/types';

const WALL: Rgb = [0.6, 0.5, 0.4];
const DARK: Rgb = [0.05, 0.05, 0.06];
const BAR: Rgb = [0.3, 0.3, 0.3];
const f = frame(0, 0, 0);
const at = (a: Uint8Array, v: number) => [...a.subarray(v * 4, v * 4 + 4)];
const raw = (g: Geom) => {
  const b = g.build(true);
  return b.getAttribute('aBack').array as Uint8Array;
};

test('a window takes the wall behind it, a bar the window, the wall nothing', () => {
  const g = new Geom();
  g.panel(f, 0, 5, 0, 1, 20, 0, 12, WALL);
  g.panel(f, 2, 5.05, 0, 1, 1.2, 3, 5, DARK, 0.6);
  g.panel(f, 2, 5.08, 0, 1, 0.08, 3, 5, BAR);
  const b = raw(g);
  const root = (c: Rgb) => c.map((x) => Math.round(Math.sqrt(x) * 255));
  expect(at(b, 0)[3]).toBe(0);
  const win = at(b, 6);
  expect(win.slice(0, 3)).toEqual(root(WALL));
  expect((win[3]! / 255) * FADE_MAX_M).toBeCloseTo(1.2, 1);
  expect(at(b, 12)).toEqual(win); // the pointed top goes with its window
  expect(at(b, 15).slice(0, 3)).toEqual(root(DARK));
});

test('a window alone in the air fades into nothing', () => {
  const g = new Geom();
  g.panel(f, 2, 5, 0, 1, 1.2, 3, 5, DARK);
  expect(raw(g).every((v) => v === 0)).toBe(true);
});

const file =
  process.env.LM ??
  new URL('../../public/data/landmarks.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
test.skipIf(!existsSync(file))('works on all landmarks, and quickly: it runs while the city loads', () => {
  const g = { main: new Geom(), near: new Geom(), far: new Geom() };
  for (const [i, lm] of (JSON.parse(readFileSync(file, 'utf8')) as LandmarkFile).landmarks.entries()) {
    g.main.owner = g.near.owner = g.far.owner = i;
    buildLandmark(g, lm);
  }
  const b = g.main.build();
  const list = (n: string) => Array.from(b.getAttribute(n).array);
  const a = [list('position'), list('normal'), list('color'), list('aLandmark')] as const;
  const t = performance.now();
  const o = backdrops(...a);
  const ms = performance.now() - t;
  let faded = 0;
  for (let k = 3; k < o.length; k += 4) if (o[k]) faded++;
  expect(faded / (o.length / 4)).toBeGreaterThan(0.2);
  if (process.env.ROWS)
    console.log(`${((faded * 400) / o.length).toFixed(0)} % can fade, ${ms.toFixed(0)} ms`);
  expect(ms).toBeLessThan(3000); // (about 200 on the dev PC; CI machines are slow and busy)
});
