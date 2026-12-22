// The lorry that brings the panels of a flood barrier section (M6b open list: only crews were drawn): it
// stands half on the pavement at the kerb nearest the section while the crew builds it or takes it down,
// and is gone with them. A static agent, so traffic drives past it as past a parked car; it takes a
// place clear of parked cars and poles. One per section worked on, near the view only.
import { KIND, isPedKind, laneLength } from '../kinds';
import { ZONE_OUTSIDE } from '../lod-window';
import { FLAG_DRAPE, FLAG_PARKED, FLAG_SOURCE } from '../protocol';
import type { TrafficSystem } from '../traffic';
import { rightKerb } from '../traffic/carriageway';
import { linkPoint } from '../traffic/links';
import { nearestLink } from '../traffic/query';
import type { SimSystem, SimWorld } from '../world';

const EVERY = 10;
/** The street is at most this far from the section's middle (m). */
const NEAR_M = 60;
/** The lorry's middle beyond the kerb line (m): its lane side stays off the lane. */
const KERB_M = 1.4;
/** Places tried along the street, either way, this far apart (m), clear of other bodies by CLEAR_M. */
const STEP_M = 6;
const TRIES = 9;
const CLEAR_M = 7;

export class BarrierTrucks implements SimSystem {
  readonly name = 'barrier-trucks';
  private owner = 0;
  /** Per section: the lorry's agent slot. */
  private readonly slots = new Map<number, number>();
  private readonly pt = new Float64Array(5);
  /** Lorries that came, so far (stats). */
  came = 0;

  constructor(private readonly traffic: TrafficSystem) {}

  init(_w: SimWorld, owner: number): void {
    this.owner = owner;
  }

  tick(w: SimWorld): void {
    if (w.tick % EVERY !== 0) return;
    const f = w.flood;
    const S = f.sections;
    if (!S || (!f.working.length && !this.slots.size)) return;
    for (const [k, slot] of this.slots) {
      const x = w.agents.pos[slot * 4]!;
      const z = w.agents.pos[slot * 4 + 2]!;
      if (f.working.includes(k) && w.window.zone(x, z) !== ZONE_OUTSIDE) continue;
      w.agents.despawn(slot, !w.window.hidden(x, z));
      this.slots.delete(k);
    }
    for (const k of f.working) if (!this.slots.has(k)) this.come(w, k, S.x[k]!, S.z[k]!);
  }

  private come(w: SimWorld, k: number, x: number, z: number): void {
    const { net, links: L } = this.traffic;
    if (!net || !L || w.window.zone(x, z) === ZONE_OUTSIDE) return;
    const pt = this.pt;
    if (!nearestLink(net, L, x, z, NEAR_M, pt)) return;
    const l = pt[0]!;
    const s0 = pt[1]!;
    const half = laneLength(KIND.truck) / 2;
    for (let t = 0; t < TRIES; t++) {
      const s = s0 + (t & 1 ? 1 : -1) * Math.ceil(t / 2) * STEP_M;
      if (s < half + 2 || s > L.length[l]! - half - 2) continue;
      linkPoint(net, L, l, s, rightKerb(L, l) + KERB_M, 0, pt);
      const px = pt[0]!;
      const pz = pt[2]!;
      const deck = Number.isFinite(pt[1]!);
      if (w.window.zone(px, pz) === ZONE_OUTSIDE || !this.clear(w, px, pz)) continue;
      const fade = w.window.hidden(px, pz) ? 0 : FLAG_SOURCE;
      const slot = w.agents.spawn(this.owner, KIND.truck, FLAG_PARKED | (deck ? 0 : FLAG_DRAPE) | fade);
      if (slot < 0) return;
      w.agents.set(slot, px, deck ? pt[1]! : 0, pz, pt[3]!);
      this.slots.set(k, slot);
      this.came++;
      return;
    }
  }

  /** No vehicle, pole or parked car there (people walk round it). */
  private clear(w: SimWorld, x: number, z: number): boolean {
    const A = w.agents;
    for (let s = 0; s < A.count; s++) {
      if (!A.owner[s] || isPedKind(A.kind[s]!)) continue;
      if (Math.hypot(A.pos[s * 4]! - x, A.pos[s * 4 + 2]! - z) < CLEAR_M) return false;
    }
    return true;
  }

  /** Tools: the lorries that stand now, [section, x, z]. */
  query(w: SimWorld): number[][] {
    return [...this.slots].map(([k, s]) => [k, w.agents.pos[s * 4]!, w.agents.pos[s * 4 + 2]!]);
  }

  stats(): Record<string, number> {
    return { trucks: this.slots.size, came: this.came };
  }
}
