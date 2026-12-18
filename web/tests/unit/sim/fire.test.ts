// Fire model and system (M6 Part 4): growth, fire-fighting, burn-out, spread odds, the call, the
// board row and the damaged → repaired states. No traffic here: the units' arrival is set by hand.
import { describe, expect, it } from 'vitest';
import { Rng } from '../../../src/core/rng';
import { withSquares, type FireData } from '../../../src/sim/data/fire';
import { FireModel, FS, FULL_HEAT, OUT_HEAT } from '../../../src/sim/events/fire-model';
import { FireSystem } from '../../../src/sim/events/fire';
import { KIND } from '../../../src/sim/kinds';
import { EVENT, FIRE_ITEM, STAGE } from '../../../src/sim/protocol';
import { createWorld } from '../../../src/sim/world';

/** A terrace of n houses 10 m apart, each sharing `shared` m with the next; 200 m² each. */
function terrace(n: number, shared = 12, residential = true): FireData {
  const nbStart = new Uint32Array(n + 1);
  const nb: number[] = [];
  const sh: number[] = [];
  for (let i = 0; i < n; i++) {
    nbStart[i] = nb.length;
    if (i > 0) {
      nb.push(i - 1);
      sh.push(shared);
    }
    if (i < n - 1) {
      nb.push(i + 1);
      sh.push(shared);
    }
  }
  nbStart[n] = nb.length;
  return withSquares({
    id: Uint32Array.from({ length: n }, (_, i) => 100 + i),
    x: Float32Array.from({ length: n }, (_, i) => i * 10),
    z: new Float32Array(n),
    height: new Float32Array(n).fill(18),
    area: new Float32Array(n).fill(200),
    flags: new Uint8Array(n).fill(residential ? 1 : 0),
    nbStart,
    nb: Uint32Array.from(nb),
    shared: Float32Array.from(sh),
  });
}

const noSpread = (): void => {};
const noOut = (): void => {};

describe('fire model', () => {
  it('grows to a developed fire in about 8 min and burns out unfought', () => {
    const m = new FireModel(terrace(1));
    m.ignite(0, 1);
    const rng = new Rng(1);
    let t = 0;
    while (m.heat[0]! < 0.8 && t < 3600) {
      m.step(1, rng, noSpread, noOut);
      t++;
    }
    expect(t).toBeGreaterThan(300);
    expect(t).toBeLessThan(720);
    while (m.state[0] === FS.burning && t < 6 * 3600) {
      m.step(1, rng, noSpread, noOut);
      t++;
    }
    expect(m.state[0]).toBe(FS.damaged);
    expect(t).toBeLessThan(4 * 3600);
    expect(m.ignite(0, 2)).toBe(false); // damaged: cannot burn again until repaired
    m.repair(0);
    expect(m.ignite(0, 2)).toBe(true);
  });

  it('two engines and a ladder put a developed fire out in 10–40 min', () => {
    const m = new FireModel(terrace(1));
    m.ignite(0, 1);
    const rng = new Rng(2);
    for (let t = 0; t < 600; t++) m.step(1, rng, noSpread, noOut);
    m.attack[0] = 2.5;
    let t = 0;
    while (m.state[0] === FS.burning && t < 7200) {
      m.step(1, rng, noSpread, noOut);
      t++;
    }
    expect(m.heat[0]).toBeLessThan(OUT_HEAT);
    expect(t).toBeGreaterThan(600);
    expect(t).toBeLessThan(2400);
  });

  it('a fire fought early rarely spreads to the next house (about 3 %)', () => {
    // the middle house of three, fought from 10 min (first crew at about 8 min + hose lines)
    const d = terrace(3);
    const rng = new Rng(7);
    const trials = 1500;
    let spread = 0;
    for (let k = 0; k < trials; k++) {
      const m = new FireModel(d);
      m.ignite(1, 1);
      let lit = false;
      const on = (): void => {
        lit = true;
      };
      for (let t = 0; t < 3600 && m.state[1] === FS.burning && !lit; t++) {
        if (t === 600) m.attack[1] = 2.5;
        m.step(1, rng, on, noOut);
      }
      if (lit) spread++;
    }
    expect(spread / trials).toBeLessThan(0.07);
  });

  it('an unfought fire sets a touching neighbour alight 10–15 min after it is fully developed', () => {
    const d = terrace(2);
    const rng = new Rng(11);
    const after: number[] = [];
    for (let k = 0; k < 400; k++) {
      const m = new FireModel(d);
      m.ignite(0, 1);
      let full = -1;
      let lit = -1;
      const on = (): void => {
        lit = 1;
      };
      for (let t = 0; t < 7200 && lit < 0 && m.state[0] === FS.burning; t++) {
        m.step(1, rng, on, noOut);
        if (full < 0 && m.heat[0]! >= FULL_HEAT) full = t;
        if (lit > 0) after.push((t - full) / 60);
      }
    }
    after.sort((a, b) => a - b);
    expect(after.length).toBeGreaterThan(300);
    const median = after[after.length >> 1]!;
    expect(median).toBeGreaterThan(9);
    expect(median).toBeLessThan(16);
  });
});

