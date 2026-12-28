// Where each person is drawn (split out of index.ts): their place across the walkway, off the tram tracks
// and out of a vehicle's way, and the rows the tools read.
import { FLAG_DRAPE, FLAG_SOURCE, FLAG_UNDERGROUND, POSE_SHIFT } from '../protocol';
import { LEVEL_GROUND, LEVEL_UNDER } from '../agents';
import { EDGE_TUNNEL } from '../data/network';
import { WALK } from '../data/peds';
import { heightOf, linkPoint } from '../traffic/links';
import type { SimWorld } from '../world';
import { bodyOf, chase, leadOf, put, turnBy, walk, wrap } from './walking';
import { DECIDE_TICKS, type Avoid } from './avoid';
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
/** Crossing over on the walkway: at this share of what is left (1/s), at least and at most this fast (m/s). */
const OVER_S = 0.5;
const OVER_MIN = 0.12;
const OVER_MAX = 0.9;
/** ... out of a vehicle's way; and off the line of a track. */
const OVER_ROOM = 1.6;
const TRACK_MPS = 1.2;
/** Whoever walks so slowly (m/s) for so long (s) is drawn standing. */
const STOOD_V = 0.12;
const STOOD_S = 0.4;
/** Standing people turn round at up to this (rad/s). */
const TURN_ROUND = 2.5;

/**
 * People hidden in the buffer are looked at every this many ticks (a power of two); half as often while the camera
 * stands (they walk 1 m in the meantime, the guard band is 20 m).
 */
export const hiddenRate = (w: SimWorld): number => (w.dt <= 0.115 ? (w.window.still ? 8 : 4) : 2);

