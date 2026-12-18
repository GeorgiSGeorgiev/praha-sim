// Watchability monitor (M6b Part 0, docs/m6b-plan.md): cheap counters of what breaks the illusion,
// sampled every SAMPLE_TICKS ticks over the live agents, so every traffic fix has a number to beat.
// - sideways: a vehicle moving faster than 2 m/s whose heading is more than 35° off its motion;
// - through-parked: a moving vehicle's body overlapping a parked one (same level);
// - through-pole: a moving vehicle's body over a signal head's pole;
// - in-water: a vehicle (not an emergency unit) on a road edge the flood closes now;
// - stuck: vehicles standing over 60 s / 120 s, by the cause at the head of their wait chain.
// Each kind counts vehicles (once per vehicle and kind while it lives), overall and in view (ZONE_VISIBLE). The last ROWS anomalies are kept with their
// place for the tools (`simQuery('anomalies')`). No allocations per sample.
import { isPedKind, isSignalKind, isUnitKind } from './kinds';
import { ZONE_VISIBLE } from './lod-window';
import { FLAG_PARKED } from './protocol';
import type { TrafficSystem } from './traffic';
import {
  WHY_BOX,
  WHY_CAR,
  WHY_CLOSED,
  WHY_CROSSER,
  WHY_HOLD,
  WHY_JUNCTION,
  WHY_LEADER,
  WHY_MERGE,
  WHY_NEXT,
  WHY_PARK,
  WHY_PERSON,
  WHY_RIGHT,
  WHY_SIGNAL,
  WHY_TRANSIT,
  WHY_YIELD,
  WHY_AHEAD,
} from './traffic/vehicles';
import type { SimSystem, SimWorld } from './world';

const SAMPLE_TICKS = 5;
const SIDEWAYS_V = 2;
const SIDEWAYS_COS = Math.cos((35 * Math.PI) / 180);
/** Faster than this between two samples (m/s) is a jump (a vehicle put somewhere else), not driving. */
const JUMP_V = 45;
/** Bodies are shrunk by this much before the overlap test (touching is not passing through, m). */
const SHRINK_M = 0.15;
const POLE_R = 0.25;
const STUCK_S = 60;
const STUCK_LONG_S = 120;
const CELL = 8;
const HASH = 8192;
const ROWS = 48;
const CHAIN_MAX = 40;

/** Anomaly kinds in rows. */
export const ANOMALY = {
  sideways: 1,
  throughParked: 2,
  throughPole: 3,
  inWater: 4,
  stuck: 5,
  jump: 6,
} as const;
/** Stuck causes (head of the wait chain). */
export const STUCK_CAUSE = [
  'person',
  'signal',
  'junction',
  'transit',
  'closure',
  'unit',
  'parking',
  'ring',
  'other',
] as const;

export class AnomalySystem implements SimSystem {
  readonly name = 'anomalies';
  private tickN = 0;
  private dtAcc = 0;
  private cap = 0;
  private prevX = new Float32Array(0);
  private prevZ = new Float32Array(0);
  private prevH = new Float32Array(0);
  /** Per vehicle index: its link at the last sample (an in-water vehicle counts when it drove in). */
  private prevLink = new Int32Array(0);
  private prevId = new Uint32Array(0);
  /** Per slot: anomaly kinds already counted for the vehicle in it (bit per ANOMALY kind). */
  private seen = new Uint8Array(0);
  private next = new Int32Array(0);
  private readonly head = new Int32Array(HASH);
  private slotToV = new Int32Array(0);
  /** Cumulative sample counts (an anomaly seen in one sample counts once). */
  readonly totals = { sideways: 0, throughParked: 0, throughPole: 0, inWater: 0, jump: 0 };
  readonly inView = { sideways: 0, throughParked: 0, throughPole: 0, inWater: 0, jump: 0 };
  /** Snapshot of the last sample. */
  stuckNow = 0;
  stuckLong = 0;
  readonly stuckBy = new Int32Array(STUCK_CAUSE.length);
  inWaterNow = 0;
  samples = 0;
  /** Ring of rows: kind, x, z, agent kind, link, extra. */
  private readonly rows = new Float32Array(ROWS * 6);
  private rowN = 0;

  constructor(private readonly traffic: TrafficSystem) {}

  init(): void {}

