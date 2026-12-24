// Where each person is drawn (split out of index.ts): their place across the walkway, off the tram tracks
// and out of a vehicle's way, and the rows the tools read.
import { FLAG_DRAPE, FLAG_SOURCE, FLAG_UNDERGROUND, POSE_SHIFT } from '../protocol';
import { LEVEL_GROUND, LEVEL_UNDER } from '../agents';
import { EDGE_TUNNEL } from '../data/network';
import { WALK } from '../data/peds';
import { heightOf, linkPoint } from '../traffic/links';
import type { SimWorld } from '../world';
import { bodyOf, follow } from './walkers';
import type { Passing } from './passing';
import { makeRoom, shared } from './make-room';
import { stepBack } from './step-back';
import { keepOut } from './bodies';
import { APPROACH_M, zebraLat } from './crossing-wait';
import { ARCH, ARCH_COUNT, POSE } from './archetypes';
import { PedPopulate } from './populate';
import { BLOCK_MAX_S, BLOCK_TICKS } from './state';

/** People walking along a track keep this far from its middle (m). */
const BESIDE_TRACK_M = 1.9;
/** Ticks between two looks for a track under a person's path (a power of two). */
const TRACK_TICKS = 4;
/** Held off a wall this long (s) with no way round, a person leaves, fading. */
const STUCK_S = 12;
/** Held off this long (s) they keep to the middle of the walkway: it is always free. */
const HELD_S = 0.7;
/** Standing in a vehicle's way this long (s) one steps aside. */
const ASK_S = 1.5;

/** People hidden in the buffer are looked at every this many ticks (a power of two). */
export const hiddenRate = (w: SimWorld): number => (w.dt <= 0.115 ? 4 : 2);

export class PedPlacing extends PedPopulate {
  /** A path drawn along the rails: people walk beside them (looked at only with a tram around). */
  protected offTrack(w: SimWorld, i: number, pt: Float64Array): void {
    const P = this.P!;
    // the tracks are searched every TRACK_TICKS ticks (0.5 m of walking), the shift holds in between
    // (a person placed for the first time is looked at right away)
    if (!P.placed[i] || ((i + w.tick) & (TRACK_TICKS - 1)) === 0 || P.far[i]) {
      P.trackX[i] = 0;
      P.trackZ[i] = 0;
      const beside = w.signals?.besideTrack;
      if (
        beside &&
        w.agents.level[P.slot[i]!] === LEVEL_GROUND &&
        w.obstacles.transitAround(pt[0]!, pt[2]!) &&
        beside(pt[0]!, pt[2]!, pt[3]!, BESIDE_TRACK_M, this.shift)
      ) {
        P.trackX[i] = this.shift[0]!;
        P.trackZ[i] = this.shift[1]!;
      }
    }
    pt[0] = pt[0]! + P.trackX[i]!;
    pt[2] = pt[2]! + P.trackZ[i]!;
  }
  protected readonly shift = new Float64Array(2);

