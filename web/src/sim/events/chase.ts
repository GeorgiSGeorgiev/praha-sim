// The agent chase of a film shoot (user 2026-12-26, M9 part 13 B): an exotic car, three black ones after it, a camera car
// ahead and a few slow cars of the film between them, once round a loop of shut streets. Speed comes from the
// bends (what tyres that slide hold, brakes, engine), so nothing jumps; in tight corners the tail hangs out. The agent's
// car fires a rocket back, lays smoke, drops a slick: each time the black car next behind leaves the line, spins to the
// kerb and burns. All of it follows from the time since the start. The cars are agents, so the follow camera and the
// cards work on them; rockets, smoke and fire are drawn by render/street/chase-fx.ts from the cues given here.
import { COURSE_STEP_M } from '../../core/street-events';
import { isPedKind, isSignalKind, KIND } from '../kinds';
import { FLAG_DRAPE, FLAG_PARKED, FLAG_SOURCE, FLAG_WRECK } from '../protocol';
import { POWER_DARK, POWER_ON } from '../traffic/signals';
import type { SimWorld } from '../world';
import { SLUNG_S, TOW_S, Tows } from './chase-tow';

const DS = 1;
/** Fastest (m/s), sideways grip of a sliding car, engine, brakes (m/s²), slowest in a corner. */
const V_MAX = 23;
const GRIP = 8.5;
const PULL = 5;
const BRAKE = 7;
const V_MIN = 6.5;
/** The set is made ready this long at least (s), and at most until the loop is clear of traffic. */
const READY_S = 50;
const CLEAR_MAX_S = 240;
/** The lights of a junction so near its line are off meanwhile (m): the police let the last cars out, who stood at red. */
const LIGHTS_M = 12;
/** The agent's car, the camera car ahead of it, three black ones: metres along the loop at the start and before its
 *  end, seconds after "action" they set off, and to full speed or to a stop. */
const HERO = 0;
const START_M = [48, 74, 36, 24, 12] as const;
const END_M = [44, 14, 60, 74, 88] as const;
const DELAY_S = [0.7, 0, 1.7, 2.6, 3.5] as const;
const EASE_S = 5;
/** The film's traffic: m/s, seconds it drives before the agent meets it and after. */
const EXTRA_MPS = 5;
const LEAD_S = 14;
const PAST_S = 7;
/** How far the tail hangs out: per bend and speed squared. */
const DRIFT = 0.055;
/** A car that is hit: skids (m/s²), comes to rest so far aside (m). */
const SKID = 9;
const WRECK_M = 2.7;
/** Cars off the line keep this far from the middle (m). */
const SIDE_M = 2.1;
const WRECK_S = 45;
/** Where the three black ones are lost (share of the way), and by what. */
const LOST = [0.34, 0.6, 0.84] as const;
/** Where the agent meets the film's traffic. */
const MEET = [0.13, 0.21, 0.47, 0.72] as const;

export const CUE = { rocket: 1, smoke: 2, blast: 3, slick: 4, steam: 5 } as const;

/** What the drawing needs: agent slots, time since the start (s, negative before) and the cues. */
export interface ChaseView {
  t: number;
  /** Slots: the agent's car, the camera car, three black ones, the film's traffic. */
  cars: number[];
  /** kind, from (s), to (s), x0, z0, x1, z1 — flat. */
  cues: number[];
}

/** The line of the chase, a point a metre, with the speed and the way of the agent's car on it. */
export class Line {
  readonly n: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly h: Float64Array;
  readonly half: Float64Array;
  readonly bend: Float64Array;
  readonly v: Float64Array;
  /** Seconds from the start. */
  readonly t: Float64Array;

