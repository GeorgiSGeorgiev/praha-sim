// The animals of the built zoo (render/zoo/herd.ts on zoo.json): half an hour of their life in every enclosure. Nobody
// leaves, walks through a barrier, a rock or another animal, slides, jumps or floats; those that need warmth stay in.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inRing, PLACE, type ZooFile } from '../../src/render/zoo/data';
import { grow, lookOf } from '../../src/render/zoo/grow';
import { apart, Herd, NOSE, type Animal, type Shape } from '../../src/render/zoo/herd';
import { barriersOf, room, thickOf } from '../../src/render/zoo/sign-spot';
import { fallSpot } from '../../src/render/zoo/structures';
import { FLIES } from '../../src/render/zoo/ways-of';

const FILE = 'public/data/zoo.json';
const has = existsSync(FILE);
const zoo = has ? (JSON.parse(readFileSync(FILE, 'utf8')) as ZooFile) : ({ enclosures: [], species: {} } as unknown as ZooFile); // prettier-ignore

/** Ground that rises, so that slopes are played too. */
const ground = (x: number, z: number): number => 190 + 0.08 * x + 2 * Math.sin(z / 19);
const shapes = new Map<string, Shape>();
const shapeOf = (id: string, male: boolean): Shape => {
  const key = `${id}${male}`;
  let s = shapes.get(key);
  if (!s) {
    const g = grow(id, zoo.species[id]!, male, 0.3);
    shapes.set(key, (s = { ...g.frame, gait: g.gait }));
  }
  return s;
};
const herdOf = (i: number, seed = 3): Herd => {
  const e = zoo.enclosures[i]!;
  const pools = e.pools.map((rings) => {
    let level = Infinity;
    for (let k = 0; k < rings[0]!.length; k += 2)
      level = Math.min(level, ground(rings[0]![k]!, rings[0]![k + 1]!));
    return { rings, level: level - 0.14 };
  });
  return new Herd(e, zoo.species, shapeOf, ground, pools, seed + i);
};
/** The trunk of an animal as a line, a good deal shorter than its nose to tail. */
const spine = (a: Animal): [number, number, number, number] => {
  const h = 0.3 * a.row.L * a.scale;
  const [c, s] = [Math.cos(a.heading), Math.sin(a.heading)];
  return [a.x - h * c, a.z - h * s, a.x + h * c, a.z + h * s];
};

/** Half an hour in steps of 0.1 s; every fault once an animal. */
function live(i: number, cold: boolean, hour: number): { faults: string[]; out: number; steps: Set<string> } {
  const e = zoo.enclosures[i]!;
  const h = herdOf(i);
  const walls = barriersOf(e);
  const t = { hour, cold, fed: false };
  h.settle(t);
  const faults = new Set<string>();
  const doing = new Set<string>();
  const last = h.animals.map((a) => ({ x: a.x, y: a.y, z: a.z, shown: a.shown }));
  let out = 0;
  for (let k = 0; k < 12000; k++) {
    t.fed = k > 9000 && k < 10500;
    h.update(0.1, t);
    if (k % 5) {
      for (const [n, a] of h.animals.entries())
        Object.assign(last[n]!, { x: a.x, y: a.y, z: a.z, shown: a.shown });
      continue;
    }
    for (const [n, a] of h.animals.entries()) {
      const was = last[n]!;
      if (a.inside) {
        if (was.shown > 0.15) faults.add(`${a.species} vanishes`);
        Object.assign(was, { shown: 0 });
        continue;
      }
      if (n === 0) out++;
      doing.add(a.doing);
      const door =
        a.shown < 1 || [a.at, a.to].some((q) => q >= 0 && e.animals[a.group]!.p[4 * q + 2] === PLACE.door);
      if (!door && !inRing(e.ring, a.x, a.z))
        faults.add(`${a.species} is outside at ${a.x.toFixed(1)},${a.z.toFixed(1)}`);
      // nor does a head hang over the fence while it stands or lies in the water
      const nose = [0.9 * NOSE * a.row.L * a.scale * Math.cos(a.heading), 0.9 * NOSE * a.row.L * a.scale * Math.sin(a.heading)] as const; // prettier-ignore
      if (
        !door &&
        a.doing !== 'sits high' &&
        (!inRing(e.ring, a.x + nose[0], a.z + nose[1]) || room(walls, a.x + nose[0], a.z + nose[1]) < 0)
      )
        faults.add(`${a.species} has its head through the barrier, ${a.doing} at place ${a.at}`);
      const step = Math.hypot(a.x - was.x, a.z - was.z);
      const fly = a.doing === 'flies' ? 3 : 1;
      if (was.shown > 0 && step > (0.1 * Math.max(a.v, 0.1) + 0.05) * fly)
        faults.add(`${a.species} jumps ${step.toFixed(2)}`);
      if (was.shown > 0 && step > 0.03 && a.doing !== 'flies') {
        // it goes where it looks
        const side = Math.abs(Math.sin(Math.atan2(a.z - was.z, a.x - was.x) - a.heading));
        if (side > 0.62) faults.add(`${a.species} slides between places ${a.at} and ${a.to}`);
        if (Math.cos(Math.atan2(a.z - was.z, a.x - was.x) - a.heading) < 0)
          faults.add(`${a.species} goes backwards between places ${a.at} and ${a.to}`);
      }
      const over = a.y - ground(a.x, a.z);
      const high = Math.max(
        0,
        ...[a.at, a.to].filter((q) => q >= 0).map((q) => e.animals[a.group]!.p[4 * q + 3]!),
      );
      const wet = [a.at, a.to].some((q) => q >= 0 && e.animals[a.group]!.p[4 * q + 2] === PLACE.water);
      if (!wet && (over > high + 0.3 + (a.doing === 'flies' ? 1.3 : 0) + 0.12 * a.row.L + 0.17 * a.row.H || over < -0.3 - 0.1 * a.row.L)) faults.add(`${a.species} ${over.toFixed(2)} over the ground`); // prettier-ignore
      Object.assign(was, { x: a.x, y: a.y, z: a.z, shown: a.shown });
    }
    if (k % 20) continue;
    const near = h.animals.filter((a) => !a.inside && a.shown > 0.5);
    for (let p = 0; p < near.length; p++)
      for (let q = p + 1; q < near.length; q++) {
        const [a, b] = [near[p]!, near[q]!];
        if (Math.abs(a.y - b.y) > 0.6 * Math.max(a.row.H * a.scale, b.row.H * b.scale)) continue;
        if (a.doing === 'flies' || b.doing === 'flies') continue;
        const d = apart(...spine(a), ...spine(b));
        if (d < 0.5 * Math.min(0.2 * a.row.L * a.scale, 0.2 * b.row.L * b.scale))
          faults.add(`${a.species} is in ${b.species}`);
      }
  }
  return { faults: [...faults].map((f) => `${e.id}: ${f}`), out, steps: doing };
}

