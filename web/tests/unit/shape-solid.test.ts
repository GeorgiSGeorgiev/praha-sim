// Every vehicle is solid from every side: whatever one looks at first is a face that looks back (user 2026-12-26: "no
// flashing or disappearing or see-through solid structural panels"). Faces are drawn from their front only, so where the
// first one met shows its back, the picture has a hole. Looked at with just the parts each kind shows in the game.
// Two faces of different colours a hair's breadth apart flicker from afar: they need a gap the depth buffer can tell.
import { describe, expect, it } from 'vitest';
import { detailBatches } from '../../src/render/agents/detail-batches';
import { softTopShape } from '../../src/render/agents/car-bodies';
import { KIND, kindLook } from '../../src/sim/kinds';
import { hits, lookAt, type Mesh, meshFrom, type V } from './solid';

const D = detailBatches(4);
const names = new Map(Object.entries(KIND).map(([k, v]) => [v as number, k]));
const KINDS = D.kindDetail
  .map((b, k) => (b && names.has(k) && !names.get(k)!.startsWith('sig') ? k : -1))
  .filter((k) => k >= 0);
/** Ends that hang on the next section (seen from there: the bellows). */
const coupled = (k: number): [boolean, boolean] => {
  const n = names.get(k)!;
  const line = /^metro[ABC]/.exec(n);
  if (line) return [!/Head$/.test(n) && n !== line[0], !/Tail$/.test(n)];
  if (/Head$/.test(n)) return [false, true];
  if (/Tail$/.test(n)) return [true, false];
  return ['tram', 'tram52', 'tram14', 'train'].includes(n) ? [true, true] : [false, false];
};

const meshOf = (k: number, shut = false): Mesh => {
  const g = D.kindDetail[k]!.mesh.geometry;
  return meshFrom(shut ? [g, softTopShape()] : [g], kindLook(k), D.kindMask[k]!);
};
const look = (k: number, shut = false): ReturnType<typeof lookAt> =>
  lookAt(meshOf(k, shut), kindLook(k), coupled(k));

describe('cars have their parts where they belong', () => {
  const lampOf = (M: Mesh, t: number): boolean =>
    /^0\.(9|5[0-9])/.test(M.col[t]!) && Math.abs(M.n[3 * t]!) > 0.99;
  const cars = KINDS.filter((k) => k === KIND.car || (k >= 100 && k < 118));
  it.each(cars.map((k): [string, number] => [names.get(k)!, k]))('%s: lamps sit on the body', (_, k) => {
    const M = meshOf(k);
    const half = kindLook(k).length / 2;
    let n = 0;
    for (let t = 0; t < M.count; t++) {
      const [x, y, z] = [0, 1, 2].map(
        (q) => (M.p[9 * t + q]! + M.p[9 * t + 3 + q]! + M.p[9 * t + 6 + q]!) / 3,
      ) as V;
      // (the only parts that stand out of the nose and the tail by 3 cm)
      if (!lampOf(M, t) || Math.abs(Math.abs(x) - half - 0.03) > 0.002) continue;
      n++;
      for (const [dy, dz] of [
        [-0.05, -0.12],
        [-0.05, 0.12],
        [0.05, -0.12],
        [0.05, 0.12],
      ] as const) {
        const yy = Math.min(Math.max(y + dy, y - 0.04), y + 0.04);
        const H = hits(M, [x + Math.sign(x), yy, z + dz * 0.5], [-Math.sign(x), 0, 0]);
        const body = H.find(([d]) => d > 1.02);
        expect(body && body[0] < 1.1, `at ${[x, yy, z].map((q) => q.toFixed(2)).join()}`).toBe(true);
      }
    }
    expect(n).toBe(8);
  });
  it('nobody sticks out of the two-seater when its roof is shut', () => {
    const roof = softTopShape().getAttribute('position');
    const l = kindLook(KIND.roadster);
    let top = 0;
    for (let i = 0; i < roof.count; i++) top = Math.max(top, roof.getY(i) * l.height);
    const M = meshOf(KIND.roadster, true);
    // from above one meets the roof, never a head or a seat, over all of its length
    const seen = new Set<string>();
    for (let x = -l.length / 2; x < l.length / 2; x += 0.03)
      for (let z = -0.9; z < 0.9; z += 0.03) {
        const H = hits(M, [x, 3, z], [0.001, -1, 0.001])[0];
        if (H) seen.add(M.col[H[1]]!);
      }
    const open = meshOf(KIND.roadster);
    const people = open.col.filter((c) => /^0\.(7|5|0[3-9]|1|2|4)/.test(c));
    expect(top).toBeGreaterThan(1.1);
    expect(people.length).toBeGreaterThan(20);
    for (const c of ['0.75,0.45,0.29', '0.56,0.27,0.15']) expect(seen.has(c), c).toBe(false);
  });
});

describe('vehicles are solid from every side', () => {
  it.each(KINDS.map((k): [string, number] => [names.get(k)!, k]))('%s', { timeout: 60_000 }, (_, k) => {
    const r = look(k);
    expect(r.holes).toEqual([]);
    expect(r.close).toEqual([]);
  });
  it('the two-seater with its roof shut', { timeout: 60_000 }, () => {
    expect(look(KIND.roadster, true).holes).toEqual([]);
  });
});
