import { describe, expect, it } from 'vitest';
import { marchTime, rowAt, ROW_M, type StreetEventDef } from '../../../src/core/street-events';
import { newTake, PHASE, shootAt } from '../../../src/core/film-take';
import { CLOSE_CAR, CLOSE_PED } from '../../../src/sim/closures';
import { apart } from '../../../src/core/event-ground';
import { GatheringSystem } from '../../../src/sim/events/gatherings';
import { KIND } from '../../../src/sim/kinds';
import { EVENT, STAGE } from '../../../src/sim/protocol';
import { createWorld, type SimWorld } from '../../../src/sim/world';

const text = (s: string) => ({ cs: s, en: s });
const spot = (id: string, x: number, more: Partial<StreetEventDef> = {}): StreetEventDef => ({
  id,
  kind: 'protest',
  pool: 'protest',
  name: text(id),
  x,
  z: 0,
  lines: [[x - 20, 0, x + 20, 0]],
  hours: 1,
  people: 100,
  stage: [x, 0, 0, 0],
  stand: [x - 5, 0, x - 8, 2, x - 12, -3],
  ...more,
});
const film = (id: string, x: number, more: Partial<StreetEventDef> = {}): StreetEventDef =>
  spot(id, x, {
    kind: 'film',
    pool: 'film',
    stage: undefined,
    ground: [x - 30, -30, x + 30, -30, x + 30, 30, x - 30, 30],
    ...more,
  });
const way = (id: string, z: number, points: number): StreetEventDef => ({
  ...spot(id, 0),
  kind: 'march',
  z,
  stage: undefined,
  stand: undefined,
  lines: [],
  walkers: 80,
  course: Array.from({ length: points }, (_, k) => [k * 8, z, null, 3]).flat(),
  runs: [[0, 0, points]],
});

function city(
  defs: StreetEventDef[],
  fairs: object[] = [],
): [SimWorld, GatheringSystem, (s: number) => void] {
  const w = createWorld(7, {} as never, {} as never, 64);
  const g = new GatheringSystem();
  void g.init(w, 0);
  g.setData({ version: 3, events: defs }, fairs as never);
  w.time = Date.UTC(2026, 5, 10, 10);
  let agent = 0;
  const run = (s: number): void => {
    for (let k = 0; k < s * 10; k++) {
      w.tick++;
      w.time += 6000;
      agent += 0.1;
      w.calls.now = agent;
      g.tick(w, 0.1);
    }
  };
  return [w, g, run];
}

