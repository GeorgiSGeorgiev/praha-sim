// A flood with a course over time (M6b Part 5): its discharge, the barrier sections built in order and
// taken down in reverse, a late section letting the water in, people leaving first, a skip of the clock,
// and metro trains running through shut stations.
import { describe, expect, it } from 'vitest';
import { NEVER_Q, type FloodData } from '../../../src/sim/data/flood';
import { builtShare, floodSections, standing } from '../../../src/sim/data/flood-sections';
import type { TransitData } from '../../../src/sim/data/transit';
import {
  BASE_Q,
  courseQ,
  COURSE_H,
  PEAK_H,
  PHASE,
  RISE_H,
  WARN_H,
} from '../../../src/sim/events/flood-course';
import { FloodSystem } from '../../../src/sim/events/flood';
import { FloodedRoads } from '../../../src/sim/traffic/flooded';
import { buildLinks } from '../../../src/sim/traffic/links';
import { grid } from './grid';
import { FloodMetro, METRO_ALL_Q } from '../../../src/sim/events/flood-metro';
import { distAt } from '../../../src/sim/transit/timetable';
import { createWorld } from '../../../src/sim/world';

/**
 * Two mobile lines 1 km apart, each 100 m long, and a row of cells behind each: those behind the first
 * get wet from `needA` m³/s, behind the second from `needB`; edge 0 lies behind the first, 1 the second.
 */
function data(needA: number, needB: number): FloodData {
  const nx = 400;
  const row = 20;
  const index: number[] = [];
  const wetQ: number[] = [];
  for (let k = 0; k < 20; k++) {
    index.push(row * nx + 10 + k, row * nx + 210 + k);
    wetQ.push(needA, needB);
  }
  const N = index.length;
  return {
    q: Uint16Array.from([100, 3000, 6000]),
    chainX: Float32Array.from([0]),
    chainZ: Float32Array.from([0]),
    wse: Float32Array.from([180, 190, 200]),
    x0: 0,
    z0: 0,
    cell: 5,
    nx,
    nz: 400,
    index: Uint32Array.from(index),
    ground: new Float32Array(N).fill(181),
    chain: new Uint16Array(N),
    wetQ: Uint16Array.from(wetQ),
    wetQBar: new Uint16Array(N).fill(NEVER_Q),
    roadQ: Uint16Array.from([needA, needB]),
    roadQBar: Uint16Array.from([NEVER_Q, NEVER_Q]),
    walkQ: new Uint16Array(0),
    walkQBar: new Uint16Array(0),
    barStart: Uint32Array.from([0, 2, 4]),
    barX: Float32Array.from([50, 150, 1050, 1150]),
    barZ: Float32Array.from([90, 90, 90, 90]),
    barTop: Float32Array.from([195, 195]),
    barMobile: Uint8Array.from([1, 1]),
  };
}
const net = {
  vertStart: [0, 2, 4],
  vx: [60, 100, 1060, 1100],
  vz: [102, 102, 102, 102],
};

function run(d: FloodData, peak: number) {
  const w = createWorld(1, { vehicles: 0, peds: 0 }, {}, 100);
  const f = new FloodSystem();
  f.setData(w, d);
  w.flood.homes = { x: [100, 3000], z: [102, 3000], people: [40, 70] };
  w.flood.mapRoads(net);
  w.time = Date.UTC(2026, 5, 1, 0, 0);
  f.tick(w);
  f.onCommand(w, { t: 'flood', course: peak });
  const ahead = (h: number) => {
    w.tick++;
    w.time += h * 3_600_000;
    f.tick(w);
  };
  return { w, f, ahead, q: () => f.query(w) as Record<string, number> };
}

describe('the course of a flood', () => {
  it('rises over two days to its peak, stays a day and falls back', () => {
    expect(courseQ(4000, 0)).toBe(BASE_Q);
    expect(courseQ(4000, WARN_H + RISE_H / 2)).toBeCloseTo((4000 + BASE_Q) / 2, 0);
    expect(courseQ(4000, WARN_H + RISE_H + PEAK_H / 2)).toBe(4000);
    expect(courseQ(4000, COURSE_H)).toBe(BASE_Q);
    for (let h = 1; h < COURSE_H; h++) {
      const up = courseQ(4000, h) >= courseQ(4000, h - 1);
      expect(up || h > WARN_H + RISE_H).toBe(true);
    }
  });
});

