// Turn signals (M6b Part 2): cars indicate before turning at a junction, left or right, and never both.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { FLAG_BLINK_L, FLAG_BLINK_R, FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { TURN_LEFT, TURN_RIGHT } from '../../../src/sim/traffic/junctions';
import { createWorld } from '../../../src/sim/world';

describe('turn signals', () => {
  it('are on before a turn, on the side of the turn', () => {
    const w = createWorld(3, { vehicles: 400, peds: 0 }, {}, 2000);
    const traffic = new TrafficSystem();
    void traffic.init(w, 0);
    traffic.setNetwork(grid(), 400);
    w.window.set({
      poly: [300, 300, 700, 300, 700, 700, 300, 700],
      camX: 500,
      camZ: 500,
      camY: 400,
      draw: 600,
    });
    w.time = Date.UTC(2026, 11, 2, 7, 0);
    w.speed = 1;
    let left = 0;
    let right = 0;
    let wrong = 0;
    for (let k = 0; k < 1200; k++) {
      w.tick++;
      w.dt = 0.1;
      w.time += 100;
      traffic.tick(w, 0.1);
      w.agents.endTick(FLAG_SOURCE);
      if (k < 200 || k % 10) continue;
      const V = traffic.veh!;
      const L = traffic.links!;
      const J = traffic.junctionData!;
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i]) continue;
        // (the lamps are set every other tick, rarer out of view: a turn chosen in between shows then)
        if ((i & 1) !== (w.tick & 1) || V.far[i]) continue;
        const f = w.agents.flags[V.slot[i]!]!;
        expect(f & FLAG_BLINK_L && f & FLAG_BLINK_R).toBeFalsy();
        const l = V.link[i]!;
        const n = V.next[i]!;
        // straight on its lane, near a junction it turns at: the signal matches the turn
        if (n < 0 || V.prev[i]! >= 0 || J.internal(l) || L.length[l]! - V.s[i]! > 30) continue;
        if (Math.abs(L.offset0[l]! + V.lane[i]! * 3.2 - V.lat[i]!) > 0.7 || V.why[i] === 16) continue;
        const t = J.turn(l, n);
        if (t === TURN_LEFT) {
          if (f & FLAG_BLINK_L) left++;
          else wrong++;
        }
        if (t === TURN_RIGHT) {
          if (f & FLAG_BLINK_R) right++;
          else wrong++;
        }
      }
    }
    expect(left).toBeGreaterThan(5);
    expect(right).toBeGreaterThan(5);
    expect(wrong).toBe(0);
  });

  it('lets a left-turner with a queue behind it take a short gap, the oncoming driver waiting (2026-12-21)', () => {
    const w = createWorld(5, { vehicles: 900, peds: 0 }, {}, 2000);
    const traffic = new TrafficSystem();
    void traffic.init(w, 0);
    traffic.setNetwork(grid(), 900);
    w.window.set({
      poly: [300, 300, 700, 300, 700, 700, 300, 700],
      camX: 500,
      camZ: 500,
      camY: 400,
      draw: 600,
    });
    w.time = Date.UTC(2026, 11, 2, 7, 0);
    w.speed = 1;
    const waits = new Map<number, number>();
    for (let k = 0; k < 3000; k++) {
      w.tick++;
      w.dt = 0.1;
      w.time += 100;
      traffic.tick(w, 0.1);
      w.agents.endTick(FLAG_SOURCE);
      const V = traffic.veh!;
      const J = traffic.junctionData!;
      for (let i = 0; i < V.n; i++)
        if (V.alive[i] && V.why[i] === 3 && V.next[i]! >= 0 && J.turn(V.link[i]!, V.next[i]!) === TURN_LEFT)
          waits.set(w.agents.id[V.slot[i]!]!, Math.max(waits.get(w.agents.id[V.slot[i]!]!) ?? 0, V.wait[i]!));
    }
    const st = traffic.stats() as { courtesy: number };
    // (on this grid the effect is small: most long waits there are at lights and give-way lines, not
    // for the oncoming flow. Over seeds 5-8 and the rule changes of 2026-12-21/22, 6 to 11 of about 100
    // left-turners waited over 30 s: this bound catches a breakdown, not the courtesy's size)
    expect([...waits.values()].filter((x) => x > 30).length).toBeLessThanOrEqual(12);
    expect(st.courtesy).toBeGreaterThan(0);
  }, 30_000); // 3000 ticks of 900 vehicles: about 2 s alone, over 5 s beside other runs
});