describe('fire system', () => {
  function setup(residential: boolean) {
    const w = createWorld(3, { vehicles: 10, peds: 0 }, {}, 64);
    w.time = Date.UTC(2026, 5, 1, 10);
    const sys = new FireSystem();
    sys.setData(terrace(3, 12, residential));
    return { w, sys };
  }
  function tick(w: ReturnType<typeof createWorld>, sys: FireSystem, n: number): void {
    for (let i = 0; i < n; i++) {
      w.tick++;
      w.dt = 1;
      w.calls.now += 1;
      w.time += 1000;
      sys.tick(w, 1);
    }
  }

  it('a fire calls level I units, is fought, goes out, ends the call and is repaired', () => {
    const { w, sys } = setup(true);
    sys.onCommand(w, { t: 'fire', id: 101, repairS: 3600 });
    expect(w.calls.list.length).toBe(1);
    const call = w.calls.list[0]!;
    expect(call.kinds).toEqual([KIND.fireEngine, KIND.fireEngine, KIND.ladder, KIND.police, KIND.ambulance]);
    const row = () => w.events.list()[0]!;
    expect(row().kind).toBe(EVENT.fire);
    expect(row().stage).toBe(STAGE.reported);
    // traffic answers the call; the units are there after 8 min
    call.answered = true;
    tick(w, sys, 480);
    expect(row().level).toBeGreaterThan(0.3);
    for (let k = 0; k < call.kinds.length; k++) call.arrived[k] = w.calls.now;
    call.onSite = call.kinds.length;
    tick(w, sys, 10);
    expect(row().stage).toBe(STAGE.onSite);
    let t = 0;
    while (!call.ended && t < 5000) {
      tick(w, sys, 10);
      t += 10;
    }
    expect(call.ended).toBe(true);
    expect(row().stage).toBe(STAGE.over);
    const items = row().items;
    expect(items.length % FIRE_ITEM).toBe(0);
    expect(items[0]).toBe(101);
    expect(items[6]).toBe(1); // damaged
    // repaired an hour (game) after going out; the event leaves the board
    tick(w, sys, 3700);
    expect(w.events.size).toBe(0);
    expect(sys.stats().repaired).toBe(1);
  });

  it('no ambulance for a building nobody lives in; a fire in a burning building is refused', () => {
    const { w, sys } = setup(false);
    sys.onCommand(w, { t: 'fire', x: 21, z: 1 });
    expect(w.calls.list[0]!.kinds).not.toContain(KIND.ambulance);
    sys.onCommand(w, { t: 'fire', id: 102 });
    expect(w.calls.list.length).toBe(1);
    expect(sys.stats().misses).toBe(1);
  });
});
