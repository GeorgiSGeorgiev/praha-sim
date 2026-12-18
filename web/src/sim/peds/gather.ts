// People at events (M6 Part 4): when a home catches fire its residents come out of the door and walk
// to a spot 60–100 m away, where they wait; once help is on site onlookers come and stand outside
// the closed street. When the fire is over they all fade out. Read from the event board once a second
// (events/board.ts), only for events near the camera; at most a dozen people per event, all estimates.
import { FLAG_SOURCE, STAGE, EVENT, type SimEvent } from '../protocol';
import type { PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import { nearestLink } from '../traffic/query';
import type { SimWorld } from '../world';
import { sampleArch } from './archetypes';
import type { Walkers } from './walkers';

export const ROLE = { none: 0, evacuee: 1, onlooker: 2 } as const;

/** Drawn evacuees at most (the event's people estimate can be far more). */
const MAX_EVACUEES = 10;
const ONLOOKERS = 6;
/** Evacuees wait this far from the building (m), onlookers this far from the scene. */
const EVAC_M: readonly [number, number] = [60, 100];
const LOOK_M: readonly [number, number] = [55, 75];
/** Onlookers come from this far away. */
const LOOK_FROM_M = 130;
const EVERY_TICKS = 10;

export interface GatherHost {
  readonly P: Walkers | null;
  readonly data: PedData | null;
  readonly links: Links | null;
  spawnAt(w: SimWorld, l: number, s: number, sign: number, off: number, flags: number, a: number): number;
  leave(w: SimWorld, i: number): void;
}

export class Gather {
  /** Event id → what has been done for it (bit 1 evacuated, bit 2 onlookers came). */
  private readonly done = new Map<number, number>();
  private readonly pt = new Float64Array(5);
  evacuees = 0;
  onlookers = 0;
  left = 0;

  tick(w: SimWorld, h: GatherHost, hour: number): void {
    if (w.tick % EVERY_TICKS !== 0 || (!w.events.size && !this.done.size)) return;
    const P = h.P;
    if (!P || !h.data || !h.links) return;
    for (const e of w.events.rows()) {
      if (e.kind !== EVENT.fire) continue;
      const bits = this.done.get(e.id) ?? 0;
      if (e.stage === STAGE.over) {
        if (bits !== 4) this.release(w, h, e.id);
        this.done.set(e.id, 4);
        continue;
      }
      if (w.window.farOutside(e.x, e.z)) continue;
      let b = bits;
      if (!(b & 1)) {
        this.evacuate(w, h, e, hour);
        b |= 1;
      }
      if (!(b & 2) && e.stage === STAGE.onSite) {
        this.gather(w, h, e, hour);
        b |= 2;
      }
      if (b !== bits) this.done.set(e.id, b);
    }
    // events gone from the board (repaired, or dropped): forget them
    for (const id of this.done.keys())
      if (!w.events.get(id)) {
        this.release(w, h, id);
        this.done.delete(id);
      }
  }

  private evacuate(w: SimWorld, h: GatherHost, e: SimEvent, hour: number): void {
    const n = Math.min(MAX_EVACUEES, e.people ?? 0);
    const d = h.data!;
    const L = h.links!;
    if (!n || !nearestLink(d.net, L, e.x, e.z, 50, this.pt)) return;
    const l = this.pt[0]!;
    const s = this.pt[1]!;
    for (let k = 0; k < n; k++) {
      const i = h.spawnAt(
        w,
        l,
        Math.max(0, Math.min(L.length[l]!, s + (k - n / 2) * 0.6)),
        1,
        0,
        FLAG_SOURCE,
        sampleArch(hour, w.rng.next()),
      );
      if (i < 0) return;
      if (!this.aim(w, h, i, e.x, e.z, EVAC_M)) {
        h.leave(w, i);
        continue;
      }
      P(h).role[i] = ROLE.evacuee;
      P(h).roleEv[i] = e.id;
      this.evacuees++;
    }
  }

  private gather(w: SimWorld, h: GatherHost, e: SimEvent, hour: number): void {
    const d = h.data!;
    const L = h.links!;
    for (let k = 0; k < ONLOOKERS; k++) {
      const a = w.rng.next() * Math.PI * 2;
      const fx = e.x + Math.cos(a) * LOOK_FROM_M;
      const fz = e.z + Math.sin(a) * LOOK_FROM_M;
      if (!nearestLink(d.net, L, fx, fz, 40, this.pt)) continue;
      const flags = w.window.hidden(fx, fz) ? 0 : FLAG_SOURCE;
      const i = h.spawnAt(
        w,
        this.pt[0]!,
        this.pt[1]!,
        1,
        w.rng.next() - 0.5,
        flags,
        sampleArch(hour, w.rng.next()),
      );
      if (i < 0) return;
      if (!this.aim(w, h, i, e.x, e.z, LOOK_M)) {
        h.leave(w, i);
        continue;
      }
      P(h).role[i] = ROLE.onlooker;
      P(h).roleEv[i] = e.id;
      this.onlookers++;
    }
  }

  /** Sends person i to a walkway point r[0]–r[1] m from (x, z); false without one. */
  private aim(
    w: SimWorld,
    h: GatherHost,
    i: number,
    x: number,
    z: number,
    r: readonly [number, number],
  ): boolean {
    const d = h.data!;
    const L = h.links!;
    const Pw = P(h);
    for (let t = 0; t < 10; t++) {
      const a = w.rng.next() * Math.PI * 2;
      const rr = r[0] + (r[1] - r[0]) * w.rng.next();
      const gx = x + Math.cos(a) * rr;
      const gz = z + Math.sin(a) * rr;
      if (!nearestLink(d.net, L, gx, gz, 45, this.pt)) continue;
      const l = this.pt[0]!;
      Pw.goalEdge[i] = l >> 1;
      Pw.goalS[i] = l & 1 ? L.length[l]! - this.pt[1]! : this.pt[1]!;
      Pw.goalSpot[i] = -1;
      Pw.goalX[i] = gx;
      Pw.goalZ[i] = gz;
      Pw.goals[i] = 0;
      Pw.next[i] = -1;
      return true;
    }
    return false;
  }

  /** The event is over: its people fade out. */
  private release(w: SimWorld, h: GatherHost, id: number): void {
    const Pw = h.P;
    if (!Pw) return;
    for (let i = 0; i < Pw.n; i++) {
      if (!Pw.alive[i] || !Pw.role[i] || Pw.roleEv[i] !== id) continue;
      h.leave(w, i);
      this.left++;
    }
  }
}

function P(h: GatherHost): Walkers {
  return h.P!;
}