  /** `open`: from one end to the other, not round. */
  constructor(track: readonly number[], open = false) {
    const m = track.length / 3;
    const n = (this.n = Math.floor(((open ? m - 1 : m) * COURSE_STEP_M) / DS));
    const ix = (i: number, of: number): number =>
      open ? Math.min(of - 1, Math.max(0, i)) : ((i % of) + of) % of;
    const at = (k: number, c: number): number => track[ix(k, m) * 3 + c]!;
    const new_ = (): Float64Array => new Float64Array(n);
    let [x, z] = [new_(), new_()];
    this.half = new_();
    for (let i = 0; i < n; i++) {
      const u = (i * DS) / COURSE_STEP_M;
      const k = Math.floor(u);
      const f = u - k;
      const cr = (c: number): number => {
        const [a, b, d, e] = [at(k - 1, c), at(k, c), at(k + 1, c), at(k + 2, c)];
        return b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
      };
      x[i] = cr(0);
      z[i] = cr(1);
      this.half[i] = at(k, 2) + (at(k + 1, 2) - at(k, 2)) * f;
    }
    // corners cut a little, as one drives them
    for (let r = 0; r < 14; r++) {
      const [a, b] = [new_(), new_()];
      for (let i = 0; i < n; i++) {
        const [p, q] = [ix(i - 2, n), ix(i + 2, n)];
        a[i] = (x[p]! + 2 * x[i]! + x[q]!) / 4;
        b[i] = (z[p]! + 2 * z[i]! + z[q]!) / 4;
      }
      [x, z] = [a, b];
    }
    this.x = x;
    this.z = z;
    this.h = new_();
    this.bend = new_();
    this.v = new_();
    this.t = new_();
    for (let i = 0; i < n; i++) {
      const [p, q] = [ix(i - 3, n), ix(i + 3, n)];
      this.h[i] = Math.atan2(z[q]! - z[p]!, x[q]! - x[p]!);
    }
    for (let i = 0; i < n; i++) {
      const [p, q] = [ix(i - 4, n), ix(i + 4, n)];
      const ds = Math.hypot(x[q]! - x[i]!, z[q]! - z[i]!) + Math.hypot(x[i]! - x[p]!, z[i]! - z[p]!);
      this.bend[i] = wrap(this.h[q]! - this.h[p]!) / Math.max(ds, 1);
      this.v[i] = Math.max(V_MIN, Math.min(V_MAX, Math.sqrt(GRIP / Math.max(1e-4, Math.abs(this.bend[i]!)))));
    }
    // (round once more, so that the speed at the end of the loop fits the one at its start)
    for (let r = 0; r < 2; r++) {
      for (let i = 0; i < n; i++) {
        const p = ix(i - 1, n);
        this.v[i] = Math.min(this.v[i]!, Math.sqrt(this.v[p]! ** 2 + 2 * PULL * DS));
      }
      for (let i = n - 1; i >= 0; i--) {
        const q = ix(i + 1, n);
        this.v[i] = Math.min(this.v[i]!, Math.sqrt(this.v[q]! ** 2 + 2 * BRAKE * DS));
      }
    }
    for (let i = 1; i < n; i++)
      this.t[i] = this.t[i - 1]! + (2 * this.step(i)) / Math.max(0.5, this.v[i]! + this.v[i - 1]!);
  }

  step(i: number): number {
    return Math.hypot(this.x[i]! - this.x[i - 1]!, this.z[i]! - this.z[i - 1]!);
  }

  get time(): number {
    return this.t[this.n - 1]!;
  }

  /** The point of the line after `t` seconds (a fraction). */
  at(t: number): number {
    if (t <= 0) return 0;
    if (t >= this.time) return this.n - 1;
    let [a, b] = [0, this.n - 1];
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (this.t[m]! <= t) a = m;
      else b = m;
    }
    return a + (t - this.t[a]!) / Math.max(1e-6, this.t[b]! - this.t[a]!);
  }

  /** At metre i, `side` m to the right of the line, turned by `turn`. */
  put(i: number, side: number, turn: number, out: Pose): Pose {
    const k = Math.min(this.n - 1, Math.floor(i));
    const b = Math.min(this.n - 1, k + 1);
    const h = this.h[k]! + wrap(this.h[b]! - this.h[k]!) * (i - k);
    out.x = mix(this.x, i) - Math.sin(h) * side;
    out.z = mix(this.z, i) + Math.cos(h) * side;
    out.h = h + turn;
    return out;
  }
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const mix = (L: Float64Array, i: number): number => {
  const k = Math.min(L.length - 1, Math.floor(i));
  const b = Math.min(L.length - 1, k + 1);
  return L[k]! + (L[b]! - L[k]!) * (i - k);
};

