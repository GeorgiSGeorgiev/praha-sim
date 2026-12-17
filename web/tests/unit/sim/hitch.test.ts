import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { ARTIC_LEN, FIFTH_WHEEL_M, KIND, KIND_LOOK, TRAILER_KINGPIN_M } from '../../../src/sim/kinds';

const PIN_MID = KIND_LOOK[KIND.trailer]!.length / 2 - TRAILER_KINGPIN_M;

describe('articulated lorries', () => {
  it('pull a trailer that keeps to the fifth wheel, follows the heading and leaves with the tractor', () => {
    const w = createWorld(5, { vehicles: 400, peds: 0 }, {}, 2000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(grid(), 400);
    w.window.set({
      poly: [400, 400, 600, 400, 600, 600, 400, 600],
      camX: 500,
      camZ: 500,
      camY: 400,
      draw: 600,
    });
    w.time = Date.UTC(2026, 11, 2, 7, 0);
    w.speed = 1;
    const step = () => {
      w.tick++;
      w.dt = 0.1;
      sys.tick(w, 0.1);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 20; k++) step();
    // on the primary road through the middle (z = 500), away from the junctions
    sys.onCommand(w, { t: 'spawn', kind: KIND.tractor, x: 120, z: 500 });
    const A = w.agents;
    const tractors = () => {
      const out: number[] = [];
      for (let s = 0; s < A.count; s++) if (A.id[s] && A.kind[s] === KIND.tractor) out.push(s);
      return out;
    };
    const [slot] = tractors();
    expect(slot).toBeDefined();
    const t = A.tow[slot!]!;
    expect(A.kind[t]).toBe(KIND.trailer);
    const V = sys.veh!;
    let i = -1;
    for (let k = 0; k < V.n; k++) if (V.alive[k] && V.slot[k] === slot) i = k;
    expect(V.len[i]).toBeCloseTo(ARTIC_LEN);
    let maxD = 0;
    for (let k = 0; k < 300 && A.id[slot!] && A.tow[slot!] === t; k++) {
      step();
      const o = slot! * 4;
      const p = t * 4;
      const d = Math.hypot(A.pos[o]! - A.pos[p]!, A.pos[o + 2]! - A.pos[p + 2]!);
      maxD = Math.max(maxD, d);
      expect(d).toBeLessThanOrEqual(FIFTH_WHEEL_M + PIN_MID + 0.01);
      expect(d).toBeGreaterThan(FIFTH_WHEEL_M + PIN_MID - 2.5);
    }
    expect(maxD).toBeGreaterThan(FIFTH_WHEEL_M + PIN_MID - 0.05);
    // on a straight the trailer lines up behind the tractor
    if (A.tow[slot!] === t) {
      const dh = Math.abs(
        Math.atan2(
          Math.sin(A.pos[slot! * 4 + 3]! - A.pos[t * 4 + 3]!),
          Math.cos(A.pos[slot! * 4 + 3]! - A.pos[t * 4 + 3]!),
        ),
      );
      expect(dh).toBeLessThan(0.6);
      sys.remove(w, i, true);
      expect(A.isLeaving(t)).toBe(true);
      expect(A.tow[slot!]).toBe(-1);
    }
  });
});