describe('barrier sections', () => {
  it('are built lowest ground first, each keeping its own streets', () => {
    const s = floodSections(data(3000, 1500)); // the second line's streets are lower
    expect(s.n).toBe(2);
    expect(Array.from(s.need)).toEqual([1500, 3000]);
    expect(Array.from(s.ofLine)).toEqual([1, 0]);
    expect(s.nearest(100, 100)).toBe(1);
    expect(standing(s, 0.6, 0)).toBe(1);
    expect(standing(s, 1, 0)).toBe(3);
    expect(standing(s, 1, 2)).toBe(1);
    expect(builtShare(s, 1, 0.75)).toBeCloseTo(0.5, 5);
  });

  it('stand in time in a course, come down in reverse and leave nothing closed', () => {
    const { w, ahead, q } = run(data(3500, 2500), 4000);
    const seen: number[] = [];
    let shut = 0;
    for (let h = 0; h < COURSE_H + 2; h++) {
      ahead(1);
      if (seen[seen.length - 1] !== w.flood.up) seen.push(w.flood.up);
      if (w.flood.roadClosed(0) || w.flood.roadClosed(1)) shut++;
    }
    expect(seen).toEqual([0, 1, 3, 1, 0]);
    expect(shut).toBe(0);
    expect(w.flood.q).toBe(0);
    expect(q().peak).toBe(0);
    expect(w.events.list().length).toBe(0);
  });

  it('built too late let the water in, until it falls', () => {
    const { w, ahead, q } = run(data(3500, 400), 4000);
    ahead(WARN_H + RISE_H + 1); // at the peak, in one skip
    expect(q().phase).toBe(PHASE.peak);
    expect(w.flood.q).toBe(4000);
    expect(q().lost).toBe(1); // the low streets: the river passed 400 before the section stood
    expect(w.flood.roadClosed(1)).toBe(true);
    expect(w.flood.roadClosed(0)).toBe(false);
    ahead(COURSE_H);
    expect(w.flood.roadClosed(1)).toBe(false);
    expect(q().lost).toBe(0);
  });

  it('go up at once when asked, wherever the water is', () => {
    const { w, f } = run(data(3500, 400), 0);
    f.onCommand(w, { t: 'flood', q: 4000 });
    expect(w.flood.roadClosed(1)).toBe(true);
    f.onCommand(w, { t: 'flood', barriers: 'up' });
    expect(w.flood.barriers).toBe(true);
    expect(w.flood.roadClosed(1)).toBe(false);
  });
});

describe('people and the metro in a flood', () => {
  it('leave the homes the water would reach before it comes', () => {
    const { w, ahead, q } = run(data(2000, 2500), 4000);
    expect(q().people).toBe(40);
    ahead(3);
    expect(q().evacuated).toBe(0);
    ahead(14);
    expect(w.flood.leaving.length).toBe(1);
    expect(q().evacuated).toBeGreaterThan(5);
    ahead(20);
    expect(q().evacuated).toBe(40);
    expect(w.flood.q).toBeLessThan(2400);
  });

  it('a train runs through a shut station without stopping', () => {
    // three stops 1 km apart; 60 s between them, 30 s at the middle one
    const d = {
      profStart: [0, 3],
      profPattern: [0],
      patStart: [0, 3],
      patDist: [0, 1000, 2000],
      patStop: [0, 1, 2],
      arr: [0, 60, 150],
      dep: [0, 90, 150],
    } as unknown as TransitData;
    expect(distAt(d, 0, 60)).toBe(1000);
    expect(distAt(d, 0, 85)).toBe(1000);
    const skip = Uint8Array.from([0, 1, 0]);
    let last = distAt(d, 0, 50, skip);
    for (let t = 55; t <= 100; t += 5) {
      const at = distAt(d, 0, t, skip);
      expect(at - last).toBeGreaterThan(30); // always moving
      last = at;
    }
    expect(distAt(d, 0, 150, skip)).toBe(2000);
  });

  it('the whole network closes above the 2002 flood, with buses along the lines', () => {
    const w = createWorld(1, { vehicles: 0, peds: 0 }, {}, 100);
    w.flood.metroLines = [[0, 0, 900, 0, 1800, 0]];
    w.dt = 0.1;
    const m = new FloodMetro();
    w.flood.q = METRO_ALL_Q - 10;
    w.flood.rev++;
    m.tick(w, null);
    expect(w.flood.metroOff).toBe(false);
    w.flood.q = METRO_ALL_Q + 10;
    w.flood.rev++;
    m.tick(w, null);
    expect(w.flood.metroOff).toBe(true);
    expect(w.closures.busAsks.length).toBe(4 * 4);
    w.flood.q = 0;
    w.flood.rev++;
    m.tick(w, null);
    expect(w.flood.metroOff).toBe(false);
  });
});

describe('rising water', () => {
  it('closes only the streets it newly reaches, and opens each as it falls', () => {
    const net = grid();
    const w = createWorld(1, { vehicles: 0, peds: 0 }, {}, 10);
    const roads = new FloodedRoads(net, buildLinks(net));
    const Q = new Uint16Array(net.edgeFrom.length).fill(NEVER_Q);
    Q[0] = 1000;
    Q[1] = 2000;
    w.flood.roadQ = Q;
    w.flood.roadQBar = Q;
    const at = (q: number) => {
      w.flood.q = q;
      w.flood.rev++;
      roads.sync(w, 0);
      return w.closures.list.map((c) => c.id);
    };
    const first = at(1000);
    expect(first.length).toBeGreaterThan(0);
    const rev = w.closures.rev;
    expect(at(1500)).toEqual(first); // nothing new under water: nothing for the systems to remap
    expect(w.closures.rev).toBe(rev);
    const both = at(2000);
    expect(both.slice(0, first.length)).toEqual(first);
    expect(both.length).toBeGreaterThan(first.length);
    expect(at(1500)).toEqual(first);
    expect(at(0)).toEqual([]);
    expect(roads.edges).toBe(0);
  });
});
