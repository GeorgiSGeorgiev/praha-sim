// Watches a running simulation from outside (M9 round 1): which drawn bodies reach into each other
// (overlaps.ts, independent of the driving code), who has not moved for how long, rings of vehicles and
// people that wait for each other, how long people stand at a green light, and what is taken away. Used by the
// long runs (tests/e2e/tools/longrun.ts) and by the scenes in tests/unit/sim.
import type { SimCore } from '../../src/sim/core';
import { LEVEL_UNDER } from '../../src/sim/agents';
import { FLAG_PARKED } from '../../src/sim/protocol';
import { isPedKind } from '../../src/sim/kinds';
import { isTransit } from '../../src/sim/obstacles';
import { inCarriageway } from '../../src/sim/traffic/carriageway';
import { halfLen, halfWid } from '../../src/sim/traffic/drive-plan';
import { WR } from '../../src/sim/waits';
import { OverlapCheck } from './overlaps';

/* The watcher reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */

/** Overlaps up to this deep are a graze nobody sees (m). */
export const GRAZE_M = 0.05;
/** A vehicle that has not come 2 m further has not moved. */
const MOVED_M = 2;
/** Rings that hold this long (s) are deadlocks. */
const RING_S = 6;
/** Standing this long (s) is told. */
const TOLD_S = 150;

export interface PairSeen {
  t: number;
  secs: number;
  deep: number;
  what: string;
  at: [number, number];
  kinds: [number, number];
  note: string;
}
export interface RingSeen {
  t: number;
  secs: number;
  n: number;
  open: boolean;
  /** Who: kind, place, why, whom it waits for. */
  who: string;
  at: [number, number];
}

export class CityWatch {
  readonly pairs = new Map<string, PairSeen>();
  readonly rings: RingSeen[] = [];
  readonly gone = new Map<string, number>();
  readonly goneAt: string[] = [];
  /** Vehicles that stood long: id → [seconds, note]. */
  readonly stood = new Map<number, [number, string]>();
  longest = 0;
  longestNote = '';
  greenWait = 0;
  greenNote = '';
  greenOver30 = 0;
  vehS = 0;
  seconds = 0;
  /** Vehicles standing with a wheel on the pavement: how long the longest (s), how many over 10 s, and who. */
  kerb = 0;
  kerbOver10 = 0;
  kerbNote = '';
  /** ... and of those, the ones beside their lane, so brought there by what they did (s, in all; the longest). */
  kerbAside = 0;
  kerbAsideMost = 0;
  kerbAsideNote = '';
  private readonly up = new Map<number, number>();
  private readonly check = new OverlapCheck();
  private readonly anchor = new Map<number, { x: number; z: number; t: number }>();
  private readonly ringT = new Map<string, { t0: number; last: number; row: RingSeen | null }>();
  private readonly green = new Map<number, number>();
  private t = 0;
  private n = 0;
  private readonly tr: any;
  private readonly tt: any;
  private readonly pd: any;

  constructor(
    private readonly core: SimCore,
    readonly box: readonly [number, number, number, number],
    private readonly checkEvery = 2,
  ) {
    const sys = (n: string) => (core as any).systems.find((s: any) => s.name === n);
    this.tr = sys('traffic');
    this.tt = sys('transit');
    this.pd = sys('peds');
    const drop = this.tr.remove.bind(this.tr);
    this.tr.remove = (w: any, i: number, fade: boolean) => {
      const V = this.tr.veh;
      const o = V.slot[i] * 4;
      const [x, z] = [w.agents.pos[o], w.agents.pos[o + 2]];
      if (this.in(x, z)) this.note(new Error().stack ?? '', i, x, z);
      drop(w, i, fade);
    };
  }

  private in(x: number, z: number): boolean {
    return x > this.box[0] && z > this.box[1] && x < this.box[2] && z < this.box[3];
  }

  private note(stack: string, i: number, x: number, z: number): void {
    const V = this.tr.veh;
    const by =
      [
        'leaderControl',
        'Patient',
        'thin',
        'relieve',
        'placeVehicles',
        'Scene',
        'scene',
        'parking',
        'advance',
      ].find((k) => stack.includes(k)) ?? 'other';
    // (at a dead end, at the edge of the map, or out of the window: it drives on out of the picture)
    const why =
      by === 'leaderControl' ? 'deadEnd' : by === 'placeVehicles' ? 'place' : by === 'advance' ? 'edge' : by;
    this.gone.set(why, (this.gone.get(why) ?? 0) + 1);
    if (why !== 'deadEnd' && why !== 'edge' && this.goneAt.length < 40)
      this.goneAt.push(
        `${why} t${this.t.toFixed(0)} ${x.toFixed(0)},${z.toFixed(0)} k${V.kind[i]} stood${V.stopT[i].toFixed(0)}`,
      );
  }

