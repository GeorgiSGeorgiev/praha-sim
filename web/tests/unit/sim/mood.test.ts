// The happiness of the houses (M8 part 6): every cause alone moves it the right way, and it comes back.
import { describe, expect, it } from 'vitest';
import type { NetworkData } from '../../../src/sim/data/network';
import { MODE, ONLY_NEW, ONLY_OLD, type TransitData } from '../../../src/sim/data/transit';
import { MoodSystem, nearest } from '../../../src/sim/mood';
import { FACTORS, points, type HomesFile } from '../../../src/sim/mood/model';
import { CLOSE_TRAM, REASON } from '../../../src/sim/closures';
import { EVENT, STAGE, type ProjectPlaces, type SimEvent } from '../../../src/sim/protocol';
import type { MacroFlows } from '../../../src/sim/traffic/demand';
import type { Vehicles } from '../../../src/sim/traffic/vehicles';
import { createWorld, type SimWorld } from '../../../src/sim/world';

const w8 = (none_at: number, full_at: number, pts: number) => ({
  name: { en: '', cs: '' },
  none_at,
  full_at,
  points: pts,
  sources: [],
});
// the shape of data/curated/mood_factors.M1.yaml
const factors: HomesFile['factors'] = {
  noise: w8(53, 75, -10),
  air: w8(10, 40, -8),
  jam: w8(15, 75, -12),
  green: w8(1000, 300, 8),
  stop: w8(400, 1000, -8),
  transit: w8(5, 30, -10),
  school: w8(800, 2000, -5),
  doctor: w8(10, 35, -4),
  rent: w8(25, 50, -15),
  flood: w8(0, 1, -12),
  event: w8(500, 0, -5),
  site: w8(300, 0, -4),
  finished: w8(800, 200, 4),
};

/** One house (building 41) at the middle of a street of 400 m, a tram stop at 100 m, a second house far off. */
function town(days = 1) {
  const file: HomesFile = {
    version: 1,
    districts: [
      { name: 'Praha 1', rent: 500, own: true, share: 40 },
      { name: 'Praha 7', rent: 400, own: true, share: 30 },
    ],
    id: [41, 9],
    x: [0, 3000],
    z: [30, 30],
    people: [30, 10],
    district: [0, 1],
    school: [300, 300],
    doctor: [300, 300],
    green: [900, 900],
    wet: [2500, 65535],
    wetBar: [65535, 65535],
    model: {
      base: 72,
      risk_open: 0.35,
      risk_kept: 0.1,
      q100: 4020,
      detour: 1.3,
      commute_min: 26,
      delay_share: 0.5,
      queue_max_min: 30,
    },
    factors,
  };
  const net = {
    vx: new Float32Array([-200, 200, 2990, 3010]),
    vz: new Float32Array([0, 0, 200, 200]),
    vertStart: new Uint32Array([0, 2, 4]),
    edgeFrom: new Uint32Array([0, 2]),
    edgeFlags: new Uint8Array(2),
    speed: new Float32Array([13.9, 13.9]),
    length: new Float32Array([400, 20]),
  } as unknown as NetworkData;
  const macro: MacroFlows = {
    n: 4,
    flow: new Uint16Array(96).map((_, i) => (i % 4 < 2 ? 300 : 1)),
    speed: new Uint8Array(96).fill(40),
    heavy: new Uint8Array([30, 30, 0, 0]),
  };
  // one tram line past the house: 144 trips a day of 07–19 h, every 5 minutes
  const T = 144;
  const transit = {
    routeMode: new Uint8Array([MODE.tram]),
    stopX: new Float32Array([-800, 100, 900]),
    stopZ: new Float32Array([0, 0, 0]),
    patShape: new Uint16Array([0]),
    patStart: new Uint32Array([0, 3]),
    patStop: new Uint16Array([0, 1, 2]),
    patDist: new Float32Array([0, 900, 1700]),
    profPattern: new Uint16Array([0]),
    tripRoute: new Uint16Array(T),
    tripProfile: new Uint32Array(T),
    tripStart: Uint32Array.from({ length: T }, (_, i) => 7 * 3600 + i * 300),
    tripDays: new Uint8Array(T).fill(days),
  } as unknown as TransitData;
  const w: SimWorld = createWorld(1, { vehicles: 10, peds: 10 }, {}, 100);
  const now = { newLines: false, cut: Infinity };
  const cars = { n: 0, alive: new Uint8Array(4), stopT: new Float32Array(4), slot: new Int32Array(4) };
  const mood = new MoodSystem({
    transit: () => transit,
    service: () => ({ newLines: now.newLines, cutFrom: () => now.cut, cuts: now.cut < Infinity ? 1 : 0 }),
    roads: () => ({ net, macro }),
    vehicles: () => cars as unknown as Vehicles,
  });
  mood.setHomes(file);
  const run = (ticks = 2400): number => {
    for (let i = 0; i < ticks; i++) {
      w.tick++;
      mood.tick(w, 0.1);
    }
    return mood.home(41)!.value;
  };
  const projects = (p: Partial<ProjectPlaces>): void => mood.onCommand(w, { t: 'projects', done: [], ...p });
  return { w, mood, macro, transit, now, cars, run, projects };
}

const square = (x: number, z: number, r: number): number[] => [
  x - r,
  z - r,
  x + r,
  z - r,
  x + r,
  z + r,
  x - r,
  z + r,
  x - r,
  z - r,
];
const fire = { id: 1, kind: EVENT.fire, x: 60, z: 30, stage: STAGE.onSite } as SimEvent;