  tick(w: SimWorld, dt: number): void {
    this.dtAcc += dt;
    if (++this.tickN % SAMPLE_TICKS !== 0) return;
    const sdt = this.dtAcc;
    this.dtAcc = 0;
    if (sdt <= 0) return;
    this.samples++;
    const A = w.agents;
    if (A.count > this.cap) this.grow(A.count);
    this.bodies(w, sdt);
    this.vehicles(w);
  }

  private grow(n: number): void {
    const cap = Math.max(n, this.cap * 2, 1024);
    const px = new Float32Array(cap);
    px.set(this.prevX);
    const pz = new Float32Array(cap);
    pz.set(this.prevZ);
    const ph = new Float32Array(cap);
    ph.set(this.prevH);
    this.prevH = ph;
    const pi = new Uint32Array(cap);
    pi.set(this.prevId);
    this.prevX = px;
    this.prevZ = pz;
    this.prevId = pi;
    const sn = new Uint8Array(cap);
    sn.set(this.seen);
    this.seen = sn;
    this.next = new Int32Array(cap);
    this.slotToV = new Int32Array(cap);
    this.cap = cap;
  }

  private cell(x: number, z: number): number {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    return ((cx * 73856093) ^ (cz * 19349663)) & (HASH - 1);
  }

  /** Sideways motion, and moving bodies over parked bodies and signal poles. */
  private bodies(w: SimWorld, sdt: number): void {
    const A = w.agents;
    const O = w.obstacles;
    const head = this.head;
    head.fill(-1);
    // static things into the hash: parked vehicles and signal heads
    for (let s = 0; s < A.count; s++) {
      const k = A.kind[s]!;
      if (!A.id[s] || isPedKind(k)) continue;
      const parked = (A.flags[s]! & FLAG_PARKED) !== 0;
      if (!parked && !isSignalKind(k)) continue;
      const h = this.cell(A.pos[s * 4]!, A.pos[s * 4 + 2]!);
      this.next[s] = head[h]!;
      head[h] = s;
    }
    for (let s = 0; s < A.count; s++) {
      const id = A.id[s]!;
      const k = A.kind[s]!;
      if (!id || isPedKind(k) || isSignalKind(k) || A.flags[s]! & FLAG_PARKED) {
        this.prevId[s] = 0;
        continue;
      }
      const x = A.pos[s * 4]!;
      const z = A.pos[s * 4 + 2]!;
      const hd = A.pos[s * 4 + 3]!;
      const known = this.prevId[s] === id;
      if (!known) this.seen[s] = 0;
      const dx = x - this.prevX[s]!;
      const dz = z - this.prevZ[s]!;
      // the chord between two samples runs along the mean of the headings at its ends (a turn at 16x
      // covers seconds between samples: its chord is far off the end heading, not off the mean)
      const h0 = this.prevH[s]!;
      const mx = Math.cos(hd) + Math.cos(h0);
      const mz = Math.sin(hd) + Math.sin(h0);
      const mlen = Math.hypot(mx, mz);
      this.prevX[s] = x;
      this.prevZ[s] = z;
      this.prevH[s] = hd;
      this.prevId[s] = id;
      const visible = w.window.zone(x, z) === ZONE_VISIBLE;
      if (known) {
        const d = Math.hypot(dx, dz);
        // (a U-turn's ends point opposite ways: no mean, not judged)
        if (d / sdt > JUMP_V) {
          if (this.first(s, ANOMALY.jump)) {
            this.totals.jump++;
            if (visible) this.inView.jump++;
            this.row(ANOMALY.jump, x, z, k, -1, d);
          }
        } else if (d / sdt > SIDEWAYS_V && mlen > 0.5 && (dx * mx + dz * mz) / (d * mlen) < SIDEWAYS_COS)
          if (this.first(s, ANOMALY.sideways)) {
            this.totals.sideways++;
            if (visible) this.inView.sideways++;
            this.row(ANOMALY.sideways, x, z, k, -1, d / sdt);
          }
      }
      const hl = O.half[s]! - SHRINK_M;
      const hw = O.halfW[s]! - SHRINK_M;
      if (hl <= 0 || hw <= 0) continue;
      let parked = false;
      let pole = false;
      const cx = Math.floor(x / CELL);
      const cz = Math.floor(z / CELL);
      for (let ix = cx - 1; ix <= cx + 1; ix++)
        for (let iz = cz - 1; iz <= cz + 1; iz++) {
          const h = ((ix * 73856093) ^ (iz * 19349663)) & (HASH - 1);
          for (let o = head[h]!; o >= 0; o = this.next[o]!) {
            if (A.level[o] !== A.level[s]) continue;
            const ox = A.pos[o * 4]!;
            const oz = A.pos[o * 4 + 2]!;
            if (isSignalKind(A.kind[o]!)) {
              if (!pole && overlap(x, z, hd, hl, hw, ox, oz, 0, POLE_R, POLE_R)) pole = true;
            } else if (!parked) {
              const ol = O.half[o]! - SHRINK_M;
              const ow = O.halfW[o]! - SHRINK_M;
              if (ol > 0 && ow > 0 && overlap(x, z, hd, hl, hw, ox, oz, A.pos[o * 4 + 3]!, ol, ow))
                parked = true;
            }
          }
        }
      if (parked && this.first(s, ANOMALY.throughParked)) {
        this.totals.throughParked++;
        if (visible) this.inView.throughParked++;
        this.row(ANOMALY.throughParked, x, z, k, -1, 0);
      }
      if (pole && this.first(s, ANOMALY.throughPole)) {
        this.totals.throughPole++;
        if (visible) this.inView.throughPole++;
        this.row(ANOMALY.throughPole, x, z, k, -1, 0);
      }
    }
  }