interface Loss {
  /** Seconds after the start it is hit, where on the line, to which side it goes, metres it slides. */
  t: number;
  i: number;
  side: number;
  slide: number;
}

/** One car of the film's traffic: where the agent meets it, when, and the side it keeps to. */
interface Extra {
  i: number;
  t: number;
  side: number;
}

export interface Pose {
  x: number;
  z: number;
  h: number;
}

/** Where every car of the chase is at a time; plain arithmetic, the same every time. */
export class Script implements ActScript {
  readonly line: Line;
  readonly lost: Loss[] = [];
  readonly extras: Extra[] = [];
  readonly cues: number[] = [];
  /** Seconds until the agent's car has stopped again. */
  readonly time: number;

  constructor(track: readonly number[]) {
    const L = (this.line = new Line(track));
    this.time = this.when(HERO, L.n - END_M[HERO]) + EASE_S;
    // each is lost where the street is wide and straight enough to pass the wreck
    LOST.forEach((share, k) => {
      const i = this.wide(Math.round(share * L.n), Math.round(L.n * 0.045));
      const v = L.v[i]!;
      this.lost.push({ t: this.when(2 + k, i), i, side: k % 2 ? 1 : -1, slide: (v * v) / (2 * SKID) });
    });
    // slow ones to slalom round, between the crashes
    MEET.forEach((share, k) => {
      const i = this.wide(Math.round(share * L.n), Math.round(L.n * 0.03));
      this.extras.push({ i, t: this.when(HERO, i), side: k % 2 ? 1 : -1 });
    });
    this.lost.forEach((l, k) => {
      const from = l.t - [0.9, 2.6, 1.4][k]!;
      const hero = this.pose(HERO, from, { x: 0, z: 0, h: 0 });
      const end = this.pose(2 + k, l.t, { x: 0, z: 0, h: 0 });
      const cue = [CUE.rocket, CUE.smoke, CUE.slick][k]!;
      this.cues.push(cue, from, l.t + (k ? 5 : 0), hero.x, hero.z, end.x, end.z);
      const rest = this.pose(2 + k, l.t + 6, end);
      // each ends in its own way: blown up at once; blind in the smoke against the kerb, steam from its bonnet; round and
      // round on the slick, and after a moment it burns
      const [end_, late] = [
        [CUE.blast, 0],
        [CUE.steam, 0.6],
        [CUE.blast, 3.2],
      ][k] as [number, number];
      this.cues.push(
        end_,
        l.t + late,
        Math.min(l.t + WRECK_S, this.time + SLUNG_S),
        rest.x,
        rest.z,
        rest.x,
        rest.z,
      );
    });
  }

  /** The widest, straightest point within `r` of i. */
  private wide(i: number, r: number): number {
    const L = this.line;
    let best = i;
    let s = -Infinity;
    for (let k = Math.max(90, i - r); k < Math.min(L.n - 70, i + r); k++) {
      let bend = 0;
      let half = Infinity;
      for (let q = -8; q <= 26; q += 2) {
        bend = Math.max(bend, Math.abs(L.bend[k + q]!));
        half = Math.min(half, L.half[k + q]!);
      }
      const v = half - bend * 40;
      if (v > s) [best, s] = [k, v];
    }
    return best;
  }

