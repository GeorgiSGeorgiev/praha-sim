import { describe, expect, it } from 'vitest';
import { PedSystem } from '../../../src/sim/peds';
import {
  ARCH,
  HOURLY,
  POSE,
  sampleArch,
  sampleArchAt,
  stayAt,
  touristHour,
} from '../../../src/sim/peds/archetypes';
import { pedsFromNetwork, SPOT, type PedData } from '../../../src/sim/data/peds';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE, POSE_MASK, POSE_SHIFT } from '../../../src/sim/protocol';
import { ZONE_VISIBLE } from '../../../src/sim/lod-window';
import { grid } from './grid';

/** The test grid's sidewalks with a café, a bench, a sight and a park on edges in and near the view. */
function data(): PedData {
  const d = pedsFromNetwork(grid());
  const spots: [number, number, number][] = [
    [SPOT.food, 22, 120],
    [SPOT.bench, 24, 100],
    [SPOT.sight, 26, 200],
    [SPOT.park, 13, 60],
    [SPOT.shop, 15, 80],
  ];
  d.spotKind = Uint8Array.from(spots.map((s) => s[0]));
  d.spotEdge = Uint32Array.from(spots.map((s) => s[1]));
  d.spotS = Float32Array.from(spots.map((s) => s[2]));
  d.spotWeight = new Uint8Array(spots.length).fill(200);
  d.spotX = new Float32Array(spots.length);
  d.spotZ = new Float32Array(spots.length);
  return d;
}

describe('pedestrian archetypes', () => {
  it('mix by hour: tourists by day, joggers early and late, fewer people at night', () => {
    const count = (h: number) => {
      const n = new Array<number>(9).fill(0);
      for (let k = 0; k < 2000; k++) n[sampleArch(h, (k + 0.5) / 2000)]!++;
      return n;
    };
    const night = count(3);
    const noon = count(13);
    const morning = count(7);
    expect(noon[ARCH.tourist]!).toBeGreaterThan(night[ARCH.tourist]!);
    expect(morning[ARCH.jogger]!).toBeGreaterThan(noon[ARCH.jogger]!);
    expect(morning[ARCH.office]!).toBeGreaterThan(night[ARCH.office]!);
    expect(HOURLY[3]!).toBeLessThan(0.1);
    expect(HOURLY[13]!).toBeGreaterThan(0.6);
  });

  it('poses by place: sit on a bench, photos at a sight for tourists', () => {
    expect(stayAt(ARCH.elderly, SPOT.bench, 0.5)[0]).toBe(POSE.sit);
    expect(stayAt(ARCH.tourist, SPOT.sight, 0.5)[0]).toBe(POSE.photo);
    expect(stayAt(ARCH.jogger, SPOT.bench, 0.9)[1]).toBe(0); // joggers run on
  });
});

