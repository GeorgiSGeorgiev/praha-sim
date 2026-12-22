// Signal heads drawn where the lights stand (user 2026-12-03): one per signalled approach on its right
// kerb (OSM traffic_signals nodes, at the approach's stop line, or the junction's light for an arm
// without one), a tram head beside the track at each tram stop line (transit/rail-signals.ts), and a pedestrian head at each end of a signalled crossing. Each head is
// a static agent whose kind is its aspect (sim/kinds.ts); it changes kind when the phase changes. Heads
// exist inside the simulation window only. Phases: traffic/signals.ts, peds/crossing-signals.ts.
import { KIND } from './kinds';
import { FLAG_DRAPE, FLAG_SOURCE } from './protocol';
import { ZONE_OUTSIDE } from './lod-window';
import type { PedSystem } from './peds';
import type { TrafficSystem } from './traffic';
import type { TransitSystem } from './transit';
import { linkDir } from './traffic/junctions';
import { linkPoint } from './traffic/links';
import { inCarriageway, rightKerb, stepNear, stepOff } from './traffic/carriageway';
import { AMBER, GREEN } from './traffic/signals';
import { ARROW_L, ARROW_R } from './traffic/movements';
import { TURN_LEFT, TURN_RIGHT } from './traffic/junctions';
import { SWEPT_ALL, SWEPT_CAR, SWEPT_TRANSIT, SweptPaths } from './swept';
import type { SimSystem, SimWorld } from './world';

const CAR = 0;
const TRAM = 1;
const PED = 2;
/** Heads with an arrow, on the pole of the main head: the movement has a lane and a light of its own. */
const LEFT = 3;
const RIGHT = 4;
/** Poles stand this far beyond the kerb line (m); tram heads this far right of the track's middle. */
const KERB_OUT_M = 0.6;
const TRAM_SIDE_M = 2.2;
/** A car pole is moved up to this far back from the stop line to stand off every carriageway (m). */
const POLE_BACK_M = 8;
/** … and up to this far further out from the kerb, off the bodies turning over the corner (m). */
const POLE_OUT_M = 3;
/** Tram and pedestrian heads move up to this far sideways / outwards to the same end (m). */
const TRAM_OFF_M = 10;
const PED_OFF_M = 6;
/** … and where there is no place that way either, the nearest free one within this (m; an island, a corner). */
const NEAR_M = 14;
/** A pole keeps this far from any carriageway's edge (m). */
const POLE_MARGIN_M = 0.3;
/** … and this far from any body passing (the pole's own half width and a little air, m). */
const BODY_MARGIN_M = 0.35;
/** Off every body; where there is no such place, a lorry's tail may cut the corner over the pole. */
const TIERS = [SWEPT_ALL, SWEPT_TRANSIT | SWEPT_CAR];
/** Stop lines of several routes on one track within this far are one head (m). */
const TRAM_SAME_M = 4;
/** Bodies laid per build call while the heads wait for their places (swept.ts). */
const BODIES_PER_BUILD = 10000;
/** Aspects are refreshed, and heads spawned or removed, every this many ticks. */
const EVERY = 5;

export class LightsSystem implements SimSystem {
  readonly name = 'lights';
  private owner = 0;
  /** Heads not drawn: no place off every carriageway near their stop line (tools). */
  skipped = 0;
  /** … by type: car, tram, pedestrian. */
  readonly skippedBy = [0, 0, 0];
  private built = false;
  private swept: SweptPaths | null = null;
  private sweptFor: object | null = null;
  private rev = 0;
  private n = 0;
  private x = new Float32Array(0);
  private z = new Float32Array(0);
  private h = new Float32Array(0);
  /** Height of a head on a deck (m), NaN on the ground (draped). */
  private y = new Float32Array(0);
  private type = new Uint8Array(0);
  /** Car and tram heads: the link they face; pedestrian heads: the crossing edge. */
  private ref = new Int32Array(0);
  private slot = new Int32Array(0);

  constructor(
    private readonly traffic: TrafficSystem,
    private readonly peds: PedSystem,
    private readonly transit: TransitSystem,
  ) {}

  init(_w: SimWorld, owner: number): void {
    this.owner = owner;
  }

