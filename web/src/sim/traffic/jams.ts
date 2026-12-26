// Vehicles that stand in each other's way get out of it by themselves (user 2026-12-25, bug 3; before that a car
// of every ring was taken away). Rings of vehicles that wait for each other are found (rings.ts), the cheapest
// way out is worked out (jam-plan.ts), and one vehicle takes it: it goes past, pulls aside, turns off, or backs
// up with those behind it (acts.ts drives them). Who gives way is settled once, and stays so until the other is
// past; meanwhile nobody new drives into the junction. A way that turns out to be blocked is given up, and
// another tried. Trams and buses keep to their line: whoever stands on it makes way.
import { isUnitKind } from '../kinds';
import { isTransit } from '../obstacles';
import type { SimWorld } from '../world';
import { Acts } from './acts';
import type { EntryState } from './advance';
import { Bodies } from './bodies';
import { halfLen, halfWid, Plan, rollout } from './drive-plan';
import { BACK, GO, JamPlanner, OTHER, Way, type JamCtx } from './jam-plan';
import { CLEAR_M, CREW, inWay } from './retreat';
import type { Hitches } from './hitch';
import { Rings } from './rings';
import { TurnAnew } from './turn-anew';
import { Untangle } from './untangle';
import type { StepCtx } from './stepper';
import type { Trail } from './trail';
import type { TurnPath } from './path';

/** Rings are looked for every so many ticks, and one without a way out is looked at again after (s). */
const EVERY = 5;
const AGAIN_S = 4;
/** Held up this long on its plan (s) a vehicle gives it up. */
const BLOCKED_S = 9;
/** The one let past has this long (s); a tram, which may be held by its light, longer. */
const PASS_S = 25;
const PASS_TRAM_S = 40;
/** Past it when it has come this far (m). */
const PASSED_M = 14;
/** So many of a queue are let past at most, while the next stands within this of the street's end (m). */
const QUEUE_MOST = 8;
const QUEUE_NEAR_M = 25;
/**
 * What was given up lately costs this much more each time (m), for this long after the last (s), so that the next try
 * is another one; the one that gave way does so again.
 */
const FAILED_COST = 14;
const MEMORY_S = 45;
const FAILED_S = 120;
const OFTEN = 1;
/** The one let past has not used the room if it has come less far than this (m). */
const USED_M = 2;
/** ... and it does not wait for one that has not set off after this long (s). */
const SET_OFF_S = 8;
const SET_OFF_M = 0.4;
/** A junction further off than this (m) stays open while a jam in the street is cleared. */
const SHUT_M = 25;
/** Kinds of ways out, counted from 1 (jam-plan.ts). */
const HOWS = 5;
const AGAIN_COST = 6;

interface Jam {
  how: number;
  /** The one that moves, its agent id, and those that back up with it. */
  y: number;
  crew: Int32Array;
  ids: Uint32Array;
  n: number;
  /** The one let past: agent slot (-1 none), its id, its vehicle index (-1 a tram), where it stood. */
  slot: number;
  id: number;
  x: number;
  ax: number;
  az: number;
  passing: boolean;
  /** Its way leads over the edge of the pavement. */
  kerb: boolean;
  /** The street the one let past came along, and how many have been let past. */
  lx: number;
  count: number;
  t: number;
  node0: number;
  node1: number;
}

export class Jams {
  readonly rings = new Rings();
  readonly acts: Acts;
  /** Rings no single move opens. */
  readonly untangle: Untangle;
  private readonly planner: JamPlanner;
  private readonly jams: Jam[] = [];
  private readonly found = new Way();
  private readonly turns: TurnAnew;
  private readonly p = new Plan();
  private readonly way = new Plan();
  /** Per node: the tick a jam at it was last being cleared. */
  private readonly shutT: Int32Array;
  /** Per vehicle: when it may be looked at again; what it did last, and when; what it tried in vain, how often. */
  private readonly again: Float32Array;
  private readonly did: Uint8Array;
  private readonly fails: Uint8Array;
  private readonly failT: Float32Array;
  private readonly didT: Float32Array;
  private t = 0;
  /** Vehicles being moved, for `able`. */
  private readonly ctx: JamCtx;
  /** Counters (stats): rings, and how they were opened; given up; no way out found. */
  readonly n = {
    rings: 0,
    past: 0,
    aside: 0,
    other: 0,
    anew: 0,
    back: 0,
    crew: 0,
    kerb: 0,
    vain: 0,
    noWay: 0,
  };
  /** ms of the last plan (stats). */
  msPlan = 0;

