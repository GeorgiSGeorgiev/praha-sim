// Waiting at the entries of roundabouts, for the long runs (tests/e2e/tools/longrun.ts): from the network and the
// vehicles alone, not from what the driving code knows about roundabouts.
import type { SimCore } from '../../src/sim/core';
import { ACC_ROUND } from '../../src/sim/data/network';

/* The tool reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */

/** A vehicle this near the ring (m) and slower than this (m/s) waits for it. */
const NEAR_M = 60;
const STANDS_V = 0.3;
/** The first one waits this near the ring (m). */
const LINE_M = 9;

interface Entry {
  n: number;
  secs: number;
  most: number;
  free: number;
  /** Seconds the first one at the line stood, by reason (WHY_*, traffic/vehicles.ts). */
  why: Record<number, number>;
}

export class RingWatch {
  private readonly at = new Map<number, Entry>();
  private readonly waiting = new Map<number, { l: number; secs: number; seen: number }>();
  private t = 0;
  /** Seconds vehicles stood in the ring, by link and reason. */
  readonly inside: Record<string, number> = {};
  constructor(
    private readonly core: SimCore,
    private readonly box: readonly [number, number, number, number],
  ) {}

  /** Once a tick (0.1 s); looks at every fifth. */
  tick(): void {
    if (this.t++ % 5) return;
    const tr = (this.core as any).systems.find((s: any) => s.name === 'traffic');
    const [V, L, net] = [tr.veh, tr.links, tr.net];
    const A = this.core.world!.agents;
    const round = (l: number): boolean =>
      l >= 0 && L.valid[l] === 1 && !L.valid[l ^ 1] && (net.access[l >> 1] & ACC_ROUND) !== 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      if (V.v[i] < STANDS_V && round(V.link[i])) {
        const k = `${V.link[i]}:${V.why[i]}`;
        this.inside[k] = (this.inside[k] ?? 0) + 0.5;
      }
      const id = A.id[V.slot[i]]!;
      const l = V.link[i];
      const w = this.waiting.get(id);
      const [x, z] = [net.nodeX[L.to[l]], net.nodeZ[L.to[l]]];
      const inside = x > this.box[0] && z > this.box[1] && x < this.box[2] && z < this.box[3];
      if (!round(l) && round(V.next[i]) && inside && L.length[l] - V.s[i] < NEAR_M) {
        if (!w || w.l !== l) this.waiting.set(id, { l, secs: 0, seen: this.t });
        else {
          w.seen = this.t;
          if (V.v[i] < STANDS_V) {
            w.secs += 0.5;
            const y = L.length[l] - V.s[i] < LINE_M ? V.why[i] : -1;
            if (y >= 0) this.entry(l).why[y] = (this.entry(l).why[y] ?? 0) + 0.5;
          }
        }
      } else if (w) {
        if (round(l)) this.done(w.l, w.secs, true);
        this.waiting.delete(id);
      }
    }
  }

  private entry(l: number): Entry {
    let e = this.at.get(l);
    if (!e) this.at.set(l, (e = { n: 0, secs: 0, most: 0, free: 0, why: {} }));
    return e;
  }

  private done(l: number, secs: number, came: boolean): void {
    const e = this.entry(l);
    if (came) {
      e.n++;
      e.secs += secs;
      if (secs === 0) e.free++;
    }
    e.most = Math.max(e.most, secs);
  }

  /** Per entry: vehicles that came in, how many without standing, seconds stood on average and at most. */
  report(): {
    link: number;
    n: number;
    free: number;
    mean: number;
    most: number;
    why: Record<number, number>;
  }[] {
    for (const w of this.waiting.values()) if (w.seen > this.t - 10) this.done(w.l, w.secs, false);
    return [...this.at].map(([link, e]) => ({
      link,
      n: e.n,
      free: e.free,
      mean: +(e.secs / Math.max(e.n, 1)).toFixed(1),
      most: e.most,
      why: e.why,
    }));
  }
}
