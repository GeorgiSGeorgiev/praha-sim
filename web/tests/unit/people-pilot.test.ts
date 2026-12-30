// A person clicked on the street (M8 part 8), on the built pilot data: the same person always gives the same
// answer, the ages fit how they look, nothing is made up of those it should not be, and the way told is the
// way they then walk.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Person } from '../../src/sim/mood/people';
import { ARCH } from '../../src/sim/peds/archetypes';
import type { Journey } from '../../src/sim/peds/journey';
import { hasPilot, pilotSim } from './pilot';

type Who = Journey & { who: Person | null };
type Sim = Awaited<ReturnType<typeof pilotSim>>;

describe.skipIf(!hasPilot)('people on the street', () => {
  let S: Sim;
  const ask = async (id: number): Promise<Who | null> => {
    const [r] = await S.core.handle({ t: 'query', id: 1, what: `who:${id}` });
    return (r as unknown as { result: Who | null }).result;
  };
  const run = (ticks: number): void => {
    for (let k = 0; k < ticks; k++) S.core.step(100);
  };
  const everybody = (): number[] => {
    const P = S.sys('peds').P;
    const out: number[] = [];
    for (let i = 0; i < P.n; i++) if (P.alive[i]) out.push(S.w.agents.id[P.slot[i]]!);
    return out;
  };

  beforeAll(async () => {
    S = await pilotSim(Date.UTC(2026, 4, 13, 9, 0), { vehicles: 50, peds: 600, parked: 0 });
    S.w.window.set({
      poly: [-300, -300, 700, -300, 700, 700, -300, 700],
      camX: 200,
      camZ: 200,
      camY: 300,
      draw: 900,
    });
    run(100);
  }, 120_000);

  it('gives the same answer for the same person, from the census of where they live', async () => {
    const ids = everybody();
    expect(ids.length).toBeGreaterThan(200);
    const first = new Map<number, Who>();
    for (const id of ids) first.set(id, (await ask(id))!);
    run(50);
    let same = 0;
    let known = 0;
    for (const [id, a] of first) {
      const b = await ask(id);
      if (!b) continue;
      expect(b.who).toEqual(a.who);
      same++;
      const p = a.who;
      if (([ARCH.tourist, ARCH.police, ARCH.homeless, ARCH.pupil, ARCH.busker] as number[]).includes(a.arch))
        expect(p).toBeNull();
      if (!p) continue;
      known++;
      expect(p.name).toMatch(/^\p{L}+$/u);
      expect(p.district).toMatch(/^Praha( \d+|-\p{L}+)$/u);
      if (a.arch === ARCH.elderly) expect(p.age).toBeGreaterThan(65);
      if (a.arch === ARCH.pram) expect(p.household).toBeGreaterThan(1);
      expect(p.does === 'retired').toBe(p.age >= 65);
    }
    expect(same).toBeGreaterThan(100);
    expect(known).toBeGreaterThan(50);
  });

  it('tells the way they then walk', async () => {
    const P = S.sys('peds').P;
    // the point of the told way nearest to each place they are at later
    const told = new Map<number, Who>();
    for (const id of everybody()) {
      const j = (await ask(id))!;
      if (j.goal && j.metres > 60 && j.arch !== ARCH.pupil) told.set(id, j);
    }
    expect(told.size).toBeGreaterThan(60);
    const off = new Map<number, number>();
    const walked = new Map<number, number>();
    const goalOf = new Map<number, string>();
    const key = (i: number): string => `${P.goalEdge[i]}:${P.goalS[i]}`;
    for (let i = 0; i < P.n; i++) if (P.alive[i]) goalOf.set(S.w.agents.id[P.slot[i]]!, key(i));
    for (let k = 0; k < 40; k++) {
      run(10);
      for (let i = 0; i < P.n; i++) {
        const id = P.alive[i] ? S.w.agents.id[P.slot[i]]! : 0;
        const j = told.get(id);
        // (they may think again: a closed street, a crossing nobody lets them over; then the card changes too)
        if (!j || goalOf.get(id) !== key(i) || P.timer[i] > 0) continue;
        const o = P.slot[i] * 4;
        const [x, z] = [S.w.agents.pos[o]!, S.w.agents.pos[o + 2]!];
        let d = Infinity;
        expect(j.way.every(Number.isFinite)).toBe(true);
        for (let q = 0; q < j.way.length; q += 3)
          d = Math.min(d, Math.hypot(j.way[q]! - x, j.way[q + 2]! - z));
        off.set(id, Math.max(off.get(id) ?? 0, d));
        walked.set(id, Math.hypot(x - j.x, z - j.z));
      }
    }
    const far = [...off].filter(([id]) => walked.get(id)! > 20).map(([, d]) => d);
    expect(far.length).toBeGreaterThan(40);
    const on = far.filter((d) => d < 12).length / far.length;
    console.log('ways told', far.length, 'kept to', on.toFixed(3), 'worst', Math.max(...far).toFixed(1));
    expect(on).toBeGreaterThan(0.95);
  });
});
