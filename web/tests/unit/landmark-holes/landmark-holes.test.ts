// Holes in the built landmark models (needs data/landmarks.json: `pp.py build`, or LM=<file>).
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Geom } from '../../../src/render/landmarks/geom';
import { buildLandmark } from '../../../src/render/landmarks/generators';
import type { LandmarkFile } from '../../../src/render/landmarks/types';
import { seeThrough, VIEWS } from './see-through';

const file =
  process.env.LM ??
  new URL('../../../public/data/landmarks.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const MIN_M2 = 2.5;
/** Open by nature: lattice, sheds, glass tents; walls that hold a bank (their back is in the earth). */
const OPEN = new Set<string>([
  'main-station-train-shed',
  'charles-bridge',
  'industrial-palace',
  'rasinovo-river-wall',
  'divadelni-wall',
]);
const FRONTS = new Set(['facade', 'portico', 'crest', 'parapet', 'statue', 'hall']);

// TRACE=1 names the code that drew the surface seen from behind.
const made: { c: number[]; r: number; n: number[]; by: string }[] = [];
function trace(...geoms: Geom[]): void {
  made.length = 0;
  for (const g of geoms) {
    const [pos, nrm] = ['position', 'normal'].map((k) => g.build().getAttribute(k).array);
    for (let i = 0; i < pos!.length; i += 9) {
      const at = (k: number) => [pos![i + k]!, pos![i + k + 1]!, pos![i + k + 2]!];
      const [a, b, c] = [at(0), at(3), at(6)];
      const m = [0, 1, 2].map((k) => (a[k]! + b[k]! + c[k]!) / 3);
      const r = Math.max(...[a, b, c].map((p) => Math.hypot(p[0]! - m[0]!, p[1]! - m[1]!, p[2]! - m[2]!)));
      made.push({ c: m, r, n: [nrm![i]!, nrm![i + 1]!, nrm![i + 2]!], by: stacks.get(g)?.[i / 9] ?? '' });
    }
  }
}
function madeBy(h: { x: number; y: number; z: number; az: number; pitch: number }): string {
  const [a, p] = [(h.az * Math.PI) / 180, (h.pitch * Math.PI) / 180];
  const d = [Math.sin(a) * Math.cos(p), -Math.sin(p), -Math.cos(a) * Math.cos(p)];
  const off = (t: (typeof made)[0]) =>
    Math.abs((h.x - t.c[0]!) * t.n[0]! + (h.y - t.c[1]!) * t.n[1]! + (h.z - t.c[2]!) * t.n[2]!);
  const near = made
    .filter((t) => t.n[0]! * d[0]! + t.n[1]! * d[1]! + t.n[2]! * d[2]! > 0.02)
    .filter((t) => Math.hypot(h.x - t.c[0]!, h.y - t.c[1]!, h.z - t.c[2]!) < t.r + 0.5 && off(t) < 1);
  near.sort((s, t) => off(s) - off(t));
  return near[0] ? near[0].by : '?';
}
const stacks = new Map<Geom, string[]>();
if (process.env.TRACE) {
  Error.stackTraceLimit = 25;
  const plain = Geom.prototype.tri;
  Geom.prototype.tri = function (this: Geom, ...q) {
    const n = this.triangles;
    plain.apply(this, q);
    if (this.triangles === n) return;
    const by = [...new Error().stack!.matchAll(/(\w+) \(.*?[\\/](\w[\w-]*\.ts):(\d+)/g)].slice(1, 7);
    if (!stacks.has(this)) stacks.set(this, []);
    stacks.get(this)!.push(by.map((m) => `${m[1]}@${m[2]}:${m[3]}`).join(' < '));
  };
}

test.skipIf(!existsSync(file))('no landmark shows its inside', { timeout: 120_000 }, () => {
  const only = process.env.ONLY?.split(',');
  const [part, of] = (process.env.PART ?? '0/1').split('/').map(Number) as [number, number];
  const bad: string[] = [];
  for (const [i, lm] of (JSON.parse(readFileSync(file, 'utf8')) as LandmarkFile).landmarks.entries()) {
    if (i % of !== part) continue;
    if (OPEN.has(lm.id) || (only && !only.includes(lm.id))) continue;
    const g = { main: new Geom(), near: new Geom(), far: new Geom() };
    // without a `body` the city layer draws the building behind the fronts: only the towers count then
    const whole = lm.parts.some((p) => p.type === 'body');
    const own = lm.parts.filter((p) => whole || !FRONTS.has(p.type ?? 'tower'));
    if (!own.length) continue;
    buildLandmark(g, { ...lm, parts: own });
    if (process.env.TRACE) trace(g.main, g.near);
    const holes = seeThrough([g.main, g.near], lm.ground, MIN_M2, VIEWS);
    if (process.env.TRACE) for (const h of holes.slice(0, 6)) console.log(lm.id, h, madeBy(h));
    if (holes.length)
      bad.push(
        `${lm.id}: ${holes.length} in ${new Set(holes.map((h) => h.az * 100 + h.pitch)).size} views, e.g. ` +
          holes
            .slice(0, 3)
            .map(
              (h) =>
                `${h.m2} m² at ${h.x},${h.z} h ${(h.y - lm.ground).toFixed(1)} looking ${h.az}/${h.pitch}`,
            )
            .join('; '),
      );
  }
  expect(bad.join('\n')).toBe('');
});