export class PedPlacing extends PedPopulate {
  /** A path drawn along the rails: people walk beside them (looked at only with a tram around). */
  protected offTrack(w: SimWorld, i: number, pt: Float64Array, dt: number): void {
    const P = this.P!;
    // the tracks are searched every TRACK_TICKS ticks (0.5 m of walking); they go over to the way beside
    // them, and back, at a walk (a person placed for the first time is looked at right away)
    const first = !P.placed[i] || P.far[i] === 1;
    if (first || ((i + w.tick) & (TRACK_TICKS - 1)) === 0) {
      P.trackToX[i] = 0;
      P.trackToZ[i] = 0;
      const beside = w.signals?.besideTrack;
      if (
        beside &&
        w.agents.level[P.slot[i]!] === LEVEL_GROUND &&
        w.obstacles.transitAround(pt[0]!, pt[2]!) &&
        beside(pt[0]!, pt[2]!, pt[3]!, BESIDE_TRACK_M, this.shift)
      ) {
        P.trackToX[i] = this.shift[0]!;
        P.trackToZ[i] = this.shift[1]!;
      }
    }
    const dx = P.trackToX[i]! - P.trackX[i]!;
    const dz = P.trackToZ[i]! - P.trackZ[i]!;
    if (dx !== 0 || dz !== 0) {
      const d = Math.sqrt(dx * dx + dz * dz);
      const f = first ? 1 : Math.min(1, (TRACK_MPS * dt) / d);
      P.trackX[i] = P.trackX[i]! + dx * f;
      P.trackZ[i] = P.trackZ[i]! + dz * f;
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
    this.avoid?.sort(P);
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const half = P.far[i]!;
      if (half && (i & rm) !== odd) continue;
      // standing where they are drawn and nobody asks them to move: looked at every 4th tick (a third of
      // the people in view stand: at stops, crossings, shop windows)
      const onFoot = P.pose[i] === POSE.walk || P.arch[i] === ARCH.cyclist;
      const stands = P.still[i]! | (onFoot ? 0 : 1);
      if (!half && stands && P.settled[i] && !P.goes[i] && ((i + w.tick) & 3) !== 0) {
        const nudged = w.agents.nudge[P.slot[i]!]!;
        if (!nudged || w.tick - nudged > BLOCK_TICKS) continue;
      }
      const dt = half ? w.dt * rate : w.dt;
      if (this.seats?.of[i] && this.seats.place(w, P, i, dt, half === 1, this.solids)) {
        if (w.window.farOutside(P.dispX[i]!, P.dispZ[i]!)) this.remove(w, i, false);
        continue;
      }
      const l = P.link[i]!;
      const e = l >> 1;
      let lat = this.lateral(w, i, l);
      if (P.arch[i] === ARCH.drunk && this.life && !stands) lat += this.life.sway(i, this.t);
      if (P.heldT[i]! > HELD_S) P.tight[i] = l + 1;
      if (P.tight[i] === l + 1) lat = d.side[e]! * P.sign[i]!;
      // (hidden people walk right after their place, and are never late)
      const s = Math.min(P.s[i]!, L.length[l]!);
      if (!half && P.placed[i]) lat = this.over(i, l, s, lat, dt);
      else P.latOf[i] = 0;
      // who comes into view walking is already on their way: their place lies ahead of them
      const back = !half && !P.placed[i] && P.goes[i] && !stands ? leadOf(P.v[i]! * P.pace[i]!) : 0;
      linkPoint(d.net, L, l, Math.max(0, s - back), lat, P.hint[i]!, pt);
      P.hint[i] = pt[4]!;
      // (in the group at a crossing, behind the start of a short piece of pavement)
      const behind = s <= 0 ? this.waiting!.beyond(i, l, P.sign[i]!) : 0;
      if (behind > 0) {
        pt[0] = pt[0]! - Math.cos(pt[3]!) * behind;
        pt[2] = pt[2]! - Math.sin(pt[3]!) * behind;
      }
      // (nobody sees the hidden ones; who comes into view is looked at right away)
      if (!half && d.net.edgeCls[e] !== WALK.crossing) this.offTrack(w, i, pt, dt);
      // people waiting to cross step back along their walkway instead (step())
      const crosses = d.net.edgeCls[e] === WALK.crossing;
      if (!P.still[i] || P.blockT[i]! > ASK_S || P.asideX[i] !== 0 || P.asideZ[i] !== 0)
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
      const bike = P.arch[i] === ARCH.cyclist;
      let moving: boolean;
      if (half) {
        if (was) chase(P, i, pt, dt);
        else put(P, i, pt, false);
        moving = P.goes[i] === 1;
      } else {
        const asked = nudge > 0 && w.tick - nudge <= BLOCK_TICKS;
        if (!was) put(P, i, pt, P.goes[i] === 1 && !stands);
        else walk(P, i, pt, dt, solids, pt[1]!, asked);
        if (was && !bike) keepOut(w, P, i, x0, z0, pt[0]!, pt[2]!, dt);
        moving = P.goes[i] === 1;
        if (dt > 0 && was) this.moved(i, x0, z0, pt, dt);
        if (moving && ((i + w.tick) % DECIDE_TICKS === 0 || dt > 0.15))
          this.decide(i, l, lat, pt[3]!, w.dt * (dt > 0.15 ? 1 : DECIDE_TICKS)); // prettier-ignore
        else if (!moving) P.dev[i] = P.sepX[i] = P.sepZ[i] = 0;
      }
      if (P.heldT[i]! > STUCK_S) {
        this.counters.stuck++;
        this.remove(w, i, true);
        continue;
      }
      // standing people face across the walkway now and then (shop windows, a view)
      if (!onFoot && !moving) {
        const face = this.faces(i, pt[3]!);
        if (was && !half) turnBy(P, i, wrap(face - P.dispH[i]!), TURN_ROUND, dt);
        else P.dispH[i] = face;
      }
      const h = P.dispH[i]!;
      const turns = Math.abs(P.turn[i]!) > 0.05;
      P.settled[i] = stands && !moving && !turns && P.asideX[i] === 0 && P.asideZ[i] === 0 ? 1 : 0;
      w.agents.set(slot, P.dispX[i]!, heightOf(pt), P.dispZ[i]!, h);
      const keep = w.agents.flags[slot]! & FLAG_SOURCE;
      w.agents.level[slot] = under ? LEVEL_UNDER : LEVEL_GROUND;
      // walking up to where they will stand or sit they walk; held up for a moment (waiting, a crowd, a
      // paused clock) they are drawn standing, not marching on the spot
      let pose = P.pose[i]!;
      if (onFoot && pose === POSE.walk && (!moving || P.slowT[i]! > STOOD_S)) pose = POSE.stand;
      else if (!onFoot && moving && !bike) pose = P.slowT[i]! > STOOD_S ? POSE.stand : POSE.walk;
      w.agents.flags[slot] =
        keep | (drape ? FLAG_DRAPE : 0) | (under ? FLAG_UNDERGROUND : 0) | (pose << POSE_SHIFT);
      const unseen = w.window.hidden(pt[0]!, pt[2]!) ? 1 : 0;
      // (nobody looked where the hidden ones went: they come into view clear of the walls)
      if (half && !unseen) P.placed[i] = 0;
      P.far[i] = unseen;
    }
  }

