// Two tram tracks straight through the roundabout of ring-town.ts, trams from both sides on them: a simple driver that
// speeds up, brakes for whatever is ahead and never backs up. For roundabouts.test.ts.
import type { TransitData } from '../../../src/sim/data/transit';
import { MODE } from '../../../src/sim/data/transit';
import { KIND } from '../../../src/sim/kinds';
import type { SimWorld } from '../../../src/sim/world';
import { StreetTransit } from '../../../src/sim/transit/street';

const HALF_M = 220;
const SIDE_M = 1.7;
const SECTIONS = 3;
const SECTION_M = 10.3;
const LEN_M = SECTIONS * SECTION_M;
const TOP_V = 9;
const OWNER = 5;

interface Tram {
  dir: number;
  s: number;
  v: number;
  slots: number[];
  stood: number;
}

/** The tracks run at 45°, between the arms: over two opposite quarters of the ring. */
export class RingTrams {
  readonly data: TransitData;
  readonly trams: Tram[] = [];
  private next = [4, 9];
  /** The longest one stood in one go (s), and how many came through. */
  stood = 0;
  through = 0;

  constructor(
    private readonly w: SimWorld,
    private readonly mid: number,
    private readonly every: number,
  ) {
    const [sx, sz, sd]: [number[], number[], number[]] = [[], [], []];
    for (const dir of [0, 1])
      for (let s = 0; s <= 2 * HALF_M; s += 10) {
        const [x, z] = this.at(dir, s);
        sx.push(x);
        sz.push(z);
        sd.push(s);
      }
    const n = sx.length / 2;
    this.data = {
      routeMode: [MODE.tram],
      tripRoute: [0, 0],
      tripProfile: [0, 1],
      profPattern: [0, 1],
      patShape: [0, 1],
      shapeStart: [0, n, 2 * n],
      sx,
      sz,
      sd,
      sy: sx.map(() => NaN),
      svf: sx.map(() => 0),
    } as unknown as TransitData;
    w.streetTransit = new StreetTransit();
    w.trackAhead = (slot, m, out) => {
      const t = this.trams.find((q) => q.slots.includes(slot));
      if (!t || t.s + m > 2 * HALF_M) return false;
      [out[0], out[2]] = this.at(t.dir, t.s + m);
      out[3] = this.heading(t.dir);
      return true;
    };
  }

  private heading(dir: number): number {
    return Math.PI / 4 + (dir ? Math.PI : 0);
  }

  private at(dir: number, s: number): [number, number] {
    const h = this.heading(dir);
    const a = s - HALF_M;
    return [
      this.mid + Math.cos(h) * a - Math.sin(h) * SIDE_M,
      this.mid + Math.sin(h) * a + Math.cos(h) * SIDE_M,
    ];
  }

  step(now: number): void {
    const { w } = this;
    const A = w.agents;
    for (const dir of [0, 1])
      if (now >= this.next[dir]!) {
        this.next[dir]! += this.every;
        if (this.trams.some((t) => t.dir === dir && t.s < 2 * LEN_M)) continue;
        const slots = Array.from({ length: SECTIONS }, () => A.spawn(OWNER, KIND.tram));
        this.trams.push({ dir, s: LEN_M, v: TOP_V, slots, stood: 0 });
      }
    const T = w.streetTransit!;
    T.n = 0;
    for (const t of [...this.trams]) {
      const h = this.heading(t.dir);
      const [fx, fz] = this.at(t.dir, t.s);
      const gap = w.obstacles.ahead(fx, fz, h, 45, 1.25, 7, -0.8, t.slots[0]!, t.slots[1]!, t.slots[2]!, 0);
      const by = gap < 45 ? w.obstacles.found : -1;
      const room = Math.max(gap - 2, 0);
      t.v = Math.min(t.v + 0.09, TOP_V, Math.max(Math.sqrt(2 * 1.3 * room), t.v - 0.3));
      if (gap < 0.4) t.v = 0;
      t.s += t.v * 0.1;
      t.stood = t.v < 0.1 ? t.stood + 0.1 : 0;
      this.stood = Math.max(this.stood, t.stood);
      if (t.s > 2 * HALF_M) {
        for (const s of t.slots) A.despawn(s, false);
        this.trams.splice(this.trams.indexOf(t), 1);
        this.through++;
        continue;
      }
      t.slots.forEach((slot, k) => {
        const [x, z] = this.at(t.dir, t.s - SECTION_M * (k + 0.5));
        A.pos.set([x, 0, z, h], slot * 4);
        A.vel[slot] = t.v;
        A.waitFor[slot] = t.v < 0.1 ? by : -1;
      });
      if (by >= 0 && t.v < 0.5) {
        A.nudge[by] = w.tick;
        A.nudgeBy[by] = t.slots[0]!;
      }
      T.add(t.slots[0]!, LEN_M, true, t.v < 0.1 ? by : -1, NaN, 0);
    }
  }

  /** How far (x, z) lies from the nearer track's middle (m). */
  off(x: number, z: number): number {
    const h = this.heading(0);
    const a = Math.abs((z - this.mid) * Math.cos(h) - (x - this.mid) * Math.sin(h));
    return Math.abs(a - SIDE_M);
  }
}