  /** Metres along the line of a car of the chase (0–4) at time t: from rest, along the profile, to rest. */
  along(k: number, t: number): number {
    const L = this.line;
    const from = L.t[START_M[k]!]!;
    const to = L.t[L.n - END_M[k]!]!;
    const u = Math.max(0, t - DELAY_S[k]!);
    let T = from + (u < EASE_S ? (u * u) / (2 * EASE_S) : u - EASE_S / 2);
    // (the last seconds of the profile stretched to a stop)
    const left = to - T;
    if (left < EASE_S / 2) {
      const e = u - (to - from);
      T = e >= EASE_S ? to : to - (EASE_S - e) ** 2 / (2 * EASE_S);
    }
    return L.at(T);
  }

  /** When car k is at metre i. */
  private when(k: number, i: number): number {
    const L = this.line;
    return L.t[Math.max(START_M[k]!, i)]! - L.t[START_M[k]!]! + EASE_S / 2 + DELAY_S[k]!;
  }

  private extraAt(e: Extra, t: number): number {
    // sets off a while before the agent comes, and is waved to a stop once all are past
    const lead = Math.min(LEAD_S, e.t);
    const D = lead + PAST_S;
    const u = Math.min(Math.max(t - e.t + lead, 0), D);
    const s = u < 3 ? (u * u) / 6 : u > D - 3 ? D - 3 - (D - u) ** 2 / 6 : u - 1.5;
    return e.i + EXTRA_MPS * (s - lead + 1.5);
  }

  /** Metres to the right of the line at metre i: round the film's traffic and the wrecks. */
  private aside(i: number, t: number, car: number): number {
    const room = Math.min(SIDE_M, mix(this.line.half, i) - 0.6);
    let o = 0;
    let w = 0;
    for (const e of this.extras) {
      const k = 1 - smooth((Math.abs(i - this.extraAt(e, t)) - 6) / 17);
      if (k > w) [w, o] = [k, -e.side * room * k];
    }
    for (let q = 0; q < this.lost.length; q++) {
      if (car === 2 + q) continue;
      const l = this.lost[q]!;
      const k = (1 - smooth((Math.abs(i - l.i - l.slide / 2) - 9) / 17)) * smooth((t - l.t + 1) / 1.2);
      if (k > w) [w, o] = [k, -l.side * room * k];
    }
    return o;
  }

  /** Car k (0 the agent's, 1 the camera's, 2–4 the black ones, from 5 the traffic) at time t. */
  pose(k: number, t: number, out: Pose): Pose {
    const L = this.line;
    if (k >= 5) {
      const e = this.extras[k - 5]!;
      const i = Math.min(L.n - 1, Math.max(0, this.extraAt(e, t)));
      return this.put(i, e.side * Math.min(SIDE_M, mix(L.half, i) - 0.6), 0, out);
    }
    const loss = k >= 2 ? this.lost[k - 2] : undefined;
    const T = loss && t > loss.t ? loss.t : t;
    const at = this.along(k, T);
    const side = this.aside(at, T, k);
    // towards the side it goes, and the tail hangs out in a corner, eased in and out
    const slope = (this.aside(at + 2, T, k) - this.aside(at - 2, T, k)) / 4;
    let b = 0;
    for (let q = -6; q <= 6; q += 2) b += mix(L.bend, Math.min(L.n - 1, Math.max(0, at + q + 2)));
    const v = (this.along(k, T + 0.05) - this.along(k, T - 0.05)) / 0.1;
    const drift = Math.max(-0.5, Math.min(0.5, (b / 7) * v * v * DRIFT)) + Math.atan(slope);
    if (!loss || t <= loss.t) return this.put(at, side, drift, out);
    // off the line: brakes locked, round once and against the kerb
    const v0 = v;
    const stop = v0 / SKID;
    const u = Math.min(t - loss.t, stop);
    const g = smooth(u / Math.max(stop, 0.1));
    const i = Math.min(L.n - 1, at + v0 * u - (SKID / 2) * u * u);
    const kerb = loss.side * Math.min(WRECK_M, mix(L.half, i) - 0.3);
    return this.put(
      i,
      side + (kerb - side) * g,
      drift * (1 - g) + loss.side * g * [2.2, 0.7, 8.2][k - 2]!,
      out,
    );
  }