  /**
   * Where across link l person i walks now: they cross over to `lat` a little at a time, and from one walkway to
   * the next they stay on the line they are on. Going round somebody they stay beside their old line until they
   * are past, and come back to it over the next metres.
   */
  private over(i: number, l: number, s: number, lat: number, dt: number): number {
    const P = this.P!;
    const d = this.data!;
    const e = l >> 1;
    const mid = d.side[e]! * P.sign[i]!;
    const half = Math.max(d.width[e]! / 2, Math.abs(lat - mid));
    let at = P.latNow[i]!;
    if (P.latOf[i] !== l + 1) {
      linkPoint(d.net, this.links!, l, s, 0, 0, this.mid);
      const h = this.mid[3]!;
      at = (P.dispZ[i]! - this.mid[2]!) * Math.cos(h) - (P.dispX[i]! - this.mid[0]!) * Math.sin(h);
      P.latOf[i] = l + 1;
    } else if (P.dev[i] !== 0) at += P.across[i]! * Math.min(1, 3 * dt);
    const to = lat - at;
    const far = Math.abs(to);
    const quick = P.room[i] === 1 || !Number.isNaN(P.gap[i]!);
    const most = quick ? OVER_ROOM : OVER_MAX;
    const by = Math.max(OVER_MIN, Math.min(most, far * (quick ? 2 : OVER_S))) * dt;
    if (P.side[i] === 0 || quick) at = far <= by ? lat : at + Math.sign(to) * by;
    at = Math.max(mid - half, Math.min(mid + half, at));
    P.latNow[i] = at;
    return at;
  }

  /** How person i moved in dt: their speed for the others, and how far beside their place on the way they are. */
  private moved(i: number, x0: number, z0: number, pt: Float64Array, dt: number): void {
    const P = this.P!;
    if (!(dt > 0)) return; // (the clock stands: nobody has moved, and 0 / 0 would lose them)
    const vx = (P.dispX[i]! - x0) / dt;
    const vz = (P.dispZ[i]! - z0) / dt;
    P.velX[i] = P.velX[i]! + (vx - P.velX[i]!) * 0.6;
    P.velZ[i] = P.velZ[i]! + (vz - P.velZ[i]!) * 0.6;
    P.slowT[i] = vx * vx + vz * vz < STOOD_V * STOOD_V ? P.slowT[i]! + dt : 0;
    P.across[i] = (P.dispZ[i]! - pt[2]!) * Math.cos(pt[3]!) - (P.dispX[i]! - pt[0]!) * Math.sin(pt[3]!);
  }

  /** Person i looks who comes, with the room their walkway leaves them. */
  private decide(i: number, l: number, lat: number, h: number, dt: number): void {
    const P = this.P!;
    const d = this.data!;
    const e = l >> 1;
    const at = lat + P.across[i]! - d.side[e]! * P.sign[i]!;
    const half = d.width[e]! / 2;
    const ends = P.still[i] || P.timer[i]! > 0 ? P.lag[i]! : Infinity;
    this.avoid?.decide(P, i, h, half - at, half + at, ends, dt);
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
  protected avoid: Avoid | null = null;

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
    const halt = this.halts!.at(i);
    if (!Number.isNaN(halt)) return halt;
    const cls = d.net.edgeCls[e]!;
    if (cls === WALK.crossing && !Number.isNaN(P.gap[i]!)) return d.side[e]! * P.sign[i]! + P.gap[i]!;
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
