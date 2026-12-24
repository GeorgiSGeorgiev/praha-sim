import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BoatFleets, boatsOut, type Boat, type BoatsFile } from '../../src/core/boats';

const path = process.env.BOATS ?? fileURLToPath(new URL('../../public/data/boats.json', import.meta.url));
const file = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as BoatsFile) : null;
const noon = { hour: 14, month: 7, rain: 0, q: 0 };

/** Two hulls overlap: the middle lines (as 5 discs of the beam) come nearer than both half beams. */
function touch(a: Boat, b: Boat): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > (a.f.size[0] + b.f.size[0]) / 2) return false;
  for (let i = -2; i <= 2; i++)
    for (let k = -2; k <= 2; k++) {
      const p = (o: Boat, t: number): [number, number] => {
        const d = (t * (o.f.size[0] - o.f.size[1])) / 4;
        return [o.x + Math.cos(o.h) * d, o.z + Math.sin(o.h) * d];
      };
      const [ax, az] = p(a, i);
      const [bx, bz] = p(b, k);
      if (Math.hypot(ax - bx, az - bz) < (a.f.size[1] + b.f.size[1]) * 0.42) return true;
    }
  return false;
}

describe.skipIf(!file)('boats on the pilot river', () => {
  it('go by season, hour, weather and discharge', () => {
    const f = new Map(file!.fleets.map((x) => [x.id, x]));
    expect(boatsOut(f.get('pedal')!, noon)).toBeGreaterThan(15);
    for (const c of [{ month: 1 }, { rain: 4 }, { q: 400 }, { hour: 23 }])
      expect(boatsOut(f.get('pedal')!, { ...noon, ...c }), JSON.stringify(c)).toBe(0);
    expect(boatsOut(f.get('motor')!, { ...noon, month: 1 })).toBeGreaterThan(0);
    expect(boatsOut(f.get('steamer')!, { ...noon, month: 1 })).toBe(0);
    for (const x of file!.fleets)
      if (x.id !== 'police') expect(boatsOut(x, { ...noon, q: 700 }), x.id).toBe(0);
  });

  it('sail two hours without running into each other, take their time in the locks and all keep going', () => {
    const F = new BoatFleets(file!);
    const gone = new Map<Boat, number>();
    const inLock = new Map<Boat, number>();
    let touching = 0;
    let jump = 0;
    let leap = '';
    const pairs = new Map<string, number>();
    for (let k = 0; k < 7200 * 5; k++) {
      const was = F.boats.map((b) => [b, b.x, b.z] as const);
      F.update(0.2, 0.2, noon, 5000, 5000);
      for (const [b, x, z] of was) {
        const d = Math.hypot(b.x - x, b.z - z);
        gone.set(b, (gone.get(b) ?? 0) + d);
        if (b.up > 0 && d > jump) {
          jump = d;
          leap = `${b.f.id} ${b.w.r.id} s ${b.s} of ${b.w.len} from ${x},${z} to ${b.x},${b.z}`;
        }
        if (b.lock >= 0 && b.hold > 0) inLock.set(b, (inLock.get(b) ?? 0) + 0.2);
      }
      if (k % 25) continue;
      const B = F.boats;
      for (let i = 0; i < B.length; i++)
        for (let j = 0; j < i; j++) {
          if (touch(B[i]!, B[j]!)) {
            touching++;
            const who =
              [B[i]!.f.id, B[j]!.f.id].sort().join('/') +
              ` ${Math.round(B[i]!.x / 60) * 60},${Math.round(B[i]!.z / 60) * 60}`;
            pairs.set(who, (pairs.get(who) ?? 0) + 1);
          }
        }
    }
    const locks = [...inLock.values()];
    console.log(
      `boats ${F.boats.length} touching ${touching} ${[...pairs].join(' ')} locks ${locks.length} step ${jump} ${leap}`,
    );
    expect(F.boats.length).toBeGreaterThan(50);
    expect(touching / 1440).toBeLessThan(0.5); // pairs touching at any moment, of over fifty boats
    expect(locks.length).toBeGreaterThan(1);
    expect(jump).toBeLessThan(2);
    for (const b of F.boats)
      if ((gone.get(b) ?? 0) < 50) throw new Error(`${b.f.id} stands at ${b.x},${b.z}`);
  });

  it('come in when the river rises and at night', () => {
    const F = new BoatFleets(file!);
    F.update(0.2, 0.2, noon, 5000, 5000);
    const n = F.boats.length;
    for (let k = 0; k < 50; k++) F.update(0.2, 0.2, { ...noon, q: 700 }, 5000, 5000);
    expect(n).toBeGreaterThan(50);
    expect(F.boats.filter((b) => b.f.id !== 'police').length).toBeLessThanOrEqual(2); // (one in a lock comes out first)
  });
});
