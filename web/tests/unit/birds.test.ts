import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { birdsAt, dayShare, FLOCKS, type BirdPose } from '../../src/core/birds';
import type { AnimalsFile } from '../../src/core/animals';
import type { BoatsFile } from '../../src/core/boats';
import type { FairsFile } from '../../src/core/fairs';
import { BirdsLayer } from '../../src/render/birds/layer';
import { hasPilot, pilotBuilding, pilotGround, pilotRoofs, pilotWater } from './pilot';

const calm = { month: 1, day: 0.5, rain: 0, wind: 2, q: 0 };
const of = (id: string) => FLOCKS.find((f) => f.id === id)!;
const json = <T>(name: string, env?: string): T | null => {
  const p = env ?? fileURLToPath(new URL(`../../public/data/${name}`, import.meta.url));
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : null;
};
const boats = json<BoatsFile>('boats.json', process.env.BOATS);

describe('birds by month and hour', () => {
  it('gulls winter here, swifts come in summer, rooks fly at dusk in winter', () => {
    expect(birdsAt(of('gulls-old-town-weir'), calm)).toBeGreaterThan(50);
    expect(birdsAt(of('gulls-old-town-weir'), { ...calm, month: 6 })).toBeLessThan(6);
    expect(birdsAt(of('swifts-old-town'), calm)).toBe(0);
    expect(birdsAt(of('swifts-old-town'), { ...calm, month: 6 })).toBeGreaterThan(25);
    expect(birdsAt(of('swifts-old-town'), { ...calm, month: 6, rain: 4 })).toBe(0);
    expect(birdsAt(of('rooks-petrin'), calm)).toBe(0);
    expect(birdsAt(of('rooks-petrin'), { ...calm, day: 1 })).toBeGreaterThan(50);
    expect(birdsAt(of('swans-vyton'), { ...calm, q: 1500 })).toBe(0);
  });
  it('the day runs from sunrise to sunset', () => {
    expect(dayShare(Date.UTC(2026, 11, 24, 6, 58))).toBeCloseTo(0, 1);
    expect(dayShare(Date.UTC(2026, 11, 24, 15, 2))).toBeCloseTo(1, 1);
  });
});

describe.skipIf(!hasPilot || !boats)('birds in the pilot', () => {
  it('rest on water, weirs and free paving, and never fly through a house', () => {
    const markets = (json<FairsFile>('fairs.json')?.fairs ?? []).map((f) => {
      const s = f.stalls ?? [];
      return Array.from({ length: s.length / 3 }, (_, k) => [s[3 * k]!, s[3 * k + 1]!] as const);
    });
    // (one market at a time: the one that takes the most room from a flock)
    let stalls: (typeof markets)[number] = [];
    const L = new BirdsLayer(
      new THREE.Scene(),
      pilotGround,
      (x, z) => stalls.some(([a, b]) => Math.hypot(a - x, b - z) < 2.6),
      null,
      (x, z) => (pilotWater(x, z) ? pilotGround(x, z) + 0.3 : NaN),
    );
    L.setRiver(boats!);
    L.addPigeons(json<AnimalsFile>('animals.json', process.env.ANIMALS)?.places ?? []);
    const o: BirdPose = { x: 0, y: 0, z: 0, h: 0, open: 0, beat: 0, bank: 0 };
    const bad: string[] = [];
    for (const F of L.flocks) {
      const { f } = F;
      const river = f.rest === 'water' || f.rest === 'weir';
      const near = (m: (typeof markets)[number]) =>
        m.filter(([a, b]) => Math.hypot(a - f.x, b - f.z) < 40).length;
      stalls = markets.reduce((a, b) => (near(b) > near(a) ? b : a), []);
      const base = river ? L.levelAt(f.x, f.z) : pilotGround(f.x, f.z);
      if (!(base > 150)) {
        bad.push(`${f.id}: no level`);
        continue;
      }
      F.place(L.finder(f), base, 5);
      let placed = 0;
      let wrong = 0;
      for (let i = 0; i < f.n; i++) {
        const [x, y, z] = [F.rest[3 * i]!, F.rest[3 * i + 1]!, F.rest[3 * i + 2]!];
        if (Number.isNaN(y)) continue;
        placed++;
        if ((f.rest === 'water' || f.rest === 'pond') && !pilotWater(x, z)) wrong++;
        if (f.rest === 'ground' && (pilotBuilding(x, z) || pilotWater(x, z))) wrong++;
      }
      if (f.rest !== 'none' && placed < f.n * 0.8) bad.push(`${f.id}: ${placed} of ${f.n} have a place`);
      if (wrong) bad.push(`${f.id}: ${wrong} rest at a wrong place`);
      let hits = 0;
      let first = '';
      for (let t = 0; t < 420; t++) {
        F.step(1, 1, f.n);
        for (let i = 0; i < f.n; i += 3) {
          if (!F.pose(i, o)) continue;
          const top = pilotRoofs(o.x, o.z).at(-1) ?? -Infinity;
          if (o.y > Math.max(top, pilotGround(o.x, o.z) - 1)) continue;
          if ((f.rest === 'water' || f.rest === 'pond') && o.open === 0) continue;
          if (f.rest === 'weir' && o.open !== 1) continue;
          if (f.rest === 'ground' && o.open === 0 && top === -Infinity) continue;
          hits++;
          first ||= `at ${o.x.toFixed(0)},${o.z.toFixed(0)} y ${o.y.toFixed(1)} roof ${top.toFixed(1)}`;
        }
      }
      if (hits) bad.push(`${f.id}: ${hits} times inside a house or the ground, ${first}`);
    }
    expect(bad).toEqual([]);
  });
});