  /** Agent positions; people far outside, or done and hidden, leave silently. */
  protected place(w: SimWorld): void {
    const P = this.P!;
    const L = this.links!;
    const d = this.data!;
    const pt = this.pt;
    // hidden in the buffer: every 4th tick at 1× (every other one faster) with that many times the
    // step (the guard band and the predicted view clear the flag before anyone can see it)
    const rate = hiddenRate(w);
    const rm = rate - 1;
    const odd = w.tick & rm;
    this.passing?.sort(P);
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const half = P.far[i]!;
      if (half && (i & rm) !== odd) continue;
      // standing where they are drawn and nobody asks them to move: looked at every 4th tick (a third of
      // the people in view stand: at stops, crossings, shop windows)
      const onFoot = P.pose[i] === POSE.walk || P.arch[i] === ARCH.cyclist;
      const stands = P.still[i]! | (onFoot ? 0 : 1);
      if (!half && stands && P.settled[i] && ((i + w.tick) & 3) !== 0) {
        const nudged = w.agents.nudge[P.slot[i]!]!;
        if (!nudged || w.tick - nudged > BLOCK_TICKS) continue;
      }
      const dt = half ? w.dt * rate : w.dt;
      const l = P.link[i]!;
      const e = l >> 1;
      let lat = this.lateral(w, i, l);
      if (P.arch[i] === ARCH.drunk && this.life && !stands) lat += this.life.sway(i, this.t);
      if (P.heldT[i]! > HELD_S) P.tight[i] = l + 1;
      if (P.tight[i] === l + 1) lat = d.side[e]! * P.sign[i]!;
      else if (P.dodge[i] !== 0) lat = this.within(i, l, lat);
      linkPoint(d.net, L, l, Math.min(P.s[i]!, L.length[l]!), lat, P.hint[i]!, pt);
      if (!half && onFoot && P.placed[i] && !P.still[i] && ((i + w.tick) & 1) === 0)
        this.passing?.drift(P, i, pt[3]!, 2 * dt);
      P.hint[i] = pt[4]!;
      if (d.net.edgeCls[e] !== WALK.crossing) this.offTrack(w, i, pt);
      // people waiting to cross step back along their walkway instead (step())
      const crosses = d.net.edgeCls[e] === WALK.crossing;
      if (!P.still[i] || P.blockT[i]! > ASK_S)
        stepBack(w, P, i, pt, d.net.edgeCls[e] === WALK.sidewalk ? Math.sign(lat) : 0, !crosses);
      else stepBack(w, P, i, pt, 0, false);
      // in a vehicle's way for long (each waiting for the other, a stream of them over a crossing): they
      // leave, fading, like a stuck car (traffic/place.ts); held queues of cars and trams for minutes
      const nudge = w.agents.nudge[P.slot[i]!]!;
      P.blockT[i] = nudge > 0 && w.tick - nudge <= BLOCK_TICKS ? P.blockT[i]! + dt : 0;
      if (P.blockT[i]! > BLOCK_MAX_S) {
        this.counters.blockers++;
        this.remove(w, i, !w.window.hidden(pt[0]!, pt[2]!));
        continue;
      }
      const far = w.window.farOutside(pt[0]!, pt[2]!);
      if (far || (P.goals[i] === 0 && w.window.hidden(pt[0]!, pt[2]!))) {
        if (far) this.counters.removedFar++;
        else this.counters.removedDone++;
        this.remove(w, i, false);
        continue;
      }
      const slot = P.slot[i]!;
      const drape = Number.isNaN(pt[1]!);
      const under = (d.net.edgeFlags[e]! & EDGE_TUNNEL) !== 0;
      const solids = under ? null : this.solids;
      if (solids && !half && !P.placed[i]) this.clear(i, l, pt);
      const x0 = P.dispX[i]!;
      const z0 = P.dispZ[i]!;
      const was = P.placed[i]!;
      let moving = follow(P, i, pt, dt, solids, pt[1]!);
      if (!half && was && P.arch[i] !== ARCH.cyclist && keepOut(w, P, i, x0, z0, pt[0]!, pt[2]!, dt))
        moving = Math.hypot(P.dispX[i]! - x0, P.dispZ[i]! - z0) > 0.15 * P.v[i]! * dt;
      if (P.heldT[i]! > STUCK_S) {
        this.counters.stuck++;
        this.remove(w, i, true);
        continue;
      }
      P.settled[i] = stands && !moving && P.asideX[i] === 0 && P.asideZ[i] === 0 ? 1 : 0;
      // standing people face across the walkway now and then (shop windows, a view)
      const h = onFoot ? P.dispH[i]! : this.faces(i, pt[3]!);
      w.agents.set(slot, P.dispX[i]!, heightOf(pt), P.dispZ[i]!, h);
      const keep = w.agents.flags[slot]! & FLAG_SOURCE;
      w.agents.level[slot] = under ? LEVEL_UNDER : LEVEL_GROUND;
      // walking but not moving (waiting, paused clock): drawn standing, not marching on the spot
      const pose = P.pose[i] === POSE.walk && (P.still[i] || !moving) ? POSE.stand : P.pose[i]!;
      w.agents.flags[slot] =
        keep | (drape ? FLAG_DRAPE : 0) | (under ? FLAG_UNDERGROUND : 0) | (pose << POSE_SHIFT);
      const unseen = w.window.hidden(pt[0]!, pt[2]!) ? 1 : 0;
      // (nobody looked where the hidden ones went: they come into view clear of the walls)
      if (half && !unseen) P.placed[i] = 0;
      P.far[i] = unseen;
    }
  }

  /** Lateral place with the step aside for others, on their walkway (off a kerb nobody steps). */
  private within(i: number, l: number, lat: number): number {
    const P = this.P!;
    const d = this.data!;
    const e = l >> 1;
    const mid = d.side[e]! * P.sign[i]!;
    const half = Math.max(d.width[e]! / 2, Math.abs(lat - mid));
    return Math.max(mid - half, Math.min(mid + half, lat + P.dodge[i]!));
  }

  /** A person who appears stands clear of every wall, on the walkway's side of it. */
  private clear(i: number, l: number, pt: Float64Array): void {
    const P = this.P!;
    const d = this.data!;
    const S = this.solids!;
    const mid = this.mid;
    linkPoint(d.net, this.links!, l, Math.min(P.s[i]!, this.links!.length[l]!), d.side[l >> 1]! * P.sign[i]!, 0, mid); // prettier-ignore
    let [x, z] = [pt[0]!, pt[2]!];
    if (S.between(mid[0]!, mid[2]!, x, z, pt[1]!)) [x, z] = [mid[0]!, mid[2]!];
    for (let k = 0; k < 4 && S.push(x, z, x, z, bodyOf(P.arch[i]!), pt[1]!); k++) [x, z] = [S.x, S.z];
    pt[0] = x;
    pt[2] = z;
  }
  private readonly mid = new Float64Array(5);
  protected passing: Passing | null = null;

  /** Which way someone standing turns: to the music, a busker to the middle of the way. */
  private faces(i: number, along: number): number {
    const P = this.P!;
    const b = P.hears[i]! - 1;
    if (b >= 0) return Math.atan2(P.dispZ[b]! - P.dispZ[i]!, P.dispX[b]! - P.dispX[i]!);
    // (spawned on the right-hand side of the link)
    if (P.arch[i] === ARCH.busker) return along - (Math.PI / 2) * Math.sign(P.off[i]! || 1);
    return along + P.sign[i]! * 1.2;
  }

  /**
   * Lateral position of person i on link l (m right of its line): in their share of its width, within
   * the drawn zebra on a crossing, and closing in on the zebra on the last metres before one. A crossing
   * of a 10 m wide pedestrian street took its width: people stood and crossed up to 5 m beside the
   * zebra, in the corner of a house (Karlova, user 2026-12-22).
   */
  protected lateral(w: SimWorld, i: number, l: number): number {
    const P = this.P!;
    const d = this.data!;
    const e = l >> 1;
    const width = d.width[e]!;
    const cls = d.net.edgeCls[e]!;
    if (cls === WALK.crossing) return d.side[e]! * P.sign[i]! + zebraLat(P.off[i]!, width);
    const lat = shared(cls)
      ? makeRoom(w, P, i, P.off[i]!, width)
      : d.side[e]! * P.sign[i]! + P.off[i]! * width;
    // waiting: at their place in the group
    if (this.waiting!.has(i, l)) {
      const a = this.waiting!.across(i);
      // (a sidewalk of its own width: the group keeps to it)
      const mid = d.side[e]! * P.sign[i]! + this.waiting!.aside(l, P.sign[i]!);
      return d.side[e] ? mid + Math.max(-width / 2, Math.min(width / 2, a)) : mid + a;
    }
    const n = P.next[i]!;
    if (n < 0 || d.side[e] || d.net.edgeCls[n >> 1] !== WALK.crossing) return lat;
    // 0 where the approach begins, 1 at the place people wait at
    const left = this.links!.length[l]! - P.s[i]!;
    const u = Math.min(1, Math.max(0, (APPROACH_M - left) / (APPROACH_M - 4)));
    const z = zebraLat(P.off[i]!, d.width[n >> 1]!);
    return Math.abs(z) < Math.abs(lat) ? lat + (z - lat) * u : lat;
  }

  /**
   * Counts by archetype and pose, and `rows` per live person (tools): [slot, x, z, walkway type, still,
   * pose, ticks since nudged, aside x, aside z, wait s].
   */
  query(w?: SimWorld): unknown {
    const P = this.P;
    const arch = new Array<number>(ARCH_COUNT).fill(0);
    const pose = new Array<number>(4).fill(0);
    if (P)
      for (let i = 0; i < P.n; i++)
        if (P.alive[i]) {
          arch[P.arch[i]!]!++;
          pose[P.pose[i]!]!++;
        }
    return { live: P?.live ?? 0, arch, pose, ...this.counters, rows: w ? this.rows(w) : [] };
  }

  protected rows(w: SimWorld): number[][] {
    const P = this.P;
    const d = this.data;
    const out: number[][] = [];
    if (!P || !d) return out;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const slot = P.slot[i]!;
      const nudge = w.agents.nudge[slot]!;
      out.push([
        slot,
        Math.round(w.agents.pos[slot * 4]! * 10) / 10,
        Math.round(w.agents.pos[slot * 4 + 2]! * 10) / 10,
        d.net.edgeCls[P.link[i]! >> 1]!,
        P.still[i]!,
        P.pose[i]!,
        nudge ? w.tick - nudge : -1,
        Math.round(P.asideX[i]! * 100) / 100,
        Math.round(P.asideZ[i]! * 100) / 100,
        Math.round(P.waitT[i]! * 10) / 10,
        P.link[i]!,
        P.role[i]!,
      ]);
    }
    return out;
  }
}