  constructor(
    private readonly c: StepCtx,
    path: TurnPath,
    trail: Trail,
    world: () => SimWorld,
    other: (i: number, take: boolean) => boolean,
    solid: JamCtx['solid'],
    track: JamCtx['track'],
  ) {
    const V = c.V;
    this.acts = new Acts(V.cap, trail);
    this.shutT = new Int32Array(c.net.nodeX.length).fill(-1000);
    this.again = new Float32Array(V.cap);
    this.did = new Uint8Array(V.cap);
    this.fails = new Uint8Array(V.cap * HOWS);
    this.failT = new Float32Array(V.cap).fill(-Infinity);
    this.didT = new Float32Array(V.cap).fill(-Infinity);
    this.turnOff = other;
    const rings = this.rings;
    this.turns = new TurnAnew(c, path);
    this.ctx = {
      get w() {
        return world();
      },
      net: c.net,
      V,
      L: c.L,
      path,
      trail,
      get bySlot() {
        return rings.bySlot;
      },
      able: (i) => this.able(i),
      other: (i) => other(i, false),
      solid,
      track,
      extra: (i, how) => this.extra(i, how),
      anew: (i, slot, cost, out) => this.turns.find(this.planner, i, slot, GO, cost, out),
      B: new Bodies(),
    };
    this.planner = new JamPlanner(this.ctx);
    this.untangle = new Untangle(V, this.ctx, this.planner, this.acts, (i) => this.nodeOf(i));
  }

  private readonly turnOff: (i: number, take: boolean) => boolean;

  /** Vehicle i is an ordinary one, free to be moved by a plan. */
  private able(i: number): boolean {
    const V = this.c.V;
    return (
      V.alive[i] === 1 &&
      !V.man[i] &&
      !V.crash[i] &&
      !V.blue[i] &&
      !V.over[i] &&
      !V.esc[i] &&
      !V.keep[i] &&
      V.hold[i] === Infinity &&
      Number.isNaN(V.standLat[i]!) &&
      !isUnitKind(V.kind[i]!) &&
      this.c.closed.turnT[i]! < 0
    );
  }

  private byTurns = false;
  /** How often vehicle i has tried this in vain lately. */
  private failed(i: number, how: number): number {
    return this.t - this.failT[i]! < FAILED_S ? this.fails[i * HOWS + how]! : 0;
  }

  private extra(i: number, how: number): number {
    const f = this.failed(i, how);
    if (f) return FAILED_COST * f;
    return this.did[i] === how && this.t - this.didT[i]! < MEMORY_S ? -AGAIN_COST : 0;
  }

  /** A jam at node `node` is being cleared: nobody else drives in (vehicle i, unless it is let past). */
  shut(node: number, i: number, tick: number): boolean {
    if (tick - this.shutT[node]! > 1) return false;
    for (const j of this.jams) if (j.x === i) return false;
    return !this.untangle.has(i);
  }

  /** What vehicle i is doing on its plan (GO, ASIDE, BACK), 0 none. */
  how(i: number): number {
    if (this.untangle.has(i)) return BACK;
    for (const j of this.jams) {
      if (j.x === i) return GO;
      for (let q = 0; q < j.n; q++) if (j.crew[q] === i) return j.how;
    }
    return 0;
  }

  forget(i: number): void {
    this.acts.forget(i);
    this.untangle.forget(i);
    this.did[i] = 0;
    this.failT[i] = -Infinity;
    this.again[i] = 0;
  }