describe.skipIf(!has)('the animals of the zoo', () => {
  const some = zoo.enclosures.flatMap((e, i) => (e.animals.length ? [i] : []));

  it('all have a look of their own', () => {
    const drawn = new Set(zoo.enclosures.flatMap((e) => e.animals.map((g) => g.s)));
    expect([...drawn].filter((s) => !lookOf(s))).toEqual([]);
  });

  it('every waterfall of the facts has water to fall into', () => {
    const falls = zoo.enclosures.filter((e) => e.has.cascade);
    expect(falls.length).toBeGreaterThan(0);
    expect(falls.filter((e) => !fallSpot(e)).map((e) => e.id)).toEqual([]);
    // and comes down before the wall, over the water
    for (const e of falls) {
      const { x, z, ux, uz, pool } = fallSpot(e)!;
      const [px, pz] = [x + 0.5 * ux, z + 0.5 * uz];
      expect(inRing(pool[0]!, px, pz), e.id).toBe(true);
      for (const [type, , , l] of e.lines)
        for (let i = 0; i + 3 < l.length; i += 2)
          expect(apart(px, pz, px, pz, l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!), `${e.id} ${type}`).toBeGreaterThan(thickOf(type, !!e.has.basalt)); // prettier-ignore
    }
  });

  it('stay where they belong on a summer day', { timeout: 120_000 }, () => {
    const all = some.map((i) => live(i, false, 11));
    expect(all.flatMap((a) => a.faults)).toEqual([]);
    const doing = new Set(all.flatMap((a) => [...a.steps]));
    for (const d of ['walks', 'eats', 'stands', 'rests', 'swims', 'sits high', 'flies'])
      expect(doing, d).toContain(d);
  });

  it(
    'those that need warmth stay in the house when it is cold, the others come out',
    { timeout: 60_000 },
    () => {
      for (const i of some) {
        const h = herdOf(i);
        h.settle({ hour: 11, cold: true, fed: false });
        for (const a of h.animals)
          if (a.row.winter) expect(a.inside, `${zoo.enclosures[i]!.id} ${a.species}`).toBe(true);
      }
      // and go in by themselves when it turns cold
      const warm = some.filter((i) => zoo.enclosures[i]!.animals.some((g) => zoo.species[g.s]!.winter));
      const left: string[] = [];
      for (const i of warm) {
        const h = herdOf(i);
        h.settle({ hour: 11, cold: false, fed: false });
        for (let k = 0; k < 9000 * (h.animals[0]!.row.form === 'tortoise' ? 3 : 1); k++)
          h.update(0.1, { hour: 11, cold: true, fed: false });
        left.push(
          ...h.animals
            .filter((a) => a.row.winter && !a.inside)
            .map((a) => `${h.e.id}: ${a.species} ${a.doing} at ${a.at}, ${a.route.length} to go`),
        );
      }
      expect(left).toEqual([]);
    },
  );

  it('most are out by day, and rest at night', { timeout: 60_000 }, () => {
    let [n, inn, rests] = [0, 0, 0];
    const poor: string[] = [];
    for (const i of some) {
      const h = herdOf(i);
      h.settle({ hour: 11, cold: false, fed: false });
      n += h.animals.length;
      const hidden = h.animals.filter((a) => a.inside).length;
      inn += hidden;
      if (hidden > 0.5 * h.animals.length)
        poor.push(`${zoo.enclosures[i]!.id} ${hidden}/${h.animals.length}`);
      for (let k = 0; k < 6000; k++) h.update(0.1, { hour: 1, cold: false, fed: false });
      rests +=
        h.animals.filter((a) => a.doing === 'rests' && !FLIES.has(a.row.form)).length /
        h.animals.length /
        some.length;
    }
    expect(poor, 'enclosures with too little room for their animals').toEqual([]);
    expect(inn / n).toBeLessThan(0.12);
    expect(rests).toBeGreaterThan(0.45);
  });

  it('do the same again with the same seed', () => {
    const run = (): number[] => {
      const h = herdOf(some[4]!);
      h.settle({ hour: 11, cold: false, fed: false });
      for (let k = 0; k < 2000; k++) h.update(0.1, { hour: 11, cold: false, fed: false });
      return h.animals.flatMap((a) => [a.x, a.z, a.heading]);
    };
    expect(run()).toEqual(run());
  });
});
