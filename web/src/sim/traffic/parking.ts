// On-street parking (docs/m4-plan.md part 6). Each directed link has kerb spaces on its right side
// (from OSM parking tags via network.bin when packed, else an estimate by road class). Parked cars are
// ordinary agents standing still. They are a natural source and sink in view: a car that leaves its
// space becomes a moving vehicle with the same id, and a moving car that parks keeps its id. Spaces
// out of view are filled or emptied to the hour's occupancy (an estimate) without being seen, and
// parked cars well outside the buffer are dropped.
import { everydayCar, shuffle } from './car-mix';
import { isCarKind, KIND } from '../kinds';
import { FLAG_BLINK_L, FLAG_BLINK_R, FLAG_DRAPE, FLAG_PARKED, FLAG_SOURCE } from '../protocol';
import type { SimWorld } from '../world';
import { heightOf } from './link-geometry';
import { LANE_W, linkPoint, type Links } from './links';
import { EDGE_BRIDGE, EDGE_NARROW, EDGE_TUNNEL, type NetworkData } from '../data/network';

/** Network vertex flags (network.bin section 3): on a deck; a terrain step (retaining wall) beside the
 * kerb on the edge's right (+ lateral) or left side (pack/sim_network.py). */
const VF_ON_DECK = 1;
const VF_WALL_RIGHT = 4;
const VF_WALL_LEFT = 8;

/** Chance that a car entering a street with free kerb spaces below the hour's occupancy parks there. */
const PARK_P = 0.06;
/**
 * Chance that a van or 3.5 t box truck entering a street with a free kerb space stops there to
 * deliver, at an average hour of its delivery profile (Mix.stopFactor scales it; estimate).
 */
export const DELIVERY_P = 0.12;
/** A delivery stop lasts DWELL_MIN_S plus up to DWELL_SPAN_S (estimate: 3–12 min). */
const DWELL_MIN_S = 180;
const DWELL_SPAN_S = 540;

/** spSlot of a space never used: a parked car there would stand on a tram track (avoidTracks). */
const OFF = -3;
/** A parked car's centre keeps this far from a tram track's centre (half a car, half a tram, a margin; m). */
const TRACK_CLEAR_M = 2.9;

/** Kerb length per parallel space (m). */
export const SPACE_M = 6;
/** No spaces this close to either end of a link (junctions, crossings). */
const END_CLEAR_M = 10;
/** Distance from the kerb lane's centre to a parked car's centre (m). */
const KERB_OFFSET_M = LANE_W / 2 + 1.1;
/** Share of spaces taken by hour (residential and mixed streets, estimate). */
const OCCUPANCY = [
  0.9, 0.9, 0.9, 0.9, 0.88, 0.85, 0.8, 0.72, 0.68, 0.7, 0.72, 0.74, 0.75, 0.75, 0.74, 0.74, 0.76, 0.8, 0.84,
  0.86, 0.88, 0.89, 0.9, 0.9,
];
/** Departures per occupied space per hour (estimate): busy by day, quiet at night. */
const TURNOVER = [
  0.02, 0.01, 0.01, 0.01, 0.03, 0.06, 0.12, 0.18, 0.16, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.14, 0.16, 0.16,
  0.14, 0.1, 0.08, 0.06, 0.04, 0.03,
];
/** Estimated spaces per metre of kerb on the right side by road class 1–9 (no data): none on main roads. */
const KERB_SHARE = [0, 0, 0, 0, 0.15, 0.45, 0.55, 0.6, 0.3, 0.2];

/** ... and this far from the middle of a bus's line. */
export const BUS_CLEAR_M = 2.35;