describe('gatherings', () => {
  it('every click starts another protest somewhere else, several at once, until there is no more room', () => {
    const defs = [spot('a', 0), spot('b', 400), spot('c', 800), spot('d', 820)];
    const [w, g] = city(defs);
    for (let k = 0; k < 6; k++) g.onCommand(w, { t: 'cityEvent', id: 'protest' });
    expect(g.running.length).toBe(3); // (c and d lie on one square)
    expect(new Set(g.running.map((r) => r.def.id)).size).toBe(3);
    expect(g.refused).toBe(3);
    for (const e of w.events.list()) expect(e.kind).toBe(EVENT.demonstration);
  });

  it('an event of the calendar goes while another season is shown, and is back on its day', () => {
    const [w, g, run] = city([spot('saint', 0, { when: { from: '06-10', to: '06-10', hours: [9, 20] } })]);
    run(6);
    expect(g.running.map((r) => r.def.id)).toEqual(['saint']);
    w.look = Date.UTC(2026, 11, 10, 12);
    run(6);
    expect(w.events.list()[0]?.stage).toBe(STAGE.over);
    run(70);
    expect(g.running.length).toBe(0);
    w.look = null;
    run(6);
    expect(g.running.map((r) => r.def.id)).toEqual(['saint']);
  });

  it('two film shoots never touch, even partly, however they are started', () => {
    const [w, g] = city([film('x@1', 0), film('y@1', 60), film('z@1', 900)]);
    g.onCommand(w, { t: 'cityEvent', id: 'x@1' });
    g.onCommand(w, { t: 'cityEvent', id: 'y@1' });
    expect(g.running.map((r) => r.def.id)).toEqual(['x@1']);
    g.onCommand(w, { t: 'cityEvent', id: 'z' });
    expect(g.running.length).toBe(2);
    for (let k = 0; k < 9; k++) g.onCommand(w, { t: 'cityEvent', id: 'film' });
    for (const a of g.running)
      for (const b of g.running) if (a !== b) expect(apart(a.def, b.def)).toBeGreaterThan(0);
  });

  it('a shoot started by hand takes the place of another, is ready soon, and stays until it is stopped', () => {
    const scene = { key: 'x', len: 20, at: [0, 0, 0] as [number, number, number] };
    const [w, g, run] = city([film('x@1', 0), film('y@1', 60, { scene })]);
    g.onCommand(w, { t: 'cityEvent', id: 'x@1' });
    run(5);
    g.onCommand(w, { t: 'cityEvent', id: 'y@1', manual: true });
    run(20);
    expect(g.running.map((r) => r.def.id)).toEqual(['y@1']);
    const r = g.running[0]!;
    expect(shootAt(r.def, r.t, newTake()).phase).toBe(PHASE.talk);
    run(25);
    expect(shootAt(r.def, r.t, newTake()).phase).toBe(PHASE.action);
    g.onCommand(w, { t: 'cityEvent', id: 'y@1', take: true });
    expect(shootAt(r.def, r.t + 0.05, newTake()).phase).toBe(PHASE.slate);
    run(600);
    expect(g.running.length).toBe(1);
    g.onCommand(w, { t: 'cityEvent', id: 'y@1', end: true });
    run(70);
    expect(g.running.length).toBe(0);
    expect(w.closures.list.length).toBe(0);
  });

  it('a yearly event ends a shoot in its way, then begins on its day', () => {
    const day = spot('street-x', 10, {
      kind: 'gathering',
      pool: undefined,
      when: { from: '06-10', to: '06-10', hours: [13, 18] },
    });
    const [w, g, run] = city([film('x@1', 0), day]);
    g.onCommand(w, { t: 'cityEvent', id: 'x@1', durationS: 86400 });
    run(150); // 14:30 in Prague
    expect(g.running.map((r) => r.def.id)).toEqual(['street-x']);
    run(400);
    expect(g.running.length).toBe(0);
    expect(w.closures.list.length).toBe(0);
  });

  it('is not held where a market stands, nor out of its weather', () => {
    const fair = {
      id: 'f',
      kind: 'market',
      name: text('f'),
      x: 0,
      z: 0,
      crowd: 1,
      from: '06-01',
      to: '06-30',
      hours: [0, 24],
    };
    const [w, g] = city(
      [spot('a', 0, { clash: ['f'] }), film('n@1', 500, { needs: { weather: 'snow' } })],
      [fair],
    );
    g.onCommand(w, { t: 'cityEvent', id: 'protest' });
    g.onCommand(w, { t: 'cityEvent', id: 'film' });
    expect(g.running.length).toBe(0);
    w.weather.snowCm = 4;
    g.onCommand(w, { t: 'cityEvent', id: 'film' });
    expect(g.running.length).toBe(1);
  });

  it('people wait until no car stands on their ground, a column halts before one', () => {
    const [w, g, run] = city([way('m', 0, 126), spot('a', 0, { z: 400, stand: [0, 400, 4, 402] })]);
    const car = w.agents.spawn(3, KIND.car, 0);
    w.agents.set(car, 60, 0, 0, 0);
    g.onCommand(w, { t: 'cityEvent', id: 'm' });
    g.onCommand(w, { t: 'cityEvent', id: 'a' });
    run(20);
    const [m, a] = g.running;
    expect(m!.t).toBe(0);
    expect(a!.t).toBeGreaterThan(18);
    w.agents.set(car, 400, 0, 0, 0);
    run(330);
    const front = rowAt(m!.t, 0, 20 * ROW_M);
    expect(front).toBeGreaterThan(330);
    expect(front).toBeLessThan(400);
    expect(m!.row.halt).toBe(true);
    // (one that never leaves does not stop it for good)
    run(200);
    expect(rowAt(m!.t, 0, 20 * ROW_M)).toBeGreaterThan(400);
  });

  it('shuts the streets ahead of a march and opens them again behind it', () => {
    const d = way('m', 0, 126); // 1 km
    const [w, g, run] = city([d]);
    g.onCommand(w, { t: 'cityEvent', id: 'm' });
    const cars = () => w.closures.list.filter((c) => c.modes & CLOSE_CAR);
    const reach = () => cars().flatMap((c) => c.line.filter((_, k) => k % 2 === 0));
    expect(Math.max(...reach())).toBeLessThan(500);
    run(400);
    expect(Math.min(...reach())).toBeGreaterThan(200);
    const front = rowAt(g.running[0]!.t, 0, 20 * ROW_M);
    expect(Math.max(...reach())).toBeGreaterThan(Math.min(1000, front + 200));
    expect(w.closures.list.some((c) => c.modes & CLOSE_PED)).toBe(true);
    run(marchTime(80, 1000) - 400 + 2);
    expect(g.running[0]!.row.stage).toBe(STAGE.over);
    run(62);
    expect(w.closures.list.length).toBe(0);
    expect(w.events.size).toBe(0);
  });
});
