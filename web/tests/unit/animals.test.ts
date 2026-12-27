import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { animalsOut, SideStep, SquirrelRun, Swim, type AnimalPose, type AnimalsFile } from '../../src/core/animals'; // prettier-ignore
import { hasPilot, pilotBuilding, pilotWater, pilotWaterLevel } from './pilot';

const pose = (): AnimalPose => ({ x: 0, z: 0, up: 0, h: 0, climb: 0, hop: 0, v: 0 });
const file = process.env.ANIMALS ?? fileURLToPath(new URL('../../public/data/animals.json', import.meta.url));

describe('small animals', () => {
  it('a squirrel never jumps in place, height or time', () => {
    const run = new SquirrelRun([0, 0, 12, 8, 3, 15, 14, -4, 9], 3);
    const [a, b] = [pose(), pose()];
    run.pose(0, a);
    for (let t = 0.05; t < 2 * run.total; t += 0.05) {
      run.pose(t, b);
      expect(Math.hypot(b.x - a.x, b.z - a.z, b.up - a.up), `at ${t.toFixed(2)} s`).toBeLessThan(0.45);
      Object.assign(a, b);
    }
  });
  it('a coypu swims its way there and back without a jump', () => {
    const swim = new Swim([0, 0, 10, 0, 18, 6]);
    const [a, b] = [pose(), pose()];
    swim.pose(0, a);
    for (let t = 0.1; t < 200; t += 0.1) {
      swim.pose(t, b);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.1);
      const turn = Math.abs(Math.atan2(Math.sin(b.h - a.h), Math.cos(b.h - a.h)));
      expect(turn, `turns at ${t.toFixed(1)} s`).toBeLessThan(0.75);
      Object.assign(a, b);
    }
  });
  it('steps aside for people and goes back', () => {
    const s = new SideStep(1);
    const people = new Float32Array([0.2, 0]);
    for (let t = 0; t < 40; t++) s.step(0, 0, 0, people, 1, 0.05);
    expect(Math.hypot(s.d[0]! - 0.2, s.d[1]!)).toBeGreaterThan(0.7);
    for (let t = 0; t < 400; t++) s.step(0, 0, 0, people, 0, 0.05);
    expect(Math.hypot(s.d[0]!, s.d[1]!)).toBeLessThan(0.05);
  });
  it('squirrels sleep at night, coypu keep out of a flood', () => {
    const c = { day: 0.5, rain: 0, q: 0, month: 6 };
    expect(animalsOut('squirrel', c)).toBe(1);
    expect(animalsOut('squirrel', { ...c, day: 1.2 })).toBe(0);
    expect(animalsOut('coypu', { ...c, q: 900 })).toBe(0);
  });
});

describe.skipIf(!hasPilot || !existsSync(file))('small animals in the pilot', () => {
  it('have places clear of houses and water', { timeout: 60_000 }, () => {
    const d = JSON.parse(readFileSync(file, 'utf8')) as AnimalsFile;
    const bad: string[] = [];
    const see = (id: string, x: number, z: number, wet: boolean): void => {
      if (pilotBuilding(x, z)) bad.push(`${id}: in a house at ${x},${z}`);
      if (pilotWater(x, z) !== wet) bad.push(`${id}: ${wet ? 'not in' : 'in'} the water at ${x},${z}`);
    };
    const count = { pigeon: 0, squirrel: 0, coypu: 0 };
    const o = pose();
    for (const p of d.places) {
      for (let k = 0; k + 1 < (p.spots?.length ?? 0); k += 2)
        see(p.id, p.spots![k]!, p.spots![k + 1]!, false);
      for (const [i, r] of (p.runs ?? []).entries()) {
        const run = new SquirrelRun(r, i);
        for (let t = 0; t < run.total / 2; t += 0.4) {
          run.pose(t, o);
          see(p.id, o.x, o.z, false);
        }
      }
      for (const [i, s] of (p.swims ?? []).entries())
        for (let k = 0; k < s.length; k += 2) {
          see(p.id, s[k]!, s[k + 1]!, true);
          const off = pilotWaterLevel(s[k]!, s[k + 1]!) - p.levels![i]!;
          if (!(Math.abs(off) < 0.12))
            bad.push(`${p.id}: ${off.toFixed(2)} m off the water at ${s[k]},${s[k + 1]}`);
        }
      count[p.animal] += (p.runs ?? p.swims)?.length ?? p.spots!.length / 2;
    }
    expect(bad.slice(0, 12)).toEqual([]);
    expect(count.pigeon).toBeGreaterThan(150);
    expect(count.squirrel).toBeGreaterThan(20);
    expect(count.coypu).toBeGreaterThan(10);
  });
});
