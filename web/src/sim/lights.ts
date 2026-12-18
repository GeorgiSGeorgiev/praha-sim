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
import { LANE_W } from './traffic/links';
import { AMBER, GREEN } from './traffic/signals';
import type { SimSystem, SimWorld } from './world';

const CAR = 0;
const TRAM = 1;
const PED = 2;
/** Poles stand this far beyond the kerb line (m); tram heads this far right of the track's middle. */
const KERB_OUT_M = 0.6;
const TRAM_SIDE_M = 2.2;
/** Stop lines of several routes on one track within this far are one head (m). */
const TRAM_SAME_M = 4;
/** Aspects are refreshed, and heads spawned or removed, every this many ticks. */
const EVERY = 5;

export class LightsSystem implements SimSystem {
  readonly name = 'lights';
  private owner = 0;
  private built = false;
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
    const sig = w.signals;
    const net = this.traffic.net;
    const L = this.traffic.links;
    if (!sig || !net || !L) return false;
    const xs: number[] = [];
    const zs: number[] = [];
    const hs: number[] = [];
    const ys: number[] = [];
    const ts: number[] = [];
    const rs: number[] = [];
    const d = new Float64Array(2);
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l] || sig.group[l] === 255) continue;
      linkDir(net, l, true, d);
      const node = L.to[l]!;
      const lanes = L.lanes[l]! + (L.valid[l ^ 1] ? L.lanes[l ^ 1]! : 0);
      const kerb = (lanes * LANE_W) / 2 + KERB_OUT_M;
      // right of travel (x east, z south) is (−dz, dx); the head faces the oncoming vehicles
      const px = net.nodeX[node]! - d[1]! * kerb;
      const pz = net.nodeZ[node]! + d[0]! * kerb;
      const face = Math.atan2(-d[1]!, -d[0]!);
      // a stop line on a deck (a bridgehead junction): the head stands on the deck, not on the ground
      // under it (user 2026-12-07); the edge's vertex at the node carries the deck height
      const e = l >> 1;
      const y = net.vy[l & 1 ? net.vertStart[e]! : net.vertStart[e + 1]! - 1]!;
      xs.push(px);
      ys.push(y);
      zs.push(pz);
      hs.push(face);
      ts.push(CAR);
      rs.push(l);
    }
    // tram heads at the trams' own stop lines (transit/rail-signals.ts), one per track and direction
    const rail = this.transit.rail;
    if (this.transit.data !== null && (!rail || rail.sig !== sig)) return false; // laid next transit tick
    if (rail) {
      // heads so far by grid cell of TRAM_SAME_M (a stop line of every route on a track: one head)
      const cells = new Map<number, number[]>();
      const key = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);
      for (let i = 0; i < rail.x.length; i++) {
        const ux = rail.dx[i]!;
        const uz = rail.dz[i]!;
        const px = rail.x[i]! - uz * TRAM_SIDE_M;
        const pz = rail.z[i]! + ux * TRAM_SIDE_M;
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
        // at each kerb, facing the people about to cross
        xs.push(pn.vx[v0]!, pn.vx[v1]!);
        zs.push(pn.vz[v0]!, pn.vz[v1]!);
        hs.push(Math.atan2(-dz, -dx), Math.atan2(dz, dx));
        ys.push(pn.vy[v0]!, pn.vy[v1]!);
        ts.push(PED, PED);
        rs.push(e, e);
      }
    else if (!xsig && this.peds.data) return false; // the crossings come with the next pedestrian tick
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

  private aspect(w: SimWorld, i: number): number {
    const r = this.ref[i]!;
    if (this.type[i] === PED) {
      const x = this.peds.xsig!;
      return x.dark(r) ? KIND.sigPedDark : x.walk(r) ? KIND.sigPedGreen : KIND.sigPedRed;
    }
    if (this.type[i] === TRAM) return this.transit.rail!.go(r) ? KIND.sigTramGo : KIND.sigTramStop;
    const sig = w.signals!;
    if (sig.unpowered && !sig.on(this.traffic.links!, r)) return KIND.sigCarDark;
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
      if (w.tick % EVERY !== 0) return;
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
    return { heads: this.n, live };
  }
}
