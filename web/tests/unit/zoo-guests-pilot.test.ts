// The visitors, keepers and hours of the built zoo (render/zoo): everybody keeps to the real paths and the places
// before the barriers, nobody jumps, the zoo is empty at night, and the chairlift runs when the real one does.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inRing, type ZooFile } from '../../src/render/zoo/data';
import { Guests } from '../../src/render/zoo/guests';
import { crowd, liftRuns, openHours, talksNow } from '../../src/render/zoo/hours';
import { ropeAt, supports } from '../../src/render/zoo/lift';

const FILE = 'public/data/zoo.json';
const has = existsSync(FILE);
const zoo = has ? (JSON.parse(readFileSync(FILE, 'utf8')) as ZooFile) : (null as unknown as ZooFile);
const at = (iso: string) => {
  const d = new Date(`${iso}Z`);
  return { time: d.getTime(), hour: d.getUTCHours() + d.getUTCMinutes() / 60, month: d.getUTCMonth() + 1 };
};

describe.skipIf(!has)('visitors of the zoo', () => {
  it('walk the paths, look in from outside and never jump', { timeout: 60_000 }, () => {
    const g = new Guests(zoo, 5);
    g.update(0.1, 1, new Map());
    expect([...g.people()].length).toBeGreaterThan(600);
    const yards = zoo.enclosures.filter((e) => !e.walk.length && !e.has.walk);
    const last = new Map<number, [number, number]>();
    const faults = new Set<string>();
    let far = 0;
    let walks = 0;
    for (let k = 0; k < 4000; k++) {
      g.update(0.1, 1, new Map());
      for (const p of g.people()) {
        const was = last.get(p.id);
        const step = was ? Math.hypot(p.x - was[0], p.z - was[1]) : 0;
        if (p.shown > 0.2 && step > 0.13) faults.add(`${p.id} jumps ${step.toFixed(2)}`);
        far += step;
        last.set(p.id, [p.x, p.z]);
        if (k % 25) continue;
        walks += p.walking ? 1 : 0;
        if (p.shown < 0.5) continue;
        for (const e of yards) if (inRing(e.ring, p.x, p.z) && Math.abs(deep(e.ring, p.x, p.z)) > 0.5) faults.add(`in ${e.id} at ${p.x.toFixed(0)},${p.z.toFixed(0)}`); // prettier-ignore
      }
    }
    expect([...faults]).toEqual([]);
    expect(far).toBeGreaterThan(10_000);
    expect(walks).toBeGreaterThan(100);
  });

  it('come and go with the opening hours, the season and the rain', () => {
    const c = (iso: string, rain = 0, temp = 20) => crowd(zoo, at(iso), rain, temp);
    expect(c('2026-07-12T12:30')).toBeGreaterThan(0.95);
    expect(c('2026-07-12T07:00')).toBe(0);
    expect(c('2026-07-12T21:00')).toBe(0);
    expect(c('2026-07-15T12:30')).toBeLessThan(c('2026-07-12T12:30'));
    expect(c('2026-07-12T12:30', 0.8)).toBeLessThan(0.6);
    expect(c('2026-01-11T12:30', 0, 0)).toBeLessThan(0.1);
    expect(openHours(zoo, at('2026-12-24T10:00'))[1]).toBe(14);
    const g = new Guests(zoo, 5);
    g.update(0.1, 1, new Map());
    for (let k = 0; k < 9000; k++) g.update(0.2, 0, new Map());
    expect([...g.people()].length).toBeLessThan(60);
  });

  it('the talks and the chairlift keep their times', () => {
    expect([...talksNow(zoo, at('2026-12-27T13:05'), 0).keys()]).toContain('sloni-zapad');
    expect(talksNow(zoo, at('2026-12-28T13:05'), 0).size).toBe(0);
    expect(talksNow(zoo, at('2026-12-27T13:05'), 0.6).has('sloni-zapad')).toBe(false);
    expect(liftRuns(zoo, at('2026-07-01T18:30'))).toBe(true);
    expect(liftRuns(zoo, at('2026-07-01T19:30'))).toBe(false);
    expect(liftRuns(zoo, at('2026-02-01T12:00'))).toBe(false);
  });

  it('the chairs clear the ground', () => {
    const [, az, , bz] = zoo.lift.ends as [number, number, number, number];
    // a cliff in the middle, steeper than the real slope
    const ground = (_x: number, z: number): number => {
      const u = (z - az) / (bz - az);
      return 181 + 50 * Math.min(1, Math.max(0, (u - 0.2) / 0.5));
    };
    const p = supports(zoo, ground)!;
    for (let u = 0.05; u < 0.96; u += 0.01)
      expect(ropeAt(p, u) - ground(0, az + (bz - az) * u), String(u)).toBeGreaterThan(2.55 + 1.5);
  });
});

/** Distance to the outline. */
function deep(r: readonly number[], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [ax, az, dx, dz] = [r[j]!, r[j + 1]!, r[i]! - r[j]!, r[i + 1]! - r[j + 1]!];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return d;
}
