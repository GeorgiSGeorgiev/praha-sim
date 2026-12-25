import { describe, expect, it } from 'vitest';
import { PedSystem } from '../../../src/sim/peds';
import { pedsFromNetwork } from '../../../src/sim/data/peds';
import type { Walkers } from '../../../src/sim/peds/walkers';
import { CLOSE_PED, REASON } from '../../../src/sim/closures';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { grid } from './grid';

describe('closed walkways (M6 part 2)', () => {
  it.each([7, 8])(
    'nobody walks into a closed band, people on it turn back and leave it (seed %i)',
    (seed) => {
      const w = createWorld(seed, { vehicles: 0, peds: 400 }, {}, 1000);
      const sys = new PedSystem();
      void sys.init(w, 2);
      sys.setData(pedsFromNetwork(grid()), 400);
      w.window.set({
        poly: [400, 400, 800, 400, 800, 600, 400, 600],
        camX: 600,
        camZ: 500,
        camY: 300,
        draw: 600,
      });
      w.time = Date.UTC(2026, 6, 2, 11, 0);
      w.speed = 1;
      const P = (sys as unknown as { P: Walkers }).P;
      const step = () => {
        w.tick++;
        w.dt = 0.5;
        sys.tick(w, 0.5);
        w.agents.endTick(FLAG_SOURCE);
      };
      for (let t = 0; t < 600; t++) step();
      const id = w.closures.add(REASON.fire, CLOSE_PED, [520, 500, 730, 500], 12, 300);
      step();
      const st = sys.stats();
      expect(st.closedWalks).toBeGreaterThan(0);
      expect(st.turnedBack).toBeGreaterThan(0);
      const edge = new Int32Array(P.cap).fill(-1);
      for (let i = 0; i < P.n; i++) if (P.alive[i]) edge[i] = P.link[i]! >> 1;
      let entered = 0;
      let on = 0;
      for (let t = 0; t < 600; t++) {
        step();
        on = 0;
        for (let i = 0; i < P.n; i++) {
          if (!P.alive[i]) {
            edge[i] = -1;
            continue;
          }
          const e = P.link[i]! >> 1;
          if (sys.shut(e)) {
            on++;
            if (edge[i] !== e) entered++;
          }
          edge[i] = e;
        }
      }
      expect(entered).toBe(0);
      expect(on).toBe(0);
      w.closures.remove(id);
      step();
      expect(sys.stats().closedWalks).toBe(0);
    },
  );

  it('nobody walks through a new house; undone, the walkways open again (M8)', () => {
    const w = createWorld(3, { vehicles: 0, peds: 400 }, {}, 1000);
    const sys = new PedSystem();
    void sys.init(w, 2);
    sys.setData(pedsFromNetwork(grid()), 400);
    w.window.set({
      poly: [400, 400, 800, 400, 800, 600, 400, 600],
      camX: 600,
      camZ: 500,
      camY: 300,
      draw: 600,
    });
    w.time = Date.UTC(2026, 6, 2, 11, 0);
    w.speed = 1;
    const P = (sys as unknown as { P: Walkers }).P;
    const run = (n: number) => {
      for (let t = 0; t < n; t++) {
        w.tick++;
        w.dt = 0.5;
        sys.tick(w, 0.5);
        w.agents.endTick(FLAG_SOURCE);
      }
    };
    run(300);
    w.built.rings = [[530, 485, 720, 485, 720, 515, 530, 515]];
    w.built.rev++;
    run(500);
    expect(sys.stats().closedWalks).toBeGreaterThan(0);
    let on = 0;
    for (let i = 0; i < P.n; i++) if (P.alive[i] && sys.shut(P.link[i]! >> 1)) on++;
    expect(on).toBe(0);
    w.built.rings = [];
    w.built.rev++;
    run(1);
    expect(sys.stats().closedWalks).toBe(0);
  });
});