/** What happens, how to take it back, and the only causes it may move. */
const CAUSES: [string, 'up' | 'down', string[], (t: ReturnType<typeof town>) => () => void][] = [
  [
    'a queue at the door',
    'down',
    ['jam'],
    ({ w, cars }) => {
      cars.n = 4;
      for (let i = 0; i < 4; i++) {
        const s = w.agents.spawn(1, 0);
        w.agents.pos[4 * s] = 10 * i - 20;
        cars.alive[i] = 1;
        cars.stopT[i] = 300;
        cars.slot[i] = s;
      }
      return () => (cars.n = 0);
    },
  ],
  [
    'people made to step aside for a car',
    'down',
    ['jam'],
    ({ w, mood }) => {
      const s = w.agents.spawn(2, 0);
      w.agents.pos[4 * s + 2] = 10;
      const tick = mood.tick.bind(mood);
      mood.tick = (world, dt) => {
        w.agents.nudge[s] = w.tick;
        tick(world, dt);
      };
      return () => (mood.tick = tick);
    },
  ],
  [
    'more traffic: louder, and the air worse',
    'down',
    ['noise', 'air'],
    (t) => {
      const old = t.macro.flow.slice();
      for (let i = 0; i < 96; i++) if (i % 4 < 2) t.macro.flow[i] = 1500;
      t.projects({});
      return () => {
        t.macro.flow.set(old);
        t.projects({});
      };
    },
  ],
  [
    'a tram line cut before the stop',
    'down',
    ['stop', 'transit'],
    ({ now }) => {
      now.cut = 500;
      return () => (now.cut = Infinity);
    },
  ],
  [
    'a tram line a project takes away',
    'down',
    ['stop', 'transit'],
    (t) => {
      t.now.newLines = true;
      return () => (t.now.newLines = false);
    },
  ],
  [
    'a flood in the house',
    'down',
    ['flood'],
    ({ w }) => {
      w.flood.q = 3000;
      return () => (w.flood.q = 0);
    },
  ],
  [
    'a fire near by',
    'down',
    ['event'],
    ({ w }) => {
      w.events.set(fire);
      return () => w.events.remove(1);
    },
  ],
  [
    'a building site',
    'down',
    ['site'],
    (t) => {
      t.projects({ sites: [square(150, 30, 50)] });
      return () => t.projects({});
    },
  ],
  [
    'a finished project',
    'up',
    ['finished'],
    (t) => {
      t.projects({ finished: [square(150, 30, 50)] });
      return () => t.projects({});
    },
  ],
  [
    'a new park',
    'up',
    ['green'],
    (t) => {
      t.projects({ parks: [square(200, 100, 50)] });
      return () => t.projects({});
    },
  ],
];

describe('happiness of the houses', () => {
  it.each(CAUSES)('%s moves it %s, by its own cause alone, and back', (_name, way, own, start) => {
    const t = town(own.includes('transit') ? 1 | ONLY_OLD : 1);
    const before = t.run();
    const was = new Map(t.mood.home(41)!.reasons.map((r) => [r.factor, r.points]));
    const stop = start(t);
    const after = t.run();
    if (way === 'up') expect(after).toBeGreaterThan(before + 0.4);
    else expect(after).toBeLessThan(before - 0.4);
    const is = new Map(t.mood.home(41)!.reasons.map((r) => [r.factor, r.points]));
    for (const f of FACTORS) if (!own.includes(f)) expect(is.get(f) ?? 0, f).toBeCloseTo(was.get(f) ?? 0, 3);
    stop();
    expect(t.run(12000)).toBeCloseTo(before, 0);
  });

  it('gets better with a planned tram line', () => {
    const t = town();
    t.transit.tripDays.fill(1);
    t.transit.tripDays.fill(1 | ONLY_NEW, 0, 120);
    const before = t.run();
    t.now.newLines = true;
    expect(t.run()).toBeGreaterThan(before + 1);
  });

  it('leaves a house far away alone', () => {
    const t = town();
    t.run();
    const far = t.mood.home(50)!.value;
    t.w.events.set(fire);
    t.projects({ sites: [square(150, 30, 50)] });
    t.w.closures.add(REASON.demonstration, CLOSE_TRAM, [0, 0, 50, 0], 10, 0);
    t.run();
    expect(t.mood.home(50)!.value).toBeCloseTo(far, 1);
    expect(t.mood.home(50)!.district).toBe('Praha 7');
  });

  it('names the strongest reasons first, and the mean of a district is that of its people', () => {
    const t = town();
    const v = t.run();
    const h = t.mood.home(41)!;
    const p = h.reasons.map((r) => Math.abs(r.points));
    expect(p).toEqual([...p].sort((a, b) => b - a));
    expect(h.reasons.length).toBeGreaterThanOrEqual(3);
    const [all, one] = t.mood.districts();
    expect(one!.value).toBeCloseTo(v, 3);
    expect(all!.value).toBeCloseTo((30 * v + 10 * t.mood.home(50)!.value) / 40, 3);
    expect(t.mood.home(12345)).toBeNull();
  });

  it('counts points between their two marks, whichever way they run', () => {
    expect(points(factors.green!, 1200)).toBeCloseTo(0);
    expect(points(factors.green!, 650)).toBeCloseTo(4);
    expect(points(factors.green!, 100)).toBe(8);
    expect(points(factors.noise!, 64)).toBeCloseTo(-5);
    expect(nearest([square(0, 0, 10)], 0, 0)).toBe(0);
    expect(nearest([square(0, 0, 10)], 30, 0)).toBe(20);
  });
});
