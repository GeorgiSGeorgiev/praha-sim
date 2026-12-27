// The finish test of M8 (docs/m8-plan.md): for one project in the area (the tram on Wenceslas Square) and for
// the D0 ring, the same simulation is measured before and after finishing: ground and lines open, lorries on
// the main roads, the happiness of the people near. Undoing gives back what was. On the built pilot data.
import { beforeAll, describe, expect, it } from 'vitest';
import { nearest, type MoodSystem } from '../../src/sim/mood';
import type { EditStore } from '../../src/edits/store';
import { ProjectStore } from '../../src/projects/store';
import type { Project, ProjectFile } from '../../src/projects/types';
import { ONLY_NEW } from '../../src/sim/data/transit';
import { MAX_SECTIONS } from '../../src/sim/transit/consists';
import { hasPilot, pilotGlobal, pilotSim } from './pilot';

const TRAM = 'con-wenceslas-tram';
const RING = 'con-d0-518-519';
/** People counted as living near a project, and near a main road (m). */
const NEAR_M = 300;
const ROAD_M = 120;
/** From the middle of a double track to a tram on it (m). */
const TRACK_M = 8;
/** A main road carries this many vehicles a day in both directions. */
const MAIN = 15_000;

interface Measure {
  /** Building sites the project keeps fenced off, trams seen on its new track in an hour of the game. */
  fenced: number;
  trams: number;
  /** Lorry and vehicle kilometres a day on the main roads. */
  lorryKm: number;
  allKm: number;
  /** Mean happiness near the project or along the main roads with many lorries, and over the whole area. */
  near: number;
  area: number;
}

