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
import { AMBER, GREEN } from './traffic/signals';
import { TURN_LEFT, TURN_RIGHT } from './traffic/junctions';
import { CAR, LEFT, PED, placeHeads, TRAM } from './light-heads';
import { SweptPaths } from './swept';
import type { SimSystem, SimWorld } from './world';

/** Bodies laid per build call while the heads wait for their places (swept.ts). */
const BODIES_PER_BUILD = 10000;
/** Aspects are refreshed, and heads spawned or removed, every this many ticks. */
const EVERY = 5;
/** Half as thick as a post is what nobody walks through (m). */
const POST_R = 0.06;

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
  /** The posts are in the way of people (peds/solids.ts, which loads by itself). */
  private solid = false;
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
    const h = placeHeads({
      net,
      L,
      J: this.traffic.junctionData,
      sig,
      rail,
      xsig: this.peds.xsig,
      peds: this.peds.data,
      swept,
    });
    this.skippedBy.splice(0, 3, ...h.skipped);
    this.skipped = h.skipped[0] + h.skipped[1] + h.skipped[2];
    this.n = h.x.length;
    this.x = Float32Array.from(h.x);
    this.z = Float32Array.from(h.z);
    this.h = Float32Array.from(h.h);
    this.y = Float32Array.from(h.y);
    this.type = Uint8Array.from(h.type);
    this.ref = Int32Array.from(h.ref);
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
    const dark = sig.unpowered > 0 && !sig.on(this.traffic.links!, r);
    if (this.type[i] !== CAR) {
      const left = this.type[i] === LEFT;
      const k = left ? KIND.sigLeftRed : KIND.sigRightRed; // … amber, green, dark follow it
      if (dark) return k + 3;
      const a = sig.state(r, sig.t, left ? TURN_LEFT : TURN_RIGHT);
      return a === GREEN ? k + 2 : a === AMBER ? k + 1 : k;
    }
    if (dark) return KIND.sigCarDark;
    const st = sig.state(r, sig.t);
    return st === GREEN ? KIND.sigCarGreen : st === AMBER ? KIND.sigCarAmber : KIND.sigCarRed;
  }

  laidOut(): boolean {
    return this.built && (this.solid || !this.peds.solids);
  }

  /** The heads are numbered anew when the region grows: each keeps its agent by where it stands. */
  regrow(w: SimWorld): () => void {
    const key = (i: number): string => `${this.type[i]} ${this.x[i]!.toFixed(1)} ${this.z[i]!.toFixed(1)}`;
    const had = new Map<string, number>();
    for (let i = 0; i < this.n; i++) if (this.slot[i]! >= 0) had.set(key(i), this.slot[i]!);
    return () => {
      for (let i = 0; i < this.n; i++) {
        const k = key(i);
        this.slot[i] = had.get(k) ?? -1;
        had.delete(k);
      }
      for (const s of had.values()) w.agents.despawn(s, true);
      // (the posts of the new ones)
      this.solid = false;
    };
  }

  tick(w: SimWorld): void {
    if (this.built && this.rev !== w.netRev) {
      // the road network was rebuilt (editor): heads are placed again on the new links
      for (let i = 0; i < this.n; i++) if (this.slot[i]! >= 0) w.agents.despawn(this.slot[i]!, false);
      this.n = 0;
      this.built = this.solid = false;
    }
    if (!this.built) {
      if (w.tick % EVERY !== 0 && !this.swept) return;
      this.built = this.build(w);
      this.rev = w.netRev;
      if (!this.built) return;
    }
    if (w.tick % EVERY !== 0) return;
    if (!this.solid && this.peds.solids) {
      this.peds.solids.setPosts(this.x, this.z, this.y, POST_R);
      this.solid = true;
    }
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
