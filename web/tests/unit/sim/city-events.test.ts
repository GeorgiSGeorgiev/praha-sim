// City events (M6 Part 6): the marathon closes each of its streets to vehicles (not to people) for its
// hours, shows on the board with its crowd, and opens everything when it ends or is called off.
import { describe, expect, it } from 'vitest';
import { CityEventSystem } from '../../../src/sim/events/city-events';
import { CLOSE_CAR, CLOSE_PED, LEVEL, REASON } from '../../../src/sim/closures';
import { EVENT, STAGE } from '../../../src/sim/protocol';
import { createWorld } from '../../../src/sim/world';

describe('city events', () => {
  it('closes the listed streets for the event hours and opens them after', () => {
    const w = createWorld(1, { vehicles: 0, peds: 0 }, {}, 50);
    w.time = Date.UTC(2026, 4, 3, 6, 0);
    const sys = new CityEventSystem();
    sys.setData({
      version: 2,
      events: [
        {
          id: 'm',
          kind: 'marathon',
          name: { cs: 'Maraton', en: 'Marathon' },
          x: 0,
          z: 0,
          lines: [
            [0, 0, 100, 0],
            [100, 0, 100, 200, 150, 260],
          ],
          hours: 1,
          people: 30,
        },
      ],
    });
    sys.onCommand(w, { t: 'cityEvent', id: 'nope' });
    expect(w.closures.list.length).toBe(0);
    sys.onCommand(w, { t: 'cityEvent', id: 'm' });
    // the streets to traffic, and the race's own track between its barriers to people on foot
    const all = w.closures.list.filter((c) => c.reason === REASON.marathon);
    const track = all.filter((c) => c.modes === CLOSE_PED);
    const cl = all.filter((c) => c.modes !== CLOSE_PED);
    expect(track.length).toBe(2);
    expect(track.every((c) => c.hw <= 3)).toBe(true);
    expect(cl.length).toBe(2);
    for (const c of cl) {
      expect(c.modes & CLOSE_CAR).toBeTruthy();
      expect(c.modes & CLOSE_PED).toBe(0);
    }
    const row = () => w.events.list().find((e) => e.kind === EVENT.marathon);
    expect(row()?.people).toBe(30);
    // spectators' points: one per street after the seconds left
    expect(row()!.items.length).toBe(1 + 2 * 2);
    for (let k = 0; k < 20; k++) {
      w.tick++;
      w.time += 60_000;
      sys.tick(w);
    }
    expect(row()).toBeDefined();
    for (let k = 0; k < 50; k++) {
      w.tick++;
      w.time += 60_000;
      sys.tick(w);
    }
    // over: the streets stay shut while the last runners come in and the barriers go
    expect(row()!.stage).toBe(STAGE.over);
    expect(w.closures.list.length).toBe(4);
    w.calls.now += 200;
    sys.tick(w);
    expect(row()).toBeUndefined();
    expect(w.closures.list.length).toBe(0);
    // called off early
    sys.onCommand(w, { t: 'cityEvent', id: 'm' });
    expect(w.closures.list.length).toBe(4);
    sys.onCommand(w, { t: 'cityEvent', id: 'm', end: true });
    expect(row()!.stage).toBe(STAGE.over);
    w.calls.now += 200;
    sys.tick(w);
    expect(w.closures.list.length).toBe(0);
    expect(sys.stats().ended).toBe(2);
  });

  it('a race closes its one course, each stretch at its own level', () => {
    const w = createWorld(1, { vehicles: 0, peds: 0 }, {}, 50);
    const sys = new CityEventSystem();
    const course = [0, 0, null, 3, 8, 0, null, 3, 16, 0, 180, 3, 24, 0, 180, 3];
    sys.setData({
      version: 2,
      events: [
        {
          id: 'm',
          kind: 'marathon',
          name: { cs: 'Maraton', en: 'Marathon' },
          x: 0,
          z: 0,
          lines: [[0, 50, 100, 50]],
          levels: [LEVEL.ground],
          course,
          runs: [
            [LEVEL.ground, 0, 2],
            [LEVEL.tunnel, 2, 4],
          ],
          hours: 1,
          people: 30,
        },
      ],
    });
    sys.onCommand(w, { t: 'cityEvent', id: 'm' });
    const track = w.closures.list.filter((c) => c.modes === CLOSE_PED);
    expect(track.map((c) => c.level)).toEqual([LEVEL.ground, LEVEL.tunnel]);
    // no gap between the stretches
    expect(track[0]!.line).toEqual([0, 0, 8, 0, 16, 0]);
    expect(track[1]!.line).toEqual([16, 0, 24, 0]);
    expect(sys.course(w, w.events.list()[0]!.id)).toEqual([course]);
  });
});