describe.skipIf(!hasPilot)('the finish test of M8', () => {
  let S: Awaited<ReturnType<typeof pilotSim>>;
  let store: ProjectStore;
  const main: number[] = [];
  let homesByRoad: number[] = [];
  const project = (id: string): Project => store.list.find((p) => p.id === id)!;

  const tell = (): void => {
    void S.core.handle({ t: 'projects', done: store.finishedIds, ...store.places() });
  };
  const daily = (l: number): number => {
    const m = S.sys('traffic').flows.macro;
    let q = 0;
    for (let h = 0; h < 24; h++) q += m.flow[h * m.n + l]!;
    return q;
  };

  /** Lets a finished project settle in (the houses follow slowly), then measures. */
  function measure(id: string): Measure {
    const p = project(id);
    const { w, core } = S;
    const mood = S.sys('mood') as MoodSystem;
    for (let k = 0; k < 6000; k++) {
      w.tick++;
      mood.tick(w, 0.1);
    }
    const seen = new Set<number>();
    const T = S.sys('transit');
    const paths = p.lines.map((l) => l.path);
    if (p.area === 'pilot')
      for (let k = 0; k < 3000; k++) {
        core.step(100);
        for (let i = 0; k % 5 === 0 && i < T.activeN; i++) {
          const trip = T.active[i] >> 1;
          const o = T.slots[T.active[i] * MAX_SECTIONS] * 4;
          // other lines cross the square: only trips over the new track count
          if (!T.hasDrawn[T.active[i]] || o < 0 || !(T.data.tripDays[trip] & ONLY_NEW)) continue;
          if (nearest(paths, w.agents.pos[o]!, w.agents.pos[o + 2]!) < TRACK_M) seen.add(trip);
        }
      }
    const { net, macro } = S.sys('traffic').flows;
    let [lorryKm, allKm] = [0, 0];
    for (const l of main) {
      const km = (daily(l) * net.length[l >> 1]!) / 1000;
      allKm += km;
      lorryKm += (km * macro.heavy[l]!) / 1000;
    }
    const f = mood.file!;
    let [sum, people] = [0, 0];
    for (const i of homesByRoad) {
      sum += mood.value[i]! * f.people[i]!;
      people += f.people[i]!;
    }
    return {
      fenced: p.site && !store.finished(id) ? p.site.lots.length : 0,
      trams: seen.size,
      lorryKm,
      allKm,
      near: p.area === 'pilot' ? mood.around(p.x, p.z, NEAR_M).value : sum / people,
      area: mood.around(0, 0, 1e6).value,
    };
  }

  beforeAll(async () => {
    S = await pilotSim(Date.UTC(2026, 5, 3, 9), { vehicles: 50, peds: 0, parked: 0 });
    store = new ProjectStore(
      pilotGlobal<ProjectFile>('projects')!.projects,
      null as unknown as EditStore,
      256,
    );
    // the switch itself; how it is drawn has its own tests (projects.test.ts)
    store.lapse = () => undefined;
    tell();
    const p = project(TRAM);
    S.w.window.set({
      poly: [p.x - 500, p.z - 500, p.x + 500, p.z - 500, p.x + 500, p.z + 500, p.x - 500, p.z + 500],
      camX: p.x,
      camZ: p.z,
      camY: 300,
      draw: 900,
    });
    const { net, macro } = S.sys('traffic').flows;
    const lorryRoads: number[][] = [];
    for (let e = 0; e < net.edgeFrom.length; e++) {
      const [a, b] = [daily(2 * e), daily(2 * e + 1)];
      if (a + b < MAIN) continue;
      main.push(2 * e, 2 * e + 1);
      if (a * macro.heavy[2 * e]! + b * macro.heavy[2 * e + 1]! < 500 * 1000) continue;
      const line: number[] = [];
      for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]!; v++) line.push(net.vx[v]!, net.vz[v]!);
      lorryRoads.push(line);
    }
    const f = (S.sys('mood') as MoodSystem).file!;
    homesByRoad = Array.from(f.x, (_, i) => i).filter((i) => nearest(lorryRoads, f.x[i]!, f.z[i]!) < ROAD_M);
  }, 120_000);

  const table = (id: string, rows: Record<string, Measure>): void =>
    console.log(
      `${id}\n${Object.entries(rows)
        .map(
          ([k, m]) =>
            `${k}: ${Object.entries(m)
              .map(([n, v]) => `${n} ${(v as number).toFixed(2)}`)
              .join(', ')}`,
        )
        .join('\n')}`,
    );

  it(
    'the tram on Wenceslas Square: ground open, trams run, people near are happier',
    { timeout: 200_000 },
    () => {
      const before = measure(TRAM);
      store.set(TRAM, true);
      tell();
      const after = measure(TRAM);
      store.set(TRAM, false);
      tell();
      // (trams on their way over the new track still drive to the end of it: stops, lights, a queue)
      let undone = measure(TRAM);
      let rounds = 1;
      for (; undone.trams > 0 && rounds < 3; rounds++) undone = measure(TRAM);
      table(TRAM, { before, after, undone });
      console.log(`${TRAM}: the new track was empty after at most ${5 * rounds} min`);
      expect(before.fenced).toBeGreaterThan(0);
      expect(after.fenced).toBe(0);
      expect(before.trams).toBe(0);
      expect(after.trams).toBeGreaterThan(3);
      expect(undone.trams).toBe(0);
      expect(after.near).toBeGreaterThan(before.near + 1);
      expect(undone.near).toBeCloseTo(before.near, 0);
      expect(after.lorryKm).toBeCloseTo(before.lorryKm, 5);
    },
  );

  it('the D0 ring: far fewer lorries on the main roads, deliveries stay', { timeout: 200_000 }, () => {
    const before = measure(RING);
    store.set(RING, true);
    tell();
    const after = measure(RING);
    store.set(RING, false);
    tell();
    const undone = measure(RING);
    table(RING, { before, after, undone });
    expect(main.length).toBeGreaterThan(100);
    expect(homesByRoad.length).toBeGreaterThan(100);
    expect(after.lorryKm / before.lorryKm).toBeLessThan(0.75);
    expect(after.lorryKm / before.lorryKm).toBeGreaterThan(0.4); // those that deliver here still come
    expect(Math.abs(after.allKm / before.allKm - 1)).toBeLessThan(0.02);
    expect(after.near).toBeGreaterThan(before.near);
    expect(undone.lorryKm).toBe(before.lorryKm);
    expect(undone.near).toBeCloseTo(before.near, 1);
  });
});