  private put(i: number, side: number, turn: number, out: Pose): Pose {
    return this.line.put(i, side, turn, out);
  }

  /** The kinds of the cars, in the order of pose(), and their paint (agent-layer.ts; −1: as it comes). */
  readonly kinds = [
    ...[KIND.hyper, KIND.suv, KIND.saloon, KIND.suv, KIND.saloon],
    ...[KIND.car, KIND.carSmall, KIND.estate, KIND.van],
  ];
  readonly paints = [-1, 1, 1, 1, 1, -1, -1, -1, -1];
}

/** What a chase needs to know: which cars, where each is at a time, which are lost. */
export interface ActScript {
  readonly line: Line;
  readonly time: number;
  readonly cues: number[];
  readonly lost: Loss[];
  readonly kinds: readonly number[];
  readonly paints: readonly number[];
  /** The kind of car k at time t, where it changes. */
  kindAt?(k: number, t: number): number;
  pose(k: number, t: number, out: Pose): Pose;
}

export class Chase {
  private readonly slots: number[] = [];
  private readonly P = { x: 0, z: 0, h: 0 };
  /** Seconds since the call, and since "action" (negative before). */
  private wait = 0;
  t = -1;
  over = false;
  /** The signal controllers that are off for it. */
  private readonly lights: number[] = [];
  private asked = false;

  private readonly tows: Tows;
  /** Seconds it goes on after the cars have stopped: the crew comes up; wrecks are towed away. */
  private readonly after: number;

  constructor(
    readonly script: ActScript,
    private readonly owner: number,
  ) {
    this.tows = new Tows(script, owner);
    this.after = script.lost.length ? TOW_S + 4 : 25;
  }

  tick(w: SimWorld, dt: number): void {
    if (this.over) return;
    this.wait += dt;
    if (!this.asked) this.lightsOff(w);
    if (!this.slots.length) {
      this.t = -1;
      if (this.wait < READY_S * 0.5) return;
      if (w.tick % 10 === 0 && (this.clear(w) || this.wait > CLEAR_MAX_S)) this.come(w);
      return;
    }
    if (this.t < 0) {
      if (this.wait < READY_S || (w.tick % 10 === 0 ? !this.clear(w) : true)) {
        if (this.wait < CLEAR_MAX_S) return;
      }
      this.t = 0;
    }
    this.t += dt;
    for (let k = 0; k < this.slots.length; k++) this.place(w, k, dt);
    if (this.t > this.script.time) {
      const lost = this.slots.slice(2, 2 + this.script.lost.length);
      this.tows.tick(w, this.t, dt, lost);
      for (let k = 0; k < lost.length; k++) this.slots[2 + k] = lost[k]!;
    }
    if (this.t > this.script.time + this.after) this.over = true;
  }

  private place(w: SimWorld, k: number, dt: number): void {
    const slot = this.slots[k]!;
    if (slot < 0) return;
    const p = this.script.pose(k, this.t, this.P);
    const [px, pz] = [w.agents.pos[slot * 4]!, w.agents.pos[slot * 4 + 2]!];
    w.agents.vel[slot] = dt > 0 ? Math.hypot(p.x - px, p.z - pz) / dt : 0;
    w.agents.set(slot, p.x, 0, p.z, p.h);
    if (this.script.kindAt) w.agents.kind[slot] = this.script.kindAt(k, this.t);
    // a wreck: dented (never FLAG_PARKED too: both together are FLAG_DAMAGED, a car left in a flood)
    const l = k >= 2 && k < 5 ? this.script.lost[k - 2] : null;
    if (l && this.t > l.t + 0.1) w.agents.flags[slot] = w.agents.flags[slot]! | FLAG_WRECK;
  }