describe('pedestrian system', () => {
  function run(ticks: number) {
    const w = createWorld(7, { vehicles: 0, peds: 400 }, {}, 1000);
    const sys = new PedSystem();
    void sys.init(w, 2);
    sys.setData(data(), 400);
    w.window.set({
      poly: [400, 400, 600, 400, 600, 600, 400, 600],
      camX: 500,
      camZ: 500,
      camY: 300,
      draw: 600,
    });
    w.time = Date.UTC(2026, 6, 2, 11, 0); // 13:00 Prague
    w.speed = 1;
    const seen = new Set<number>();
    const spawnedInView: number[] = [];
    const poses = new Set<number>();
    for (let t = 0; t < ticks; t++) {
      w.tick++;
      w.dt = 0.5;
      sys.tick(w, 0.5);
      for (let s = 0; s < w.agents.count; s++) {
        const id = w.agents.id[s]!;
        if (!id) continue;
        poses.add((w.agents.flags[s]! & POSE_MASK) >> POSE_SHIFT);
        if (seen.has(id)) continue;
        seen.add(id);
        if (w.agents.flags[s]! & FLAG_SOURCE) continue;
        const o = s * 4;
        if (w.window.zone(w.agents.pos[o]!, w.agents.pos[o + 2]!) === ZONE_VISIBLE) spawnedInView.push(id);
      }
      w.agents.endTick(FLAG_SOURCE);
      for (let s = 0; s < w.agents.count; s++)
        if (w.agents.id[s]) expect(Number.isFinite(w.agents.pos[s * 4]!)).toBe(true);
    }
    return { sys, spawnedInView, poses, w };
  }

  it('fills the window, spawns in view only at doors, walks, stays in poses and goes in', () => {
    const { sys, spawnedInView, poses } = run(1200);
    const q = sys.query() as { live: number; wentIn: number; doors: number };
    expect(q.live).toBeGreaterThan(20);
    expect(spawnedInView).toEqual([]);
    expect(poses.has(POSE.walk)).toBe(true);
    expect(poses.has(POSE.stand) || poses.has(POSE.sit) || poses.has(POSE.photo)).toBe(true);
    expect(q.wentIn).toBeGreaterThan(0);
  });

  it('a person standing in the way of a vehicle for long leaves (each waiting for the other)', () => {
    const { sys, w } = run(200);
    const P = sys.P!;
    let i = 0;
    while (i < P.n && !P.alive[i]) i++;
    const slot = P.slot[i]!;
    const id = w.agents.id[slot]!;
    const blockers = (sys.query() as { blockers: number }).blockers;
    for (let t = 0; t < 40; t++) {
      w.tick++;
      w.dt = 0.5;
      w.agents.nudge[slot] = w.tick; // a car finds them in its way at every tick
      sys.tick(w, 0.5);
      w.agents.endTick(FLAG_SOURCE);
    }
    // (a newcomer may have taken the freed index i since: with another agent slot)
    expect(P.alive[i] === 1 && P.slot[i] === slot && w.agents.id[slot] === id).toBe(false);
    expect((sys.query() as { blockers: number }).blockers).toBe(blockers + 1);
  });

  it('a jump of the camera fills a long street at once, not a person a tick (Charles Bridge, 2026-12-28)', () => {
    const w = createWorld(7, { vehicles: 0, peds: 400 }, {}, 1000);
    const sys = new PedSystem();
    void sys.init(w, 2);
    sys.setData(data(), 400);
    const spots = (sys as unknown as { spots: { dens: Float32Array } }).spots;
    const e = 22;
    spots.dens[e] = 0.6;
    const v = sys.data!.net.vertStart[e]!;
    const [x, z] = [sys.data!.net.vx[v]!, sys.data!.net.vz[v]!];
    w.time = Date.UTC(2026, 6, 2, 11, 0);
    w.speed = 1;
    w.window.set({ poly: [x - 300, z - 300, x + 300, z - 300, x + 300, z + 300, x - 300, z + 300], camX: x, camZ: z, camY: 200, draw: 600 }); // prettier-ignore
    w.jumped = true;
    for (let t = 0; t < 20; t++) {
      w.tick++;
      w.dt = 0.1;
      sys.tick(w, 0.1);
      w.jumped = false;
      w.agents.endTick(FLAG_SOURCE);
    }
    const P = sys.P!;
    let on = 0;
    for (let i = 0; i < P.n; i++) if (P.alive[i] && P.link[i]! >> 1 === e) on++;
    expect(on).toBeGreaterThan(0.5 * 0.6 * sys.data!.net.length[e]!);
  });

  it('is deterministic', () => {
    const a = run(300).sys.P!;
    const b = run(300).sys.P!;
    expect(Array.from(a.s.subarray(0, a.n))).toEqual(Array.from(b.s.subarray(0, b.n)));
  });
});

describe('tourist share by place (footfall)', () => {
  it('follows the edge share at the busiest tourist hour and never adds tourists where it is 0', () => {
    let peak = 0;
    for (let h = 0; h < 24; h++) if (touristHour(h) > touristHour(peak)) peak = h;
    expect(touristHour(peak)).toBeCloseTo(1, 5);
    const share = (t: number, h: number) => {
      let n = 0;
      for (let i = 0; i < 2000; i++)
        if (sampleArchAt(h, t, ((i * 7919) % 2000) / 2000, ((i * 104729) % 2000) / 2000) === ARCH.tourist)
          n++;
      return n / 2000;
    };
    expect(share(0.6, peak)).toBeCloseTo(0.6, 1);
    expect(share(0, peak)).toBe(0);
    expect(share(0.6, 3)).toBeLessThan(share(0.6, peak));
  });
});
