// People at events (M6 Part 4): when a building catches fire its people come out of the door (as the
// event counts them evacuated, over a few minutes: M6b) and walk to a spot 60–100 m away, where they wait; once help is on site onlookers come and stand outside
// the closed street. When the fire is over they all fade out. Read from the event board once a second
// (events/board.ts), only for events near the camera; at most a dozen people per event, all estimates.
// In a power outage, a police officer stands at each dark junction the police have reached.
import { FLAG_SOURCE, STAGE, EVENT, type SimEvent } from '../protocol';
import type { PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import { nearestLink } from '../traffic/query';
import type { SimWorld } from '../world';
import { sampleArch } from './archetypes';
import type { Walkers } from './walkers';

/** roleEv of the crew at barrier section k: CREW_ID − k (events have ids from 1). */
const CREW_ID = -1000;
/** Barrier crews: people per section worked on, this near its middle (m); people leaving home at a time. */
const CREW = 5;
const CREW_M: readonly [number, number] = [1, 12];
const LEAVERS = 24;
/** They leave homes this near the camera's view, for somewhere this far off (m). */
const LEAVE_NEAR_M = 260;
const LEAVE_M: readonly [number, number] = [120, 260];

export const ROLE = { none: 0, evacuee: 1, onlooker: 2, officer: 3, busker: 4 } as const;

/** Drawn evacuees at most (the event's people estimate can be far more: the card counts them all). */
const MAX_EVACUEES = 30;
const ONLOOKERS = 6;
/** Evacuees wait this far from the building (m), onlookers this far from the scene. */
const EVAC_M: readonly [number, number] = [60, 100];
const LOOK_M: readonly [number, number] = [55, 75];
/** Onlookers come from this far away. */
const LOOK_FROM_M = 130;
const EVERY_TICKS = 10;
/** A city event's crowd drawn at its venue (the real one is thousands), and spectators per route point. */
const CROWD_MAX = 40;
const CROWD_M: readonly [number, number] = [4, 45];
const SPECTATORS = 4;
const SPECTATE_M: readonly [number, number] = [6, 16];
/** An officer stands this far from the junction's centre (m), on the walkway at a corner. */
const OFFICER_M: readonly [number, number] = [6, 14];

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
  /** Fire event id → evacuees drawn so far. */
  private readonly drawn = new Map<number, number>();
  private readonly pt = new Float64Array(5);
  evacuees = 0;
  onlookers = 0;
  left = 0;
  officerCount = 0;
  /** Crews at the flood barriers and people who left home before a flood, so far. */
  crews = 0;
  leavers = 0;
  /** Barrier sections with a crew drawn (bits). */
  private crewed = 0;

  tick(w: SimWorld, h: GatherHost, hour: number): void {
    if (w.tick % EVERY_TICKS === 0 && h.P && h.data && h.links) this.flood(w, h, hour);
    if (w.tick % EVERY_TICKS !== 0 || (!w.events.size && !this.done.size)) return;
    const P = h.P;
    if (!P || !h.data || !h.links) return;
    for (const e of w.events.rows()) {
      if (e.kind === EVENT.outage) {
        this.officers(w, h, e, hour);
        continue;
      }
      if (e.def) continue; // (events/gatherings.ts: its people are only drawn)
      if (e.kind === EVENT.marathon || e.kind === EVENT.demonstration) {
        if (!this.done.has(e.id) && !w.window.farOutside(e.x, e.z)) {
          this.done.set(e.id, 1);
          this.crowd(w, h, e, hour);
        }
        continue;
      }
      if (e.kind !== EVENT.fire) continue;
      const bits = this.done.get(e.id) ?? 0;
      if (e.stage === STAGE.over) {
        if (bits !== 4) this.release(w, h, e.id);
        this.done.set(e.id, 4);
        continue;
      }
      if (w.window.farOutside(e.x, e.z)) continue;
      let b = bits;
      if (!(b & 1) && this.evacuate(w, h, e, hour)) b |= 1;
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
        this.drawn.delete(id);
      }
  }

  /** Before a flood: crews at the barrier sections being built or taken down, and people leaving home. */
  private flood(w: SimWorld, h: GatherHost, hour: number): void {
    const f = w.flood;
    const S = f.sections;
    if (S && (f.working.length || this.crewed)) {
      for (let k = 0; k < S.n; k++) {
        const bit = 1 << k;
        const here = f.working.includes(k) && !w.window.farOutside(S.x[k]!, S.z[k]!);
        if (!here && this.crewed & bit) {
          this.release(w, h, CREW_ID - k);
          this.crewed &= ~bit;
        } else if (here && !(this.crewed & bit)) {
          this.crewed |= bit;
          for (let c = 0; c < CREW; c++) this.crew(w, h, k, S.x[k]!, S.z[k]!, hour);
        }
      }
    }
    const homes = f.homes;
    if (!homes || !f.leaving.length) return;
    // a few at a time from homes near the view; they walk off as anybody else does
    const cx = w.window.camX;
    const cz = w.window.camZ;
    for (let t = 0, n = 0; t < LEAVERS && n < 3; t++) {
      const b = f.leaving[Math.floor(w.rng.next() * f.leaving.length)]!;
      const x = homes.x[b]!;
      const z = homes.z[b]!;
      if (Math.hypot(x - cx, z - cz) > LEAVE_NEAR_M || w.window.farOutside(x, z)) continue;
      if (!nearestLink(h.data!.net, h.links!, x, z, 40, this.pt)) continue;
      const flags = w.window.hidden(x, z) ? 0 : FLAG_SOURCE;
      const off = w.rng.next() - 0.5;
      const i = h.spawnAt(w, this.pt[0]!, this.pt[1]!, 1, off, flags, sampleArch(hour, w.rng.next()));
      if (i < 0) return;
      n++;
      if (this.aim(w, h, i, x, z, LEAVE_M)) this.leavers++;
      else h.leave(w, i);
    }
  }

  private crew(w: SimWorld, h: GatherHost, k: number, x: number, z: number, hour: number): void {
    if (!nearestLink(h.data!.net, h.links!, x, z, 40, this.pt)) return;
    const flags = w.window.hidden(x, z) ? 0 : FLAG_SOURCE;
    const off = w.rng.next() - 0.5;
    const i = h.spawnAt(w, this.pt[0]!, this.pt[1]!, 1, off, flags, sampleArch(hour, w.rng.next()));
    if (i < 0) return;
    if (!this.aim(w, h, i, x, z, CREW_M)) {
      h.leave(w, i);
      return;
    }
    P(h).role[i] = ROLE.officer;
    P(h).roleEv[i] = CREW_ID - k;
    this.crews++;
  }

  /** Draws the people out so far (their share of the event's evacuated); true once all are drawn. */
  private evacuate(w: SimWorld, h: GatherHost, e: SimEvent, hour: number): boolean {
    const people = e.people ?? 0;
    const n = Math.min(MAX_EVACUEES, people);
    const d = h.data!;
    const L = h.links!;
    if (!n || !nearestLink(d.net, L, e.x, e.z, 50, this.pt)) return true;
    const l = this.pt[0]!;
    const s = this.pt[1]!;
    const k0 = this.drawn.get(e.id) ?? 0;
    const want = e.evacuated === undefined ? n : Math.min(n, Math.round((n * e.evacuated) / people));
    if (want > k0) this.drawn.set(e.id, want);
    for (let k = k0; k < want; k++) {
      const i = h.spawnAt(
        w,
        l,
        Math.max(0, Math.min(L.length[l]!, s + (k - n / 2) * 0.35)),
        1,
        0,
        FLAG_SOURCE,
        sampleArch(hour, w.rng.next()),
      );
      if (i < 0) return false;
      if (!this.aim(w, h, i, e.x, e.z, EVAC_M)) {
        h.leave(w, i);
        continue;
      }
      P(h).role[i] = ROLE.evacuee;
      P(h).roleEv[i] = e.id;
      this.evacuees++;
    }
    return want >= n;
  }

  /** Outage items: [r, junctions, left s, then x, z, on site per officer]; one person per officer there. */
  private officers(w: SimWorld, h: GatherHost, e: SimEvent, hour: number): void {
    const bits = this.done.get(e.id) ?? 0;
    let b = bits;
    for (let k = 0; 3 + 3 * k + 2 < e.items.length && k < 8; k++) {
      const bit = 8 << k;
      if (b & bit || !e.items[3 + 3 * k + 2]) continue;
      const x = e.items[3 + 3 * k]!;
      const z = e.items[3 + 3 * k + 1]!;
      if (w.window.farOutside(x, z)) continue;
      b |= bit;
      if (!nearestLink(h.data!.net, h.links!, x, z, 30, this.pt)) continue;
      const flags = w.window.hidden(x, z) ? 0 : FLAG_SOURCE;
      const i = h.spawnAt(w, this.pt[0]!, this.pt[1]!, 1, 0, flags, sampleArch(hour, w.rng.next()));
      if (i < 0) continue;
      if (!this.aim(w, h, i, x, z, OFFICER_M)) {
        h.leave(w, i);
        continue;
      }
      P(h).role[i] = ROLE.officer;
      P(h).roleEv[i] = e.id;
      this.officerCount++;
    }
    if (b !== bits) this.done.set(e.id, b);
  }

  /**
   * A city event's crowd: people standing round the venue, and spectators at the route points in its
   * items (after the seconds left: x, z pairs). They come from nearby, as onlookers do.
   */
  private crowd(w: SimWorld, h: GatherHost, e: SimEvent, hour: number): void {
    const n = Math.min(CROWD_MAX, e.people ?? 0);
    for (let k = 0; k < n; k++) this.joinAt(w, h, e, e.x, e.z, CROWD_M, hour);
    for (let p = 1; p + 1 < e.items.length; p += 2)
      for (let k = 0; k < SPECTATORS; k++)
        this.joinAt(w, h, e, e.items[p]!, e.items[p + 1]!, SPECTATE_M, hour);
  }

  private joinAt(
    w: SimWorld,
    h: GatherHost,
    e: SimEvent,
    x: number,
    z: number,
    r: readonly [number, number],
    hour: number,
  ): void {
    const a = w.rng.next() * Math.PI * 2;
    const fx = x + Math.cos(a) * (r[1] + 40);
    const fz = z + Math.sin(a) * (r[1] + 40);
    if (!nearestLink(h.data!.net, h.links!, fx, fz, 40, this.pt)) return;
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
    if (!this.aim(w, h, i, x, z, r)) {
      h.leave(w, i);
      return;
    }
    P(h).role[i] = ROLE.onlooker;
    P(h).roleEv[i] = e.id;
    this.onlookers++;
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