  private lightsOff(w: SimWorld): void {
    const sig = w.signals;
    if (!sig) return;
    this.asked = true;
    const L = this.script.line;
    for (let k = 0; k < sig.ctrlList.length; k++) {
      const c = sig.ctrlList[k]!;
      if (sig.power[c] !== POWER_ON) continue; // (an outage: not ours to switch on again)
      for (let i = 0; i < L.n; i += 3)
        if (Math.hypot(L.x[i]! - sig.ctrlX[k]!, L.z[i]! - sig.ctrlZ[k]!) < LIGHTS_M + sig.ctrlR[k]!) {
          sig.setPower(c, POWER_DARK);
          this.lights.push(c);
          break;
        }
    }
  }

  /** The cars come to the set (faded in), lined up at the start. */
  private come(w: SimWorld): void {
    const { kinds, paints } = this.script;
    for (let k = 0; k < kinds.length; k++) {
      const slot = spawnPainted(w, this.owner, kinds[k]!, paints[k]!);
      this.slots.push(slot);
      if (slot < 0) continue;
      const p = this.script.pose(k, 0, this.P);
      w.agents.set(slot, p.x, 0, p.z, p.h);
    }
  }

  /** Whether trams have to wait now: a little before the cars line up, until they are through. */
  get wantsTrack(): boolean {
    return !this.over && this.wait > READY_S * 0.3 && this.t < this.script.time + 3;
  }

  /** No vehicle of the traffic on the loop any more (parked ones stand beside it). */
  private clear(w: SimWorld): boolean {
    const L = this.script.line;
    const A = w.agents;
    for (let s = 0; s < A.count; s++) {
      if (!A.owner[s] || A.owner[s] === this.owner + 1 || A.level[s]) continue;
      if (A.flags[s]! & FLAG_PARKED || !isRoadVehicle(A.kind[s]!)) continue;
      const [x, z] = [A.pos[s * 4]!, A.pos[s * 4 + 2]!];
      for (let i = 0; i < L.n; i += 6) if (Math.hypot(L.x[i]! - x, L.z[i]! - z) < 6) return false;
    }
    return true;
  }

  /** Everything is cleared away. */
  end(w: SimWorld): void {
    this.tows.end(w);
    for (const s of this.slots) if (s >= 0) w.agents.despawn(s, true);
    for (const c of this.lights) w.signals?.setPower(c, POWER_ON);
    this.lights.length = this.slots.length = 0;
    this.over = true;
  }

  /** Seconds until it is through (before "action": a full run). */
  left(): number {
    return (
      Math.max(0, this.script.time + this.after - Math.max(0, this.t)) +
      (this.t < 0 ? Math.max(0, READY_S - this.wait) : 0)
    );
  }

  view(): ChaseView {
    return { t: this.t, cars: this.slots.slice(), cues: this.script.cues };
  }

  audit(): Record<string, number> {
    return {
      t: this.t,
      wait: this.wait,
      cars: this.slots.filter((s) => s >= 0).length,
      time: this.script.time,
    };
  }
}

/** Something that drives in the street (no people, trains, metro, boats or signals). */
export function isRoadVehicle(k: number): boolean {
  if (isPedKind(k) || isSignalKind(k)) return false;
  if (k >= KIND.metro && k <= KIND.ferry) return false;
  return (
    k !== KIND.none &&
    k !== KIND.trainHead &&
    k !== KIND.trainTail &&
    !(k >= KIND.metroA && k < KIND.sigCarRed)
  );
}

/** A car of `kind`; `paint`: one that is painted so (the paint goes by the id's last bits; agent-layer.ts). */
function spawnPainted(w: SimWorld, owner: number, kind: number, paint: number): number {
  for (let tries = 0; tries < 9; tries++) {
    const s = w.agents.spawn(owner, kind, FLAG_DRAPE | FLAG_SOURCE);
    if (s < 0 || paint < 0 || (w.agents.id[s]! & 7) === paint || tries === 8) return s;
    w.agents.despawn(s, false);
  }
  return -1;
}
