// The police stop a vehicle (user 2026-12-28: "a lorry was stopped by the police, but no police ever came"): it never
// stands without them, the two stand where they block no junction, officers walk up, and after it both drive on.
// Where no police car can come, it is not stopped at all.
import { expect, it } from 'vitest';
import { KIND } from '../../../src/sim/kinds';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { SCENE_STOP } from '../../../src/sim/traffic/scene-types';
import { createWorld } from '../../../src/sim/world';
import { grid } from './grid';

function town(): { sys: TrafficSystem; w: ReturnType<typeof createWorld>; step: () => void } {
  const w = createWorld(1, { vehicles: 400, peds: 0 }, {}, 3000);
  const sys = new TrafficSystem();
  void sys.init(w, 0);
  sys.setNetwork(grid(8, 250), 400);
  const poly = [850, 850, 1150, 850, 1150, 1150, 850, 1150];
  w.window.set({ poly, camX: 1000, camZ: 1000, camY: 300, draw: 600 });
  w.time = Date.UTC(2026, 11, 2, 11, 0);
  w.speed = 1;
  w.dt = 0.25;
  const step = (): void => {
    w.tick++;
    sys.tick(w, w.dt);
    w.agents.endTick(FLAG_SOURCE);
  };
  for (let k = 0; k < 120; k++) step();
  const R = sys.response!;
  R.accidents.rate.fill(0);
  R.violations.speedingP = R.violations.redRunP = 0;
  return { sys, w, step };
}

/** A vehicle that drives in the middle of its street, not one already wanted. */
function driver(sys: TrafficSystem, w: ReturnType<typeof createWorld>, tried: Set<number>): number {
  const V = sys.veh!;
  for (let j = 0; j < V.n; j++) {
    const o = V.slot[j]! * 4;
    if (!V.alive[j] || V.kind[j] === KIND.police || V.kind[j] === KIND.bicycle || V.keep[j]) continue;
    if (V.v[j]! < 3 || V.s[j]! > 120 || tried.has(V.slot[j]!)) continue;
    if (Math.hypot(w.agents.pos[o]! - 1000, w.agents.pos[o + 2]! - 1000) < 260) return j;
  }
  return -1;
}

it('whoever stands stopped has the police behind it, clear of the junction, with officers on foot; then both drive on', () => {
  const { sys, w, step } = town();
  const R = sys.response!;
  const V = sys.veh!;
  const [win, L] = [sys['window']!, sys['window']!['L']];
  const tried = new Set<number>();
  let [stood, alone, onFoot] = [0, 0, 0];
  for (let k = 0; k < 4800; k++) {
    step();
    const t = sys['stepper']!.t;
    if (k % 80 === 0) {
      const i = driver(sys, w, tried);
      if (i >= 0) {
        tried.add(V.slot[i]!);
        R.stops.start(w, V, win, 0, i, t);
      }
    }
    for (const sc of R.scenes.list) {
      if (sc.type !== SCENE_STOP || sc.done) continue;
      const [i, u] = [sc.vis[0]!, sc.units[0]!];
      if (!sc.secured || !V.alive[i] || V.v[i]! > 0.2 || V.hold[i] === Infinity) continue;
      stood++;
      const [a, b] = [V.slot[i]! * 4, u.slot * 4];
      const P = w.agents.pos;
      if (Math.hypot(P[a]! - P[b]!, P[a + 2]! - P[b + 2]!) > 25) alone++;
      expect(V.s[i]! - V.len[i]!).toBeGreaterThan(8);
      expect(V.s[i]!).toBeLessThan(L.length[V.link[i]!]! - 8);
      for (let s = 0; s < w.agents.count; s++) if (w.agents.kind[s] === 23) onFoot++;
    }
  }
  expect(R.stops.made).toBeGreaterThan(3);
  expect(stood).toBeGreaterThan(200);
  expect(alone).toBe(0);
  expect(onFoot).toBeGreaterThan(stood);
  // nobody is left standing, and no officer is left behind
  for (let k = 0; k < 2400 && R.scenes.list.some((q) => q.type === SCENE_STOP); k++) step();
  expect(R.scenes.list.filter((q) => q.type === SCENE_STOP)).toHaveLength(0);
  for (let j = 0; j < V.n; j++) if (V.alive[j] && tried.has(V.slot[j]!)) expect(V.hold[j]).toBe(Infinity);
});

it('nobody is stopped where no police car can come', () => {
  const { sys, w, step } = town();
  const R = sys.response!;
  const V = sys.veh!;
  // (no police out on the streets, and none can drive in)
  R.stops['patrol'] = () => -1;
  const i = driver(sys, w, new Set());
  expect(R.stops.start(w, V, sys['window']!, 0, i, sys['stepper']!.t)).toBeNull();
  for (let k = 0; k < 400; k++) step();
  expect(R.scenes.list.filter((q) => q.type === SCENE_STOP)).toHaveLength(0);
  expect(V.hold[i]).toBe(Infinity);
});