  /** What a body belongs to: a tram by its trip, a trailer by its tractor. */
  private readonly one = (slot: number): number => {
    const key = this.tt?.sectionKey?.(slot) ?? -1;
    if (key >= 0) return -2 - key;
    const p = this.pull.get(slot);
    return p ?? slot;
  };
  private readonly pull = new Map<number, number>();

  /** After every step of the simulation. */
  tick(): void {
    const w = this.core.world!;
    const A = w.agents;
    const dt = w.dt;
    this.t += dt;
    this.seconds += dt;
    this.n++;
    const V = this.tr.veh;
    this.pull.clear();
    const by = new Map<number, number>();
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      by.set(V.slot[i], i);
      const t = A.tow[V.slot[i]]!;
      if (t >= 0) this.pull.set(t, V.slot[i]);
    }
    if (this.n % this.checkEvery === 0) this.overlaps(dt * this.checkEvery, by);
    if (this.n % 10 === 0) this.waiting(dt * 10, by);
  }

  private name(slot: number, by: Map<number, number>): string {
    const A = this.core.world!.agents;
    const i = by.get(slot);
    const o = slot * 4;
    const v = i === undefined ? A.vel[slot]! : this.tr.veh.v[i];
    const P = this.pd?.P;
    const q = isPedKind(A.kind[slot]!) && P ? P.slot.indexOf(slot) : -1;
    const more =
      i === undefined
        ? q < 0
          ? ''
          : ` arch${P.arch[q]} pose${P.pose[q]} stay${P.timer[q].toFixed(0)} wait${P.waitT[q].toFixed(0)} still${P.still[q]} e${P.link[q] >> 1}/${this.pd.data.net.edgeCls[P.link[q] >> 1]} next${P.next[q] >> 1} s${P.s[q].toFixed(1)}/${this.pd.links.length[P.link[q]].toFixed(1)} lag${P.lag[q].toFixed(1)} block${P.blockT[q].toFixed(0)} room${P.room[q]}`
        : ` l${this.tr.veh.link[i]} s${this.tr.veh.s[i].toFixed(0)} why${this.tr.veh.why[i]} m${this.tr.veh.man[i]}`;
    return `k${A.kind[slot]}#${A.id[slot]}(${A.pos[o]!.toFixed(1)},${A.pos[o + 2]!.toFixed(1)},${(A.pos[o + 3]! * 57.3).toFixed(0)}°) v${v.toFixed(1)}${more}`;
  }

  private overlaps(dt: number, by: Map<number, number>): void {
    const w = this.core.world!;
    const A = w.agents;
    const V = this.tr.veh;
    const f = this.check.find(A, this.box, this.one, GRAZE_M);
    const add = (what: string, a: number, b: number, d: number) => {
      const [ia, ib] = [A.id[a]!, A.id[b]!];
      const key = `${what}${Math.min(ia, ib)}-${Math.max(ia, ib)}`;
      const p = this.pairs.get(key);
      if (p) {
        p.secs += dt;
        p.deep = Math.max(p.deep, d);
        return;
      }
      this.pairs.set(key, {
        t: this.t,
        secs: dt,
        deep: d,
        what,
        at: [Math.round(A.pos[a * 4]!), Math.round(A.pos[a * 4 + 2]!)],
        kinds: [A.kind[a]!, A.kind[b]!],
        note: `${this.name(a, by)} × ${this.name(b, by)}`,
      });
    };
    for (const { a, b, depth } of f.vehicles) {
      const [i, j] = [by.get(a), by.get(b)];
      // (a crash is one: impact.ts puts them into each other a little)
      const crash = (i !== undefined && V.crash[i]) || (j !== undefined && V.crash[j]);
      const n = Number(isTransit(A.kind[a]!)) + Number(isTransit(A.kind[b]!));
      const parked = (A.flags[a]! | A.flags[b]!) & FLAG_PARKED;
      const bikes = isPedKind(A.kind[a]!) || isPedKind(A.kind[b]!);
      // (trains and the metro run on the timetable alone, on tracks of their own)
      const what = crash
        ? 'crash'
        : A.level[a]
          ? A.level[a] === LEVEL_UNDER
            ? 'under'
            : 'rail'
          : (bikes ? 'bike' : parked ? 'parked' : '') + ['cars', 'carTransit', 'transit'][n]!;
      add(what, a, b, depth);
    }
    for (const { a, b, depth } of f.people) {
      const i = by.get(b);
      const v = i !== undefined ? V.v[i] : A.vel[b]!;
      if (v > 0.3 ? depth > 0.05 : depth > 0.15)
        add(v > 0.3 ? 'personMoving' : 'personStanding', a, b, depth);
    }
  }

  private waiting(dt: number, by: Map<number, number>): void {
    const w = this.core.world!;
    const A = w.agents;
    const V = this.tr.veh;
    const rows: number[][] = [];
    this.tr.waits?.(w, rows);
    this.tt?.waits?.(w, rows);
    this.pd?.waits?.(w, rows);
    const of = new Map<number, number[]>();
    const head = (s: number): number => {
      const key = this.tt?.sectionKey?.(s) ?? -1;
      return key >= 0 ? this.tt.slots[key * 5] : (this.pull.get(s) ?? s);
    };
    for (const r of rows) of.set(r[WR.slot]!, r);
    // --- standing
    const seen = new Set<number>();
    const stand = (slot: number, skip: boolean) => {
      const id = A.id[slot]!;
      const [x, z] = [A.pos[slot * 4]!, A.pos[slot * 4 + 2]!];
      if (!this.in(x, z)) return;
      seen.add(id);
      this.vehS += dt;
      const a = this.anchor.get(id);
      if (!a || skip || Math.hypot(x - a.x, z - a.z) > MOVED_M) {
        this.anchor.set(id, { x, z, t: this.t });
        return;
      }
      const s = this.t - a.t;
      if (s > this.longest) {
        this.longest = s;
        this.longestNote = this.chain(slot, of, head, by);
      }
      if (s > TOLD_S) this.stood.set(id, [Math.round(s), this.chain(slot, of, head, by)]);
    };
    for (const [slot, i] of by) this.pavement(slot, i, dt, of, head, by);
    for (const [slot, i] of by) stand(slot, V.hold[i] !== Infinity || V.park[i] >= 0 || V.crash[i] > 0);
    for (let k = 0; k < (this.tt?.activeN ?? 0); k++) {
      const s = this.tt.slots[this.tt.active[k] * 5];
      if (s >= 0 && !A.level[s]) stand(s, !of.has(s));
    }
    for (const id of this.anchor.keys()) if (!seen.has(id)) this.anchor.delete(id);
    // --- rings
    const done = new Set<number>();
    for (const r of rows) {
      const path: number[] = [];
      let s = r[WR.slot]!;
      while (s >= 0 && of.has(s) && !path.includes(s) && !done.has(s)) {
        path.push(s);
        const b = of.get(s)![WR.by]!;
        s = b < 0 ? -1 : head(b);
      }
      const k = path.indexOf(s);
      for (const q of path) done.add(q);
      if (k < 0) continue;
      const ring = path.slice(k);
      const [x, z] = [A.pos[s * 4]!, A.pos[s * 4 + 2]!];
      if (!this.in(x, z)) continue;
      const key = ring
        .map((q) => A.id[q]!)
        .sort((a, b) => a - b)
        .join();
      const g = this.ringT.get(key) ?? { t0: this.t, last: this.t, row: null };
      this.ringT.set(key, g);
      g.last = this.t;
      if (this.t - g.t0 < RING_S) continue;
      if (!g.row) {
        g.row = {
          t: g.t0,
          secs: 0,
          n: ring.length,
          open: true,
          who: ring
            .map((q) => `${this.name(q, by)} w${of.get(q)![WR.why]} ${of.get(q)![WR.secs]}s`)
            .join(' → '),
          at: [Math.round(x), Math.round(z)],
        };
        this.rings.push(g.row);
      }
      g.row.secs = this.t - g.t0;
    }
    for (const [key, g] of this.ringT)
      if (this.t - g.last > 3) {
        if (g.row) g.row.open = false;
        this.ringT.delete(key);
      }
    // --- people at a green light
    const P = this.pd?.P;
    const X = this.pd?.xsig;
    if (!P || !X) return;
    for (let i = 0; i < P.n; i++) {
      const slot = P.slot[i];
      if (!P.alive[i] || P.far[i] || P.waitT[i] <= 0 || P.next[i] < 0 || P.timer[i] > 0) {
        if (slot >= 0) this.green.delete(A.id[slot]!);
        continue;
      }
      const e = P.next[i] >> 1;
      if (X.ctrl[e] < 0 || !X.walk(e) || !this.in(A.pos[slot * 4]!, A.pos[slot * 4 + 2]!)) continue;
      const id = A.id[slot]!;
      const g = (this.green.get(id) ?? 0) + dt;
      this.green.set(id, g);
      if (Math.abs(g - 30) < dt / 2) this.greenOver30++;
      if (g > this.greenWait) {
        this.greenWait = g;
        this.greenNote = `${this.name(slot, by)} edge${e} t${this.t.toFixed(0)} w${of.get(slot)?.[WR.why]}`;
      }
    }
  }

  /** Vehicle i stands, a front or rear wheel more than half a metre off every carriageway. */
  private pavement(
    slot: number,
    i: number,
    dt: number,
    of: Map<number, number[]>,
    head: (s: number) => number,
    by: Map<number, number>,
  ): void {
    const A = this.core.world!.agents;
    const V = this.tr.veh;
    const id = A.id[slot]!;
    const [x, z, h] = [A.pos[slot * 4]!, A.pos[slot * 4 + 2]!, A.pos[slot * 4 + 3]!];
    if (
      !this.in(x, z) ||
      V.v[i] > 0.2 ||
      V.park[i] >= 0 ||
      V.crash[i] ||
      V.far[i] ||
      isPedKind(A.kind[slot]!)
    ) {
      this.up.delete(id);
      return;
    }
    const [c, n] = [Math.cos(h), Math.sin(h)];
    const [a, b] = [halfLen(V, i) * 0.65, halfWid(V, i)];
    let off = false;
    for (let k = 0; k < 4 && !off; k++) {
      const [u, v] = [k & 1 ? a : -a, k & 2 ? b : -b];
      off = !inCarriageway(this.tr.net, this.tr.links, x + u * c - v * n, z + u * n + v * c, 0.5);
    }
    if (!off) {
      this.up.delete(id);
      return;
    }
    const s = (this.up.get(id) ?? 0) + dt;
    this.up.set(id, s);
    if (Math.abs(s - 10) < dt / 2) this.kerbOver10++;
    const lane = this.tr.path.laneLat(V.link[i], V.lane[i], V.s[i]);
    if (V.prev[i] < 0 && Math.abs(V.lat[i] - lane) > 0.3) {
      this.kerbAside += dt;
      if (s > this.kerbAsideMost) {
        this.kerbAsideMost = s;
        this.kerbAsideNote = `t${this.t.toFixed(0)} off${(V.lat[i] - lane).toFixed(1)} man${V.man[i]} ${this.chain(slot, of, head, by)}`;
      }
    }
    if (s > this.kerb) {
      this.kerb = s;
      this.kerbNote = `t${this.t.toFixed(0)} lat${V.lat[i].toFixed(1)} ${this.chain(slot, of, head, by)}`;
    }
  }

  private chain(
    slot: number,
    of: Map<number, number[]>,
    head: (s: number) => number,
    by: Map<number, number>,
  ): string {
    const out: string[] = [];
    const seen = new Set<number>();
    let s = slot;
    while (s >= 0 && !seen.has(s) && out.length < 30) {
      seen.add(s);
      const r = of.get(s);
      out.push(`${this.name(s, by)} w${r ? r[WR.why] : '-'}`);
      const b = r ? r[WR.by]! : -1;
      s = b < 0 ? -1 : head(b);
      if (s >= 0 && isPedKind(this.core.world!.agents.kind[s]!) && !of.has(s)) out.push(this.name(s, by));
    }
    const ring = s >= 0 && seen.has(s) ? 'RING' : 'end';
    return out.length > 4
      ? `${out[0]} →…${out.length - 3}…→ ${out.slice(-2).join(' → ')} ${ring}`
      : `${out.join(' → ')} ${ring}`;
  }

  /** Totals per kind of overlap: pairs, seconds, deepest (m). */
  touches(): Record<string, [number, number, number]> {
    const o: Record<string, [number, number, number]> = {};
    for (const p of this.pairs.values()) {
      const r = (o[p.what] ??= [0, 0, 0]);
      r[0]++;
      r[1] = +(r[1] + p.secs).toFixed(1);
      r[2] = +Math.max(r[2], p.deep).toFixed(2);
    }
    return o;
  }

  report(rows = 6): Record<string, unknown> {
    const top = <T>(a: T[], by: (v: T) => number) => a.sort((p, q) => by(q) - by(p)).slice(0, rows);
    const told = this.rings.filter((r) => r.secs > 0);
    const ps = [...this.pairs.values()].filter((p) => p.what !== 'crash');
    return {
      simS: Math.round(this.seconds),
      vehH: +(this.vehS / 3600).toFixed(1),
      rings: told.length,
      ringsOpen: told.filter((r) => r.open).length,
      ringMax: Math.round(Math.max(0, ...told.map((r) => r.secs))),
      longest: Math.round(this.longest),
      longestNote: this.longestNote,
      greenWait: Math.round(this.greenWait),
      greenOver30: this.greenOver30,
      greenNote: this.greenNote,
      kerb: Math.round(this.kerb),
      kerbOver10: this.kerbOver10,
      kerbNote: this.kerbNote,
      kerbAside: [Math.round(this.kerbAside), Math.round(this.kerbAsideMost), this.kerbAsideNote],
      touches: this.touches(),
      gone: Object.fromEntries(this.gone),
      goneAt: this.goneAt.slice(0, rows),
      stuck: top([...this.stood.values()], (r) => r[0]),
      ringRows: top([...told], (r) => r.secs),
      pairs: top(ps, (p) => p.deep * Math.min(p.secs, 20)),
    };
  }
}