export class Parking {
  /** Spaces per link (CSR): first space of link l is spStart[l]. */
  readonly spStart: Int32Array;
  /** Space centre: distance along its link (m). */
  readonly spS: Float32Array;
  /** Agent slot of the parked car, -1 empty, -2 reserved by an arriving car. */
  readonly spSlot: Int32Array;
  readonly spKind: Uint8Array;
  /** Delivery stop length (s) while reserved, then the agent time it ends; 0 for parked cars. */
  readonly spUntil: Float32Array;
  /** Per link, 1: its spaces are not filled (a flooded street, parked-flood.ts); null: none. */
  noFill: Uint8Array | null = null;
  /** Agent time (s), kept by the traffic system. */
  t = 0;
  deliveries = 0;
  delivering = 0;
  /** Fixed per-space fraction in [0, 1): a space is taken when it is below the occupancy. */
  private readonly spFrac: Float32Array;
  /** Each space's kerb point (x, z), worked out the first time fill() needs it (NaN until then). */
  private readonly spXZ: Float32Array;
  /** Occupied spaces (indices), for the departure and drop passes. */
  private readonly occ: Int32Array;
  private occN = 0;
  private readonly occAt: Int32Array;
  private readonly pt = new Float64Array(6);
  parked = 0;
  departed = 0;
  arrived = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    private readonly budget: number,
    /** Spaces per link from the data (network.bin section 4), or null for the estimate. */
    capacity: Uint16Array | null,
  ) {
    const n = L.n;
    this.spStart = new Int32Array(n + 1);
    for (let l = 0; l < n; l++) {
      let c = 0;
      if (L.valid[l] && !this.offKerb(l >> 1) && !this.byWall(l)) {
        const usable = Math.max(0, L.length[l]! - 2 * END_CLEAR_M);
        const max = Math.floor(usable / SPACE_M);
        c = capacity
          ? Math.min(capacity[l]!, max)
          : Math.floor((usable * (KERB_SHARE[L.cls[l]!] ?? 0)) / SPACE_M);
      }
      this.spStart[l + 1] = this.spStart[l]! + c;
    }
    const total = this.spStart[n]!;
    this.spS = new Float32Array(total);
    this.spSlot = new Int32Array(total).fill(-1);
    this.spKind = new Uint8Array(total);
    this.spUntil = new Float32Array(total);
    this.spFrac = new Float32Array(total);
    this.spXZ = new Float32Array(2 * total).fill(NaN);
    this.occ = new Int32Array(total);
    this.occAt = new Int32Array(total).fill(-1);
    for (let l = 0; l < n; l++) {
      const a = this.spStart[l]!;
      const c = this.spStart[l + 1]! - a;
      if (!c) continue;
      // spread the spaces evenly over the usable kerb
      const usable = L.length[l]! - 2 * END_CLEAR_M;
      const pitch = usable / c;
      for (let k = 0; k < c; k++) {
        this.spS[a + k] = END_CLEAR_M + pitch * (k + 0.5);
        this.spFrac[a + k] = (Math.imul(a + k + 7, 2654435761) >>> 8) / 16777216;
      }
    }
  }

  /** No kerb parking on bridges, in tunnels or on any edge with a vertex on a deck (its ramps). */
  private offKerb(e: number): boolean {
    const net = this.net;
    if (net.edgeFlags[e]! & (EDGE_BRIDGE | EDGE_TUNNEL | EDGE_NARROW)) return true;
    for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]!; v++)
      if (net.vflags[v]! & VF_ON_DECK) return true;
    return false;
  }

  /** A retaining wall stands beside link l's kerb (its right of travel): no parking under it. */
  private byWall(l: number): boolean {
    const net = this.net;
    const e = l >> 1;
    const bit = l & 1 ? VF_WALL_LEFT : VF_WALL_RIGHT;
    for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]!; v++) if (net.vflags[v]! & bit) return true;
    return false;
  }

  get spaces(): number {
    return this.spS.length;
  }

  /** Lateral offset of a parked car's centre on link l (m right of the centreline). */
  /** Parking spaces along link l. */
  spacesOn(l: number): number {
    return this.spStart[l + 1]! - this.spStart[l]!;
  }

  kerbLat(l: number): number {
    return this.L.offset0[l]! + (this.L.lanes[l]! - 1) * LANE_W + KERB_OFFSET_M;
  }

  occupancy(h: number): number {
    return OCCUPANCY[Math.floor(h) % 24]!;
  }

  turnover(h: number): number {
    return TURNOVER[Math.floor(h) % 24]!;
  }

  /**
   * Free space on link l at or beyond s (m), nearest first; -1 if none. A 3.5 t box truck (6.9 m)
   * fits beside cars and vans in 6 m spaces but not beside another one.
   */
  freeAhead(l: number, s: number, kind: number = KIND.car): number {
    const a = this.spStart[l]!;
    const b = this.spStart[l + 1]!;
    for (let k = a; k < b; k++) {
      if (this.spS[k]! < s || this.spSlot[k] !== -1) continue;
      if (kind === KIND.truck35 && ((k > a && this.boxAt(k - 1)) || (k + 1 < b && this.boxAt(k + 1))))
        continue;
      return k;
    }
    return -1;
  }

  /** The vehicle in agent slot `slot` stands at the kerb to deliver (its card). */
  deliversAt(slot: number): boolean {
    for (let i = 0; i < this.occN; i++)
      if (this.spSlot[this.occ[i]!] === slot) return this.spUntil[this.occ[i]!]! > 0;
    return false;
  }

  /** Space k is taken or reserved by a 3.5 t box truck. */
  private boxAt(k: number): boolean {
    return this.spSlot[k] !== -1 && this.spKind[k] === KIND.truck35;
  }

  /**
   * The kerb space a vehicle entering link n (`over` metres in, on the kerb lane) heads for, or -1:
   * a delivery stop for vans and 3.5 t trucks (by the delivery profile's hour factor), else parking
   * below the hour's occupancy for cars and vans.
   */
  choose(w: SimWorld, kind: number, n: number, over: number, hour: number, stopFactor: number): number {
    if ((kind === KIND.van || kind === KIND.truck35) && w.rng.next() < DELIVERY_P * stopFactor) {
      const k = this.freeAhead(n, over + 20, kind);
      if (k >= 0) {
        this.reserve(k, kind, DWELL_MIN_S + w.rng.next() * DWELL_SPAN_S);
        return k;
      }
      return -1;
    }
    if (!this.canPark(kind) || w.rng.next() >= PARK_P) return -1;
    if (this.linkOccupancy(n) >= this.occupancy(hour)) return -1;
    const k = this.freeAhead(n, over + 20);
    if (k >= 0) this.reserve(k, kind);
    return k;
  }

  /** Share of link l's spaces that are taken or reserved. */
  linkOccupancy(l: number): number {
    const a = this.spStart[l]!;
    const c = this.spStart[l + 1]! - a;
    if (!c) return 1;
    let t = 0;
    let used = 0;
    for (let k = a; k < a + c; k++) {
      if (this.spSlot[k] === OFF) continue;
      used++;
      if (this.spSlot[k] !== -1) t++;
    }
    return used ? t / used : 1;
  }

  /** Link of space k (binary search over spStart). */
  linkOf(k: number): number {
    let lo = 0;
    let hi = this.L.n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.spStart[mid]! <= k) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /**
   * Puts agent `slot` in space k. A filled space places it at the kerb, its middle in the middle of the space (it
   * stood half a length further on, against the one before it, and jumped back when it drove off); a car that
   * parked itself (`place` false) stays where it stopped.
   */
  occupy(w: SimWorld, k: number, slot: number, kind: number, l: number, place = true): void {
    this.spSlot[k] = slot;
    this.spKind[k] = kind;
    if (this.spUntil[k]! > 0) {
      // a delivery stop: it leaves when its dwell is over
      this.spUntil[k] = this.t + this.spUntil[k]!;
      this.deliveries++;
      this.delivering++;
    }
    if (place) {
      linkPoint(this.net, this.L, l, this.spS[k]!, this.kerbLat(l), 0, this.pt);
      const drape = Number.isNaN(this.pt[1]!);
      w.agents.set(slot, this.pt[0]!, drape ? 0 : this.pt[1]!, this.pt[2]!, this.pt[3]!);
      w.agents.flags[slot] = (w.agents.flags[slot]! & FLAG_SOURCE) | (drape ? FLAG_DRAPE : 0);
    }
    // a car pulling out gets its flags rewritten by the traffic system, which clears this; its turn
    // signal goes off (FLAG_BLINK_L is FLAG_DAMAGED on a parked car: one parked still signalling
    // left was drawn mud-stained and counted as flooded, 2026-12-21)
    w.agents.flags[slot] = (w.agents.flags[slot]! & ~(FLAG_BLINK_L | FLAG_BLINK_R)) | FLAG_PARKED;
    this.occAt[k] = this.occN;
    this.occ[this.occN++] = k;
    this.parked++;
  }

  /** Space k is left (the car drove off or was dropped): returns its agent slot. */
  vacate(k: number): number {
    const slot = this.spSlot[k]!;
    this.spSlot[k] = -1;
    if (this.spUntil[k]! > 0) {
      this.spUntil[k] = 0;
      this.delivering--;
    }
    const at = this.occAt[k]!;
    if (at >= 0) {
      const last = this.occ[--this.occN]!;
      this.occ[at] = last;
      this.occAt[last] = at;
      this.occAt[k] = -1;
    }
    this.parked--;
    return slot;
  }

  /** A car on its way to space k holds it (V.park); released if it gives up or is removed. */
  reserve(k: number, kind: number, dwell = 0): void {
    this.spSlot[k] = -2;
    this.spKind[k] = kind;
    this.spUntil[k] = dwell;
  }

  release(k: number): void {
    if (this.spSlot[k] !== -2) return;
    this.spSlot[k] = -1;
    this.spUntil[k] = 0;
  }

  /** Cars that may park (taxis and trucks do not). */
  canPark(kind: number): boolean {
    return isCarKind(kind) || kind === KIND.van;
  }

  /**
   * Fill hidden empty spaces of the window's links to the hour's occupancy (and empty hidden ones
   * above it); while `seeding` after a jump, spaces in view too. Called once per tick.
   */
  fill(w: SimWorld, owner: number, links: Int32Array, n: number, h: number, seeding: boolean): void {
    const target = this.occupancy(h);
    for (let j = 0; j < n; j++) {
      const l = links[j]!;
      const a = this.spStart[l]!;
      const b = this.spStart[l + 1]!;
      if (a === b || (this.noFill && this.noFill[l])) continue;
      const lat = this.kerbLat(l);
      for (let k = a; k < b; k++) {
        const want = this.spFrac[k]! < target;
        const slot = this.spSlot[k]!;
        if (want === slot >= 0 || slot <= -2) continue;
        // fixed points: a space shown in view was worked out again on every fill (~0.3 ms a tick)
        if (Number.isNaN(this.spXZ[2 * k]!)) {
          linkPoint(this.net, this.L, l, this.spS[k]!, lat, 0, this.pt);
          this.spXZ[2 * k] = this.pt[0]!;
          this.spXZ[2 * k + 1] = this.pt[2]!;
        }
        const x = this.spXZ[2 * k]!;
        const z = this.spXZ[2 * k + 1]!;
        if (!(seeding ? w.window.zone(x, z) !== 2 : w.window.hidden(x, z))) continue;
        if (want) {
          if (this.parked >= this.budget) continue;
          const kind = this.pickKind(k);
          // seeded parked cars dissolve in like the other seeding spawns (see window.ts)
          const s = w.agents.spawn(owner, kind, seeding ? FLAG_SOURCE : 0);
          if (s < 0) return;
          this.occupy(w, k, s, kind, l);
        } else {
          w.agents.despawn(this.vacate(k), false);
        }
      }
    }
  }

  /**
   * Spaces where a parked car would stand on a tram track are not used (the M6b soak: trams drove
   * through cars parked at the kerb of streets whose tracks lie beside the car lanes). `near` tells
   * whether a point is within a distance of a track. A car parked there now leaves (fading in view).
   * Returns how many spaces were taken out.
   */
  avoidTracks(w: SimWorld, near: (x: number, z: number, r: number) => boolean, r = TRACK_CLEAR_M): number {
    // the car's ends as well as its middle (a track turning away near one end)
    return this.takeOut(w, (x, z, h) => {
      const hx = Math.cos(h) * 2.2;
      const hz = Math.sin(h) * 2.2;
      return near(x, z, r) || near(x + hx, z + hz, r) || near(x - hx, z - hz, r); // prettier-ignore
    });
  }

  /** Spaces where `bad` holds for a car's middle and heading are not used from now on; how many. */
  takeOut(
    w: SimWorld | null,
    bad: (x: number, z: number, h: number, y: number, l: number) => boolean,
  ): number {
    let off = 0;
    for (let l = 0; l < this.L.n; l++) {
      const a = this.spStart[l]!;
      const b = this.spStart[l + 1]!;
      if (a === b) continue;
      const lat = this.kerbLat(l);
      for (let k = a; k < b; k++) {
        if (this.spSlot[k] === OFF) continue;
        linkPoint(this.net, this.L, l, this.spS[k]!, lat, 0, this.pt);
        const x = this.pt[0]!;
        const z = this.pt[2]!;
        if (!bad(x, z, this.pt[3]!, heightOf(this.pt), l)) continue;
        const slot = this.spSlot[k]!;
        if (slot >= 0 && w) w.agents.despawn(this.vacate(k), !w.window.hidden(x, z));
        this.spSlot[k] = OFF;
        off++;
      }
    }
    return off;
  }

  /** Every parked car is removed (the network is rebuilt). */
  clear(w: SimWorld): void {
    while (this.occN > 0) w.agents.despawn(this.vacate(this.occ[this.occN - 1]!), false);
  }

  /** Parked cars well outside the buffer are dropped (every tick, over the occupied list). */
  drop(w: SimWorld): void {
    for (let i = this.occN - 1; i >= 0; i--) {
      const k = this.occ[i]!;
      const slot = this.spSlot[k]!;
      const o = slot * 4;
      if (w.window.farOutside(w.agents.pos[o]!, w.agents.pos[o + 2]!))
        w.agents.despawn(this.vacate(k), false);
    }
  }

  /**
   * Cars leaving their space this tick (rate by hour): calls `launch` for each, which turns the car
   * into a moving vehicle with the same agent, or returns false when the lane has no room.
   */
  depart(w: SimWorld, h: number, dt: number, launch: (k: number, l: number, slot: number) => boolean): void {
    const p = (this.turnover(h) * dt) / 3600;
    for (let i = this.occN - 1; i >= 0; i--) {
      const k = this.occ[i]!;
      const until = this.spUntil[k]!;
      // a delivery leaves when its dwell is over (a few ticks later if its lane has no room)
      if (until > 0 ? this.t < until : p <= 0 || w.rng.next() >= p) continue;
      const l = this.linkOf(k);
      const slot = this.spSlot[k]!;
      if (launch(k, l, slot)) {
        this.vacate(k);
        this.departed++;
      }
    }
  }

  private pickKind(k: number): number {
    const r = this.spFrac[(k * 7 + 3) % this.spFrac.length]!;
    return r < 0.9 ? everydayCar(shuffle(r)) : KIND.van;
  }

  stats(): Record<string, number> {
    return {
      spaces: this.spaces,
      parked: this.parked,
      departed: this.departed,
      arrived: this.arrived,
      deliveries: this.deliveries,
      delivering: this.delivering,
    };
  }
}
