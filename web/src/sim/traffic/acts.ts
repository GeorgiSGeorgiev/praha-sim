// Plans being driven (jams.ts): each vehicle follows its own, pose by pose, at walking pace, gathering speed and
// braking gently, and stops for whatever has come into its way since it was made: people first of all, who are
// asked to step aside. It is moved here and not by the stepper until the plan ends (Vehicles.man).
import type { SimWorld } from '../world';
import { goOnto, type EntryState } from './advance';
import type { Hitches } from './hitch';
import { halfLen, halfWid, Plan } from './drive-plan';
import type { StepCtx } from './stepper';
import type { Trail } from './trail';
import type { Vehicles } from './vehicles';

/** Speeds forwards and backwards (m/s), and how gently it sets off and stops (m/s²). */
const GO_V = 2.6;
const BACK_V = 1.7;
const PICK_UP = 0.9;
const BRAKE = 1.6;
/** It stops this far short of what is in its way (m), and keeps this much beside it. */
const SHORT_M = 0.35;
const BESIDE_M = 0.06;
const PEOPLE_M = 0.35;
/** Plans driven at once, at most. */
const MOST = 64;
/** The longest step a plan is driven by (s). */
const SUB_S = 0.1;

interface Act {
  i: number;
  plan: Plan;
  /** Metres driven, its speed, the plan's point behind it, and seconds it has stood in between. */
  p: number;
  v: number;
  at: number;
  stood: number;
  /** Room it keeps to bodies (m). */
  beside: number;
  done: boolean;
}

const pose = new Float64Array(6);

export class Acts {
  private readonly pool: Act[] = Array.from({ length: MOST }, () => ({
    i: -1,
    plan: new Plan(),
    p: 0,
    v: 0,
    at: 0,
    stood: 0,
    beside: BESIDE_M,
    done: true,
  }));
  /** Per vehicle: its plan's place in the pool, or -1. */
  private readonly of: Int16Array;
  /** People asked to step aside for one squeezing by (stats). */
  asked = 0;

  constructor(
    cap: number,
    private readonly trail: Trail,
  ) {
    this.of = new Int16Array(cap).fill(-1);
  }

  /** Vehicle i drives this plan; false when too many do. */
  start(V: Vehicles, i: number, plan: Plan, beside = BESIDE_M): boolean {
    let k = this.of[i]!;
    for (let q = 0; k < 0 && q < MOST; q++) if (this.pool[q]!.i < 0) k = q;
    if (k < 0) return false;
    const a = this.pool[k]!;
    a.i = i;
    a.plan.copy(plan);
    a.beside = beside;
    a.p = a.v = a.at = a.stood = 0;
    a.done = plan.n < 2;
    this.of[i] = k;
    V.man[i] = 1;
    V.far[i] = 0;
    return true;
  }

  done(i: number): boolean {
    const k = this.of[i]!;
    return k < 0 || this.pool[k]!.done;
  }

  /** Seconds vehicle i has been held up on its plan. */
  stood(i: number): number {
    const k = this.of[i]!;
    return k < 0 || this.pool[k]!.done ? 0 : this.pool[k]!.stood;
  }

  /** The rest of vehicle i's plan is dropped where it is now; it is an ordinary vehicle again. */
  end(V: Vehicles, i: number): void {
    const k = this.of[i]!;
    if (k >= 0) {
      const a = this.pool[k]!;
      if (V.alive[i] && a.plan.back) this.forgetTrail(a);
      a.i = -1;
      a.done = true;
      this.of[i] = -1;
    }
    V.man[i] = 0;
    V.back[i] = 0;
    V.stopT[i] = 0;
    V.wait[i] = 0;
    V.obs[i] = Infinity;
    V.v[i] = k >= 0 && !this.pool[k]!.plan.back ? this.pool[k]!.v : 0;
  }

  forget(i: number): void {
    const k = this.of[i]!;
    if (k < 0) return;
    this.pool[k]!.i = -1;
    this.pool[k]!.done = true;
    this.of[i] = -1;
  }

  /** What it backed over is not behind it any more. */
  private forgetTrail(a: Act): void {
    const T = this.trail;
    const s = a.plan.s[a.at]!;
    const l = a.plan.link[a.at]!;
    let m = 0;
    for (; m < T.count(a.i); m++) {
      const c = T.at(a.i, m);
      if (T.k[c * 4] === l && T.f[c * 9 + 3]! <= s) break;
    }
    T.drop(a.i, m);
  }

  private lerp(P: Plan, at: number, p: number): number {
    while (at + 2 < P.n && P.d[at + 1]! <= p) at++;
    const f = Math.min(1, Math.max(0, (p - P.d[at]!) / Math.max(1e-6, P.d[at + 1]! - P.d[at]!)));
    pose[0] = P.x[at]! + (P.x[at + 1]! - P.x[at]!) * f;
    pose[1] = P.z[at]! + (P.z[at + 1]! - P.z[at]!) * f;
    pose[2] = P.h[at]! + (P.h[at + 1]! - P.h[at]!) * f;
    pose[3] = f;
    return at;
  }