  /** Stuck vehicles by the cause at the head of their wait chain, and vehicles in floodwater. */
  private vehicles(w: SimWorld): void {
    const V = this.traffic.veh;
    if (!V) return;
    const A = w.agents;
    const map = this.slotToV;
    map.fill(-1);
    for (let i = 0; i < V.n; i++) if (V.alive[i] && V.slot[i]! >= 0) map[V.slot[i]!] = i;
    this.stuckNow = 0;
    this.stuckLong = 0;
    this.stuckBy.fill(0);
    this.inWaterNow = 0;
    if (this.prevLink.length < V.cap) this.prevLink = new Int32Array(V.cap).fill(-1);
    const f = w.flood;
    const floodOn = f.q > 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const slot = V.slot[i]!;
      const unit = isUnitKind(V.kind[i]!);
      const was = this.prevLink[i]!;
      this.prevLink[i] = V.link[i]!;
      if (floodOn && !unit && f.roadClosed(V.link[i]! >> 1)) {
        this.inWaterNow++;
        // one that was on the street as the water came drives out: only one that drove in counts
        if (slot >= 0 && was !== V.link[i] && this.first(slot, ANOMALY.inWater)) {
          const x = A.pos[slot * 4]!;
          const z = A.pos[slot * 4 + 2]!;
          this.totals.inWater++;
          if (w.window.zone(x, z) === ZONE_VISIBLE) this.inView.inWater++;
          this.row(ANOMALY.inWater, x, z, V.kind[i]!, V.link[i]!, V.why[i]! * 1000 + Math.round(V.s[i]!));
        }
      }
      if (V.stopT[i]! < STUCK_S) continue;
      this.stuckNow++;
      if (V.stopT[i]! >= STUCK_LONG_S) this.stuckLong++;
      const cause = this.cause(V, i);
      this.stuckBy[cause]!++;
      if (V.stopT[i]! >= STUCK_LONG_S && slot >= 0 && (this.samples & 7) === 0)
        this.row(ANOMALY.stuck, A.pos[slot * 4]!, A.pos[slot * 4 + 2]!, V.kind[i]!, V.link[i]!, cause);
    }
  }

  private cause(V: NonNullable<TrafficSystem['veh']>, i: number): number {
    let j = i;
    for (let hop = 0; hop < CHAIN_MAX; hop++) {
      const why = V.why[j]!;
      if (why === WHY_LEADER || why === WHY_CAR) {
        const s = V.whySlot[j]!;
        const n = s >= 0 ? this.slotToV[s]! : -1;
        if (n < 0 || n === i) return n === i ? 7 : 8;
        if (isUnitKind(V.kind[n]!) || V.blue[n]) return 5;
        j = n;
        continue;
      }
      if (why === WHY_PERSON || why === WHY_CROSSER) return 0;
      if (why === WHY_SIGNAL) return 1;
      if (
        why === WHY_YIELD ||
        why === WHY_RIGHT ||
        why === WHY_JUNCTION ||
        why === WHY_BOX ||
        why === WHY_MERGE ||
        why === WHY_NEXT ||
        why === WHY_AHEAD
      )
        return 2;
      if (why === WHY_TRANSIT) return 3;
      if (why === WHY_CLOSED || why === WHY_HOLD) return 4;
      if (why === WHY_PARK) return 6;
      return 8;
    }
    return 7;
  }

  /** True the first time this kind is seen for the vehicle in slot s. */
  private first(s: number, kind: number): boolean {
    const bit = 1 << kind;
    if (this.seen[s]! & bit) return false;
    this.seen[s] = this.seen[s]! | bit;
    return true;
  }

  private row(kind: number, x: number, z: number, agentKind: number, link: number, extra: number): void {
    const r = (this.rowN++ % ROWS) * 6;
    this.rows[r] = kind;
    this.rows[r + 1] = x;
    this.rows[r + 2] = z;
    this.rows[r + 3] = agentKind;
    this.rows[r + 4] = link;
    this.rows[r + 5] = extra;
  }

  stats(): Record<string, number> {
    const out: Record<string, number> = {
      samples: this.samples,
      sideways: this.totals.sideways,
      sidewaysInView: this.inView.sideways,
      jump: this.totals.jump,
      jumpInView: this.inView.jump,
      throughParked: this.totals.throughParked,
      throughParkedInView: this.inView.throughParked,
      throughPole: this.totals.throughPole,
      throughPoleInView: this.inView.throughPole,
      inWater: this.totals.inWater,
      inWaterInView: this.inView.inWater,
      inWaterNow: this.inWaterNow,
      stuckNow: this.stuckNow,
      stuckLong: this.stuckLong,
    };
    for (let c = 0; c < STUCK_CAUSE.length; c++) out[`stuck_${STUCK_CAUSE[c]}`] = this.stuckBy[c]!;
    return out;
  }

  /** The last anomalies, newest first: [kind, x, z, agent kind, link, extra]. */
  query(): unknown {
    const out: number[][] = [];
    const n = Math.min(this.rowN, ROWS);
    for (let k = 0; k < n; k++) {
      const r = ((this.rowN - 1 - k) % ROWS) * 6;
      out.push([
        this.rows[r]!,
        Math.round(this.rows[r + 1]!),
        Math.round(this.rows[r + 2]!),
        this.rows[r + 3]!,
        this.rows[r + 4]!,
        Math.round(this.rows[r + 5]! * 10) / 10,
      ]);
    }
    return out;
  }
}