  private build(w: SimWorld): boolean {
    this.skipped = 0;
    this.skippedBy.fill(0);
    const sig = w.signals;
    const net = this.traffic.net;
    const L = this.traffic.links;
    const path = this.traffic.path;
    if (!sig || !net || !L || !path) return false;
    const rail = this.transit.rail;
    if (this.transit.data !== null && (!rail || rail.sig !== sig)) return false; // laid next transit tick
    if (!this.peds.xsig && this.peds.data) return false; // the crossings come with the next pedestrian tick
    // where bodies pass, laid over some ticks first
    if (this.sweptFor !== L) {
      this.swept = new SweptPaths(sig);
      this.sweptFor = L;
    }
    const swept = this.swept!;
    if (!swept.build(BODIES_PER_BUILD, this.transit.data, L, path, net.nodeX, net.nodeZ)) return false;
    this.swept = null;
    this.sweptFor = null;
    let bits = SWEPT_ALL;
    const free = (x: number, z: number): boolean =>
      !inCarriageway(net, L, x, z, POLE_MARGIN_M) && !swept.hit(x, z, BODY_MARGIN_M, bits);
    /** at[] moved off along (ux, uz): clear of every body if it can be, else of all but lorries. */
    const off = (ux: number, uz: number, maxM: number): boolean => {
      for (bits of TIERS) if (stepOff(free, at, ux, uz, maxM)) return true;
      return false;
    };
    const near = (): boolean => {
      for (bits of TIERS) if (stepNear(free, at, NEAR_M)) return true;
      return false;
    };
    const xs: number[] = [];
    const zs: number[] = [];
    const hs: number[] = [];
    const ys: number[] = [];
    const ts: number[] = [];
    const rs: number[] = [];
    const d = new Float64Array(2);
    const pt = new Float64Array(5);
    const at = new Float64Array(2);
    const J = this.traffic.junctionData;
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l] || sig.group[l] === 255) continue;
      // at the stop line (before the junction box), on the right kerb of its own carriageway: a pole
      // at the node itself stood in the crossing street (user 2026-12-18); still on a carriageway
      // (a slip lane, the other road's bell mouth): stepped further back along the approach, or none
      const len = L.length[l]!;
      const s0 = Math.max(0, len - (J ? J.stopBack[l]! : 1) - 1);
      const kerb = rightKerb(L, l) + KERB_OUT_M;
      let placed = false;
      for (bits of TIERS) {
        for (let back = 0; back <= POLE_BACK_M && !placed; back += 1) {
          const s = Math.max(0, s0 - back);
          for (let out = 0; out <= POLE_OUT_M && !placed; out += 1) {
            linkPoint(net, L, l, s, kerb + out, 0, pt);
            at[0] = pt[0]!;
            at[1] = pt[2]!;
            placed = free(at[0]!, at[1]!);
          }
          if (s === 0) break;
        }
        if (placed) break;
      }
      if (!placed) {
        linkPoint(net, L, l, s0, kerb, 0, pt);
        at[0] = pt[0]!;
        at[1] = pt[2]!;
        placed = near();
      }
      if (!placed) {
        this.skip(CAR);
        continue;
      }
      linkDir(net, l, true, d);
      const face = Math.atan2(-d[1]!, -d[0]!);
      // a stop line on a deck (a bridgehead junction): the head stands on the deck, not on the ground
      // under it (user 2026-12-07): the link's height there, NaN where it drapes
      for (const type of [CAR, LEFT, RIGHT]) {
        if (type !== CAR && !(sig.own[l]! & (type === LEFT ? ARROW_L : ARROW_R))) continue;
        xs.push(at[0]!);
        ys.push(pt[1]!);
        zs.push(at[1]!);
        hs.push(face);
        ts.push(type);
        rs.push(l);
      }
    }
    // tram heads at the trams' own stop lines (transit/rail-signals.ts), one per track and direction
    if (rail) {
      // heads so far by grid cell of TRAM_SAME_M (a stop line of every route on a track: one head)
      const cells = new Map<number, number[]>();
      const key = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);
      for (let i = 0; i < rail.x.length; i++) {
        const ux = rail.dx[i]!;
        const uz = rail.dz[i]!;
        // beside the track, then further right until off every carriageway (a track in the street
        // has car lanes beside it: a head 2.2 m off the rails stood in one)
        at[0] = rail.x[i]! - uz * TRAM_SIDE_M;
        at[1] = rail.z[i]! + ux * TRAM_SIDE_M;
        if (!off(-uz, ux, TRAM_OFF_M)) {
          // no place on the right: on the left of the track
          at[0] = rail.x[i]! + uz * TRAM_SIDE_M;
          at[1] = rail.z[i]! - ux * TRAM_SIDE_M;
          if (!off(uz, -ux, TRAM_OFF_M) && !near()) {
            this.skip(TRAM);
            continue;
          }
        }
        const px = at[0];
        const pz = at[1];
        const face = Math.atan2(-uz, -ux);
        const c = Math.floor(px / TRAM_SAME_M);
        const r = Math.floor(pz / TRAM_SAME_M);
        let dup = false;
        for (let dc = -1; dc <= 1 && !dup; dc++)
          for (let dr = -1; dr <= 1 && !dup; dr++)
            for (const j of cells.get(key(c + dc, r + dr)) ?? [])
              if (Math.hypot(xs[j]! - px, zs[j]! - pz) < TRAM_SAME_M && Math.cos(hs[j]! - face) > 0.85)
                dup = true;
        if (dup) continue;
        const k = key(c, r);
        const list = cells.get(k) ?? [];
        list.push(xs.length);
        cells.set(k, list);
        xs.push(px);
        zs.push(pz);
        hs.push(face);
        ys.push(NaN);
        ts.push(TRAM);
        rs.push(i);
      }
    }
    const xsig = this.peds.xsig;
    const pn = this.peds.data?.net;
    if (xsig && pn)
      for (const e of xsig.list) {
        const v0 = pn.vertStart[e]!;
        const v1 = pn.vertStart[e + 1]! - 1;
        const dx = pn.vx[v1]! - pn.vx[v0]!;
        const dz = pn.vz[v1]! - pn.vz[v0]!;
        // at each kerb, facing the people about to cross, stepped back onto the pavement if the
        // crossing's end lies on a carriageway
        const len = Math.hypot(dx, dz) || 1;
        for (let end = 0; end < 2; end++) {
          const v = end ? v1 : v0;
          const sgn = end ? 1 : -1;
          at[0] = pn.vx[v]!;
          at[1] = pn.vz[v]!;
          if (!off((sgn * dx) / len, (sgn * dz) / len, PED_OFF_M) && !near()) {
            this.skip(PED);
            continue;
          }
          xs.push(at[0]);
          zs.push(at[1]);
          hs.push(end ? Math.atan2(dz, dx) : Math.atan2(-dz, -dx));
          ys.push(pn.vy[v]!);
          ts.push(PED);
          rs.push(e);
        }
      }
    this.n = xs.length;
    this.x = Float32Array.from(xs);
    this.z = Float32Array.from(zs);
    this.h = Float32Array.from(hs);
    this.y = Float32Array.from(ys);
    this.type = Uint8Array.from(ts);
    this.ref = Int32Array.from(rs);
    this.slot = new Int32Array(this.n).fill(-1);
    return true;
  }

  private skip(type: number): void {
    this.skipped++;
    this.skippedBy[type]!++;
  }

  private aspect(w: SimWorld, i: number): number {
    const r = this.ref[i]!;
    if (this.type[i] === PED) {
      const x = this.peds.xsig!;
      return x.dark(r) ? KIND.sigPedDark : x.walk(r) ? KIND.sigPedGreen : KIND.sigPedRed;
    }
    if (this.type[i] === TRAM) return this.transit.rail!.go(r) ? KIND.sigTramGo : KIND.sigTramStop;
    const sig = w.signals!;
    const dark = sig.unpowered > 0 && !sig.on(this.traffic.links!, r);
    if (this.type[i] !== CAR) {
      const left = this.type[i] === LEFT;
      const k = left ? KIND.sigLeftRed : KIND.sigRightRed; // … amber, green, dark follow it
      if (dark) return k + 3;
      const a = sig.state(this.traffic.links!, r, sig.t, left ? TURN_LEFT : TURN_RIGHT);
      return a === GREEN ? k + 2 : a === AMBER ? k + 1 : k;
    }
    if (dark) return KIND.sigCarDark;
    const st = sig.state(this.traffic.links!, r, sig.t);
    return st === GREEN ? KIND.sigCarGreen : st === AMBER ? KIND.sigCarAmber : KIND.sigCarRed;
  }

  tick(w: SimWorld): void {
    if (this.built && this.rev !== w.netRev) {
      // the road network was rebuilt (editor): heads are placed again on the new links
      for (let i = 0; i < this.n; i++) if (this.slot[i]! >= 0) w.agents.despawn(this.slot[i]!, false);
      this.n = 0;
      this.built = false;
    }
    if (!this.built) {
      if (w.tick % EVERY !== 0 && !this.swept) return;
      this.built = this.build(w);
      this.rev = w.netRev;
      if (!this.built) return;
    }
    if (w.tick % EVERY !== 0) return;
    const A = w.agents;
    for (let i = 0; i < this.n; i++) {
      const inside = w.window.zone(this.x[i]!, this.z[i]!) !== ZONE_OUTSIDE;
      let s = this.slot[i]!;
      if (!inside) {
        if (s >= 0) A.despawn(s, false);
        this.slot[i] = -1;
        continue;
      }
      const k = this.aspect(w, i);
      if (s < 0) {
        const y = this.y[i]!;
        const deck = Number.isFinite(y);
        // a head appearing in view (the first build, after the tram stop lines are laid) dissolves in
        const fade = w.window.hidden(this.x[i]!, this.z[i]!) ? 0 : FLAG_SOURCE;
        s = A.spawn(this.owner, k, (deck ? 0 : FLAG_DRAPE) | fade);
        if (s < 0) continue;
        this.slot[i] = s;
        A.set(s, this.x[i]!, deck ? y : 0, this.z[i]!, this.h[i]!);
      } else A.kind[s] = k;
    }
  }

  /** Debug: heads as [type, x, z, heading, slot, zone]. */
  query(w: SimWorld): number[][] {
    const out: number[][] = [];
    for (let i = 0; i < this.n; i++)
      out.push([
        this.type[i]!,
        this.x[i]!,
        this.z[i]!,
        this.h[i]!,
        this.slot[i]!,
        w.window.zone(this.x[i]!, this.z[i]!),
      ]);
    return out;
  }

  stats(): Record<string, number> {
    let live = 0;
    for (let i = 0; i < this.n; i++) if (this.slot[i]! >= 0) live++;
    return {
      heads: this.n,
      live,
      skipped: this.skipped,
      skippedCar: this.skippedBy[0]!,
      skippedTram: this.skippedBy[1]!,
      skippedPed: this.skippedBy[2]!,
    };
  }
}
