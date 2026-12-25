// A few people on a small network of walkways, watched tick by tick (ped-walk.test.ts): how often they turn to one
// side and back again, how fast they turn, how near they come to each other, how they pace.
import { pedsFromNetwork, WALK, type PedData } from '../../../src/sim/data/peds';
import { ARCH, POSE } from '../../../src/sim/peds/archetypes';
import { PedSystem } from '../../../src/sim/peds';
import { createWorld, type SimWorld } from '../../../src/sim/world';
import { grid } from './grid';

export interface Seen {
  /** Turns of 10 degrees or more to one side and back to the other within 1.5 s, all together. */
  zigzags: number;
  /** The quickest turn (degrees in one tick) and the biggest change of speed (m/s in one tick). */
  turn: number;
  jerk: number;
  /** The nearest two of them came to each other (m), at least one walking. */
  near: number;
  /** Per person: metres walked in all, and from where they started to where they are. */
  walked: number[];
  gone: number[];
}

const DT = 0.1;
const DEG = 180 / Math.PI;

export class PedScene {
  readonly w: SimWorld;
  readonly sys = new PedSystem();
  readonly d: PedData;
  readonly who: number[] = [];

  constructor(crossing = -1) {
    this.w = createWorld(3, { vehicles: 4, peds: 60 }, {}, 200);
    this.d = pedsFromNetwork(grid(4, 60));
    if (crossing >= 0) this.d.net.edgeCls[crossing] = WALK.crossing;
    void this.sys.init(this.w, 2);
    this.sys.setData(this.d, 60);
    this.w.weather.peds = 0; // (nobody but those of the scene)
    this.w.window.set({ poly: [-50, -50, 300, -50, 300, 300, -50, 300], camX: 120, camZ: 120, camY: 200, draw: 600 }); // prettier-ignore
    this.w.time = Date.UTC(2026, 6, 2, 11, 0);
    this.w.speed = 1;
  }

  /** Somebody on directed link l at s metres, on its right (1) or left side, `off` (-0.5…0.5) across, at v m/s. */
  add(l: number, s: number, side: number, off: number, v: number, stands = false): number {
    const i = this.sys.spawnAt(this.w, l, s, side, off, 0, ARCH.shopper);
    const P = this.sys.P!;
    P.v[i] = v;
    P.goals[i] = 9;
    if (stands) {
      P.pose[i] = POSE.stand;
      P.timer[i] = 1e6;
    }
    this.who.push(i);
    return i;
  }

  run(secs: number): Seen {
    const { w, sys, who } = this;
    const P = sys.P!;
    const out: Seen = { zigzags: 0, turn: 0, jerk: 0, near: 99, walked: who.map(() => 0), gone: [] };
    const at = (i: number, k: number): number => w.agents.pos[P.slot[i]! * 4 + k]!;
    const was = who.map(() => ({ x: 0, z: 0, h: 0, v: 0, x0: 0, z0: 0, dir: 0, sum: 0, side: 0, when: -99 }));
    for (let t = 0; t < secs / DT; t++) {
      w.tick++;
      w.dt = DT;
      w.obstacles.rebuild();
      sys.tick(w, DT);
      who.forEach((i, k) => {
        if (!P.alive[i]) return;
        const a = was[k]!;
        const [x, z, h] = [at(i, 0), at(i, 2), at(i, 3)];
        if (t === 0) Object.assign(a, { x0: x, z0: z });
        // (two ticks to get going)
        if (t > 2 && P.timer[i]! <= 0) {
          const dh = (h - a.h - 2 * Math.PI * Math.round((h - a.h) / (2 * Math.PI))) * DEG;
          const v = Math.hypot(x - a.x, z - a.z) / DT;
          out.walked[k]! += v * DT;
          if (v > 0.15) out.turn = Math.max(out.turn, Math.abs(dh));
          if (t > 4) out.jerk = Math.max(out.jerk, Math.abs(v - a.v));
          a.v = v;
          const dir = Math.sign(dh);
          if (Math.abs(dh) > 0.3) {
            a.sum = dir === a.dir ? a.sum + Math.abs(dh) : Math.abs(dh);
            a.dir = dir;
            if (a.sum >= 10) {
              if (a.side && a.side !== dir && t - a.when <= 15) out.zigzags++;
              a.side = dir;
              a.when = t;
            }
          }
        }
        for (let m = 0; m < k; m++) {
          const j = who[m]!;
          if (!P.alive[j] || (P.timer[i]! > 0 && P.timer[j]! > 0)) continue;
          out.near = Math.min(out.near, Math.hypot(x - at(j, 0), z - at(j, 2)));
        }
        Object.assign(a, { x, z, h });
      });
      w.agents.endTick(0);
    }
    out.gone = who.map((i, k) =>
      P.alive[i] ? Math.hypot(at(i, 0) - was[k]!.x0, at(i, 2) - was[k]!.z0) : -1,
    );
    return out;
  }
}