/** Do two oriented rectangles (centre, heading, half length, half width) overlap? (separating axes) */
function overlap(
  ax: number,
  az: number,
  ah: number,
  al: number,
  aw: number,
  bx: number,
  bz: number,
  bh: number,
  bl: number,
  bw: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const r = al + aw + bl + bw;
  if (dx * dx + dz * dz > r * r) return false;
  const ac = Math.cos(ah);
  const as = Math.sin(ah);
  const bc = Math.cos(bh);
  const bs = Math.sin(bh);
  // the four axes: a's length and width, b's length and width
  return (
    within(dx, dz, ac, as, ac, as, al, aw, bc, bs, bl, bw) &&
    within(dx, dz, -as, ac, ac, as, al, aw, bc, bs, bl, bw) &&
    within(dx, dz, bc, bs, ac, as, al, aw, bc, bs, bl, bw) &&
    within(dx, dz, -bs, bc, ac, as, al, aw, bc, bs, bl, bw)
  );
}

/** The projections of both rectangles on axis (ux, uz) overlap. */
function within(
  dx: number,
  dz: number,
  ux: number,
  uz: number,
  ac: number,
  as: number,
  al: number,
  aw: number,
  bc: number,
  bs: number,
  bl: number,
  bw: number,
): boolean {
  const pa = al * Math.abs(ac * ux + as * uz) + aw * Math.abs(-as * ux + ac * uz);
  const pb = bl * Math.abs(bc * ux + bs * uz) + bw * Math.abs(-bs * ux + bc * uz);
  return Math.abs(dx * ux + dz * uz) <= pa + pb;
}