  /** Whether something has come into the plan `ahead` m further on; people there step aside. */
  private held(w: SimWorld, V: Vehicles, a: Act, ahead: number): boolean {
    const A = w.agents;
    const slot = V.slot[a.i]!;
    const o = slot * 4;
    this.lerp(a.plan, a.at, Math.min(a.p + ahead, a.plan.length));
    const [x, z, h] = [pose[0]!, pose[1]!, pose[2]!];
    const hl = halfLen(V, a.i);
    const hw = halfWid(V, a.i);
    const lvl = A.level[slot]!;
    const O = w.obstacles;
    const px = A.pos[o]!;
    const pz = A.pos[o + 2]!;
    const ph = A.pos[o + 3]!;
    if (O.nearer(x, z, h, hl, hw, a.beside, 3, slot, A.tow[slot]!, px, pz, ph, lvl) >= 0) return true;
    const f = O.nearer(x, z, h, hl, hw, PEOPLE_M, 4, slot, -1, px, pz, ph, lvl);
    if (f < 0) return false;
    A.nudge[f] = w.tick;
    A.nudgeBy[f] = slot;
    A.press[slot] = w.tick;
    A.pressGen[slot] = 1;
    this.asked++;
    return true;
  }

  /** Vehicle i drives on along its plan for dt s; its pose goes to `out` (x, z, heading). */
  move(c: StepCtx, st: EntryState, w: SimWorld, i: number, dt: number, out: Float64Array): void {
    const V = c.V;
    const o = V.slot[i]! * 4;
    const k = this.of[i]!;
    out[0] = w.agents.pos[o]!;
    out[1] = w.agents.pos[o + 2]!;
    out[2] = w.agents.pos[o + 3]!;
    V.v[i] = 0;
    V.stopT[i] = 0;
    if (k < 0 || this.pool[k]!.done) return;
    const a = this.pool[k]!;
    const P = a.plan;
    const steps = Math.max(1, Math.ceil(dt / SUB_S));
    const h = dt / steps;
    for (let q = 0; q < steps && !a.done; q++) {
      const rem = P.length - a.p;
      let v = Math.min(P.back ? BACK_V : GO_V, a.v + PICK_UP * h, Math.sqrt(2 * PICK_UP * rem) + 0.05);
      const look = (v * v) / (2 * BRAKE) + SHORT_M;
      if (this.held(w, V, a, look)) {
        v = Math.max(0, a.v - 2 * BRAKE * h);
        if (v > 0 && this.held(w, V, a, v * h)) v = 0;
        if (v < 0.05) a.stood += h;
      }
      a.v = v;
      a.p = Math.min(P.length, a.p + v * h);
      a.at = this.lerp(P, a.at, a.p);
      if (a.p >= P.length - 0.02) a.done = true;
    }
    a.at = this.lerp(P, a.at, a.p);
    out[0] = pose[0]!;
    out[1] = pose[1]!;
    out[2] = Math.atan2(Math.sin(pose[2]!), Math.cos(pose[2]!));
    this.place(c, st, w, a, pose[3]!);
    V.v[i] = P.back ? 0 : a.v;
    V.back[i] = P.back ? P.length - a.p : 0;
    w.agents.vel[V.slot[i]!] = a.v;
  }

  /** Its place in the network at the plan's point. */
  private place(c: StepCtx, st: EntryState, w: SimWorld, a: Act, f: number): void {
    const V = c.V;
    const P = a.plan;
    const i = a.i;
    const e = f > 0.5 && a.at + 1 < P.n ? a.at + 1 : a.at;
    if (P.back) {
      const l = P.link[e]!;
      if (l !== V.link[i]) {
        // back over the junction: what it had turned into is its next street again
        V.next3[i] = V.next2[i]!;
        V.next2[i] = V.next[i]!;
        V.next[i] = V.link[i]!;
        V.link[i] = l;
        V.hint[i] = 0;
        V.asked[i] = 255;
        V.latNext[i] = NaN;
      }
      V.lane[i] = P.lane[e]!;
      V.prev[i] = P.prev[e]!;
      V.ent[i] = P.ent[e]!;
      V.latIn[i] = P.latIn[e]!;
    } else {
      for (let q = 0; q < 3 && V.link[i] !== P.link[e] && V.next[i]! >= 0; q++)
        goOnto(c, w, st, i, V.next[i]!, V.next[i] === P.link[e] ? P.lane[e]! : c.L.lanes[V.next[i]!]! - 1, 0);
    }
    V.lat[i] = P.lat[e]!;
    const e2 = Math.min(a.at + 1, P.n - 1);
    V.s[i] = P.link[a.at] === P.link[e2] ? P.s[a.at]! + (P.s[e2]! - P.s[a.at]!) * f : P.s[e]!;
  }

  /** The trailer behind tractor i: pulled along, or, backing up, back the way it came. */
  trailer(w: SimWorld, V: Vehicles, i: number, H: Hitches | null): void {
    const k = this.of[i]!;
    const slot = V.slot[i]!;
    const a = k >= 0 ? this.pool[k]! : null;
    if (!a || !a.plan.back || a.plan.n < 2) {
      H?.follow(w, slot);
      return;
    }
    const t = w.agents.tow[slot]!;
    if (t < 0) return;
    const P = a.plan;
    this.lerp(P, a.at, a.p);
    const [e, f] = [a.at, pose[3]!];
    const dh = Math.atan2(Math.sin(P.th[e + 1]! - P.th[e]!), Math.cos(P.th[e + 1]! - P.th[e]!));
    const x = P.tx[e]! + (P.tx[e + 1]! - P.tx[e]!) * f;
    const z = P.tz[e]! + (P.tz[e + 1]! - P.tz[e]!) * f;
    w.agents.set(t, x, w.agents.pos[slot * 4 + 1]!, z, P.th[e]! + dh * f);
    H?.put(w, slot);
  }
}