  /** Before the vehicles move: jams being cleared go on, and new ones are looked for. */
  tick(w: SimWorld, dt: number, t: number): void {
    this.t = t;
    for (let k = this.jams.length - 1; k >= 0; k--) {
      const j = this.jams[k]!;
      j.t += dt;
      if (j.node0 >= 0) this.shutT[j.node0] = w.tick;
      if (j.node1 >= 0) this.shutT[j.node1] = w.tick;
      if (this.step(w, j)) this.jams.splice(k, 1);
    }
    this.untangle.tick(w, dt, t, (n) => {
      this.shutT[n] = w.tick;
    });
    if (w.tick % EVERY !== 0) return;
    const V = this.c.V;
    const R = this.rings;
    R.index(w, V);
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || V.man[i] || V.stopT[i]! < 4 || V.whySlot[i]! < 0 || this.again[i]! > t) continue;
      if (!R.find(w, V, i)) continue;
      this.n.rings++;
      const t0 = performance.now();
      const f = this.found;
      let ok = this.planner.solve(R.ring, R.n, f);
      // (tried again and again for nothing: every other time several of them move)
      if (ok && this.failed(f.y, f.how) >= OFTEN && (this.byTurns = !this.byTurns)) ok = false;
      ok = ok && this.begin(w, f);
      this.msPlan = performance.now() - t0;
      if (!ok) {
        this.n.noWay++;
        this.again[i] = t + AGAIN_S;
        this.untangle.begin(w, R.ring, R.n, R.bySlot);
      }
      return; // (one a tick)
    }
  }

  private begin(w: SimWorld, f: Way): boolean {
    const V = this.c.V;
    const y = f.y;
    if (f.how === OTHER) {
      this.note(y, OTHER, false);
      this.n.other++;
      return this.turnOff(y, true);
    }
    const back = f.how === BACK;
    const n = back ? f.crew.n : 1;
    const crew = new Int32Array(CREW);
    const ids = new Uint32Array(CREW);
    for (let q = 0; q < n; q++) {
      crew[q] = back ? f.crew.i[q]! : y;
      ids[q] = w.agents.id[V.slot[crew[q]!]!]!;
      if (!this.acts.start(V, crew[q]!, back ? f.crew.plan[q]! : f.plan)) {
        for (let r = 0; r < q; r++) this.acts.end(V, crew[r]!);
        return false;
      }
    }
    if (f.anew >= 0) {
      this.turns.take(y, f.anew, f.next, this.t);
      this.n.anew++;
    }
    if (back) {
      this.n.back++;
      this.n.crew += n - 1;
    } else if (f.how === GO) this.n.past++;
    else this.n.aside++;
    if (f.kerb) this.n.kerb++;
    const slot = f.how === GO ? -1 : f.slot;
    const L = this.c.L;
    const l = V.link[y]!;
    const s = Math.max(slot, 0) * 4;
    const node = this.nodeOf(y);
    const x = slot >= 0 ? this.rings.bySlot[slot]! : -1;
    const lx = x >= 0 ? V.link[x]! : l;
    this.jams.push({
      how: f.how,
      y,
      crew,
      ids,
      n,
      slot,
      id: slot >= 0 ? w.agents.id[slot]! : 0,
      x,
      ax: w.agents.pos[s]!,
      az: w.agents.pos[s + 2]!,
      passing: false,
      kerb: f.kerb,
      lx,
      count: 1,
      t: 0,
      node0: node,
      node1: x >= 0 && L.length[lx]! - V.s[x]! < SHUT_M ? L.to[lx]! : node,
    });
    return true;
  }

  /** The junction vehicle y stands in or before (-1: out in the street, no junction is concerned). */
  private nodeOf(y: number): number {
    const { V, L } = this.c;
    const l = V.link[y]!;
    const rear = V.s[y]! - V.len[y]!;
    const on = L.length[l]! - V.s[y]!;
    return Math.min(rear, on) > SHUT_M ? -1 : rear < on && V.prev[y]! >= 0 ? L.from[l]! : L.to[l]!;
  }

  private note(i: number, how: number, vain: boolean): void {
    if (vain) {
      if (this.t - this.failT[i]! > FAILED_S) this.fails.fill(0, i * HOWS, (i + 1) * HOWS);
      this.fails[i * HOWS + how] = Math.min(20, this.fails[i * HOWS + how]! + 1);
      this.failT[i] = this.t;
      this.did[i] = 0;
      this.n.vain++;
      return;
    }
    this.did[i] = how;
    this.didT[i] = this.t;
  }

  private there(w: SimWorld, i: number, id: number): boolean {
    const V = this.c.V;
    return i >= 0 && V.alive[i] === 1 && w.agents.id[V.slot[i]!] === id;
  }

  /** Jam j goes on; true when it is over. */
  private step(w: SimWorld, j: Jam): boolean {
    const V = this.c.V;
    const A = this.acts;
    if (!this.there(w, j.y, j.ids[0]!)) return this.end(w, j);
    if (!j.passing) {
      let done = true;
      for (let q = 0; q < j.n; q++) {
        const i = j.crew[q]!;
        if (!this.there(w, i, j.ids[q]!) || A.done(i)) continue;
        done = false;
        // (those before it in the line wait for it to go first)
        // (one with a wheel on the pavement goes on trying to get back to the street)
        if (A.stood(i) > BLOCKED_S * (j.n - q) * (j.kerb ? 3 : 1)) {
          this.note(j.y, j.how, true);
          return this.end(w, j);
        }
      }
      if (!done) return false;
      this.note(j.y, j.how, false);
      if (j.slot < 0 || w.agents.id[j.slot] !== j.id) return this.end(w, j);
      j.passing = true;
      j.t = 0;
      V.man[j.y] = 2;
      this.letPast(w, j);
      return false;
    }
    if (w.agents.id[j.slot] !== j.id) return this.end(w, j);
    const P = w.agents.pos;
    const moved = Math.hypot(P[j.slot * 4]! - j.ax, P[j.slot * 4 + 2]! - j.az);
    if (j.x >= 0) {
      if (V.man[j.x] ? A.done(j.x) || A.stood(j.x) > BLOCKED_S : moved > PASSED_M)
        return !this.nextUp(w, j) && this.over(w, j, moved);
      return (j.t > PASS_S || (j.t > SET_OFF_S && moved < SET_OFF_M)) && this.over(w, j, moved);
    }
    // (a tram somebody else stands before does not go either)
    const other = w.agents.waitFor[j.slot]!;
    if (j.t > SET_OFF_S && moved < SET_OFF_M && other >= 0 && other !== V.slot[j.y])
      return this.over(w, j, moved);
    if (j.t > PASS_TRAM_S) return this.over(w, j, moved);
    return j.t > 2 && w.tick % EVERY === 0 && this.tramPast(w, j) && this.end(w, j);
  }

  /** The one let past has gone, or had its time: whether it was of any use. */
  private over(w: SimWorld, j: Jam, moved: number): true {
    if (j.count === 1 && moved < USED_M) this.note(j.y, j.how, true);
    return this.end(w, j);
  }

  /** The way is clear: the car let past takes it (a tram goes on by itself). */
  private letPast(w: SimWorld, j: Jam): void {
    const V = this.c.V;
    if (j.x < 0 || !this.able(j.x)) return;
    const G = this.planner;
    const P = w.agents.pos;
    G.B.gather(w, P[j.slot * 4]!, P[j.slot * 4 + 2]!, 60, w.agents.level[j.slot]!);
    G.B.leave(w, j.slot, 1);
    let best = 0;
    for (const off of [0, 0.3, -0.3, 0.6, -0.6]) {
      rollout(w, V, this.c.L, G.B, G.R, j.x, off, 14, 28, this.p);
      if (this.p.length < best + 3) continue;
      best = this.p.length;
      this.way.copy(this.p);
      if (this.p.met < 0) break;
    }
    if (best > 0) this.acts.start(V, j.x, this.way);
  }

  /**
   * A queue comes out of the street vehicle y wants into, and there is no room for both: the next of it is let
   * past too (it went back and forth for each of them).
   */
  private nextUp(w: SimWorld, j: Jam): boolean {
    const V = this.c.V;
    const into = j.lx ^ 1;
    if (j.count >= QUEUE_MOST || (V.link[j.y] !== into && V.next[j.y] !== into)) return false;
    let x = -1;
    for (let i = 0; i < V.n; i++)
      if (V.alive[i] && V.link[i] === j.lx && i !== j.x && (x < 0 || V.s[i]! > V.s[x]!)) x = i;
    if (x < 0 || !this.able(x) || this.c.L.length[j.lx]! - V.s[x]! > QUEUE_NEAR_M) return false;
    const slot = V.slot[x]!;
    const P = w.agents.pos;
    const G = this.planner;
    G.B.gather(w, P[slot * 4]!, P[slot * 4 + 2]!, 60, w.agents.level[slot]!);
    const size = G.wayOf(slot, j.y, this.way);
    if (!size) return false;
    G.B.all();
    G.B.leave(w, V.slot[j.y]!, 1);
    G.B.leave(w, slot, 1);
    rollout(w, V, this.c.L, G.B, G.R, j.y, 0, 0, 16, this.p);
    if (!this.meet(size, j.y)) return false;
    if (V.man[j.x]) this.acts.end(V, j.x);
    j.x = x;
    j.slot = slot;
    j.id = w.agents.id[slot]!;
    j.ax = P[slot * 4]!;
    j.az = P[slot * 4 + 2]!;
    j.t = 0;
    j.count++;
    this.letPast(w, j);
    return true;
  }

  /** The way `way` of a body of this size and the plan `p` of vehicle y cross. */
  private meet(size: [number, number], y: number): boolean {
    const { p, way } = this;
    const hl = halfLen(this.c.V, y);
    const hw = halfWid(this.c.V, y);
    for (let e = 0; e < p.n; e++)
      if (inWay(way, size[0], size[1], p.x[e]!, p.z[e]!, p.h[e]!, hl, hw, CLEAR_M)) return true;
    return false;
  }

  /** The tram is out of the way vehicle y takes next. */
  private tramPast(w: SimWorld, j: Jam): boolean {
    const V = this.c.V;
    const G = this.planner;
    const o = j.slot * 4;
    const P = w.agents.pos;
    const size = G.track(j.slot, 12, this.way);
    G.B.gather(w, P[V.slot[j.y]! * 4]!, P[V.slot[j.y]! * 4 + 2]!, 30, w.agents.level[j.slot]!);
    G.B.leave(w, V.slot[j.y]!, 1);
    rollout(w, V, this.c.L, G.B, G.R, j.y, 0, 0, 10, this.p);
    if (this.p.met >= 0 && isTransit(w.agents.kind[G.B.slot[this.p.met]!]!)) return false;
    if (!size || Math.hypot(P[o]! - j.ax, P[o + 2]! - j.az) < 1) return false;
    return !this.meet(size, j.y);
  }

  private end(w: SimWorld, j: Jam): true {
    const V = this.c.V;
    for (let q = 0; q < j.n; q++) if (this.there(w, j.crew[q]!, j.ids[q]!)) this.acts.end(V, j.crew[q]!);
    if (j.passing && this.there(w, j.x, j.id) && V.man[j.x]) this.acts.end(V, j.x);
    return true;
  }

  trailer(w: SimWorld, i: number, H: Hitches | null): void {
    this.acts.trailer(w, this.c.V, i, H);
  }

  /** Vehicle i, on a plan, moves (place.ts); its pose goes to `out`. */
  move(w: SimWorld, st: EntryState, i: number, dt: number, out: Float64Array): void {
    this.acts.move(this.c, st, w, i, dt, out);
  }
}
