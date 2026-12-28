// How far a transit vehicle may go this tick (split out of transit/index.ts): its timetable point,
// held behind whatever is ahead on its track or lane, track claims, red tram signals and rings of
// vehicles holding each other.
import { FLAG_UNDERGROUND } from '../protocol';
import { kindLook } from '../kinds';
import { isTransit } from '../obstacles';
import { MODE } from '../data/transit';
import type { SimWorld } from '../world';
import { MAX_SECTIONS } from './consists';
import { brakingOf, pathAhead, pathReaches, safeStep } from './ahead';
import { INC_COLLISION } from '../incidents';
import { senses } from '../traffic/sense';
import {
  CROSS_MIN_RAD,
  MIN_GAP_M,
  CONTACT_M,
  CLAIM_MIN_M,
  CLAIM_MAX_M,
  CLAIM_S,
  CLAIM_CLEAR_M,
  RING_TICKS,
  CATCH_UP_MPS,
  BOX_M,
  TransitState,
} from './state';

/** ... this far from the crossing's node (m). */
const KEEP_CLEAR_M = 8;
/** Rounding allowed when asking whether a stop at a line is still possible (m). */
const STOP_SLACK_M = 0.5;
/** The most a tram, bus or train gathers speed by (m/s², typical service value). */
const ACCEL_MPS2 = 1.3;
/** Ticks between looks for people well ahead of a vehicle. */
const EARLY_TICKS = 4;
/** A car whose corner reaches into its way is waited for this long, and not again for as long. */
const GRAZE_TICKS = 200;
const GRAZE_M = 0.25;

export abstract class TransitHold extends TransitState {
  /** The obstacle look passes over the vehicles trip `key` settles its way with (on), or no longer. */
  private veilPartners(w: SimWorld, key: number, on: boolean): void {
    const near = this.rights?.held.get(key)?.near;
    if (!near) return;
    w.obstacles.veiled = on;
    for (let i = 0; i < near.length; i++)
      for (let k = 0; k < MAX_SECTIONS; k++) {
        const sl = this.slots[near[i]!.key * MAX_SECTIONS + k]!;
        if (sl >= 0) w.obstacles.veil[sl] = on ? 1 : 0;
      }
  }

  /** The rearmost section of trip `key`. */
  private lastSection(key: number): number {
    let at = -1;
    for (let k = 0; k < MAX_SECTIONS; k++) {
      const sl = this.slots[key * MAX_SECTIONS + k]!;
      if (sl >= 0) at = sl;
    }
    return at;
  }

  /** Trip `key` and the one agent slot `slot` belongs to settle their ways by right (track-rights.ts). */
  private settled(key: number, slot: number): boolean {
    const o = this.sectionKey(slot);
    return o >= 0 && this.rights !== null && this.rights.settles(key, o);
  }

  /**
   * Queueing, before the vehicle moves: from the front it drew last tick it looks along its heading
   * as far as the timetable would take it this tick, plus the clear gap. It advances only into free
   * track (something in the way, a car heading the same way or a person, holds it: lag grows) and
   * never moves backwards; with the way clear it catches up with the timetable at CATCH_UP_MPS.
   * It never drives through anything, however late (user 2026-12-09: the fail-safes that let a tram
   * drive on after 2 min standing or 800 m behind are gone): a person in its way is asked to step
   * aside (AgentPool.nudge), a car standing on the track is cleared by traffic's stuck rules.
   * Returns the front distance to draw.
   */
  protected hold(w: SimWorld, key: number, dist: number, gameStep: number, catchUp = CATCH_UP_MPS): number {
    const s0 = this.slots[key * MAX_SECTIONS]!;
    const under = s0 >= 0 && (w.agents.flags[s0]! & FLAG_UNDERGROUND) !== 0;
    if (under && this.hasDrawn[key] && this.lag[key]! > 0.5) {
      // held up before the tunnel: it makes the time up under way. (It was put at its timetable place at
      // once: a train's front reached the tunnel and the whole train was gone, user 2026-12-23)
      const at = Math.max(this.drawnS[key]!, dist - Math.max(0, this.lag[key]! - catchUp * gameStep));
      this.lag[key] = dist - at;
      this.vel[key] = (at - this.drawnS[key]!) / Math.max(gameStep, 0.05);
      this.heldS[key] = 0;
      return at;
    }
    if (s0 < 0 || !this.hasDrawn[key] || under) {
      this.lag[key] = 0;
      this.heldS[key] = 0;
      this.vel[key] = -1; // at its timetable's speed when it is first drawn: not known yet
      return dist;
    }
    const last = this.drawnS[key]!;
    const lag = Math.max(0, this.lag[key]! - catchUp * gameStep);
    let s = dist - lag;
    let adv = s - last;
    // its path ahead for as far as it needs to stop (track space claims, claims.ts)
    const d0 = this.data!;
    const shape = d0.patShape[d0.profPattern[d0.tripProfile[key >> 1]!]!]!;
    const mode = d0.routeMode[d0.tripRoute[key >> 1]!]!;
    const [brake, emergency] = brakingOf(mode);
    const dt = Math.max(gameStep, 0.05);
    const fresh = this.vel[key]! < 0;
    const v0 = Math.max(0, this.vel[key]!);
    // the clocks agree (real time): transit and cars move in the same seconds, so braking is physical
    const phys = w.dt > 0 && gameStep <= 2 * w.dt + 1e-6;
    // it gathers speed like a tram (one released by a light with minutes to catch up was at full speed
    // within a tenth of a second)
    if (phys && !fresh && adv > (v0 + ACCEL_MPS2 * dt) * dt) {
      adv = (v0 + ACCEL_MPS2 * dt) * dt;
      s = last + adv;
    }
    // as far as it moves this tick and then needs to stop (at 1× a tram moves up to ~60 m a tick in
    // timelapse; claiming 40 m let two trams both jump past a merge and land on each other)
    const look = Math.max(adv, 0) + (v0 * v0) / (2 * brake) + MIN_GAP_M + 2;
    const reach = Math.min(
      CLAIM_MAX_M,
      Math.max(look, CLAIM_MIN_M + (Math.max(adv, 0) / Math.max(gameStep, 0.05)) * CLAIM_S),
    );
    // ... but never past a tram or bus ahead on its own track: a follower lagging its timetable claimed
    // 160 m through the tram in front, which then waited for that claim while the follower waited for
    // its body, for good (Národní třída, user 2026-12-21)
    const lvl0 = w.agents.level[s0]!;
    const ahead0 = pathAhead(
      w,
      d0,
      shape,
      last,
      reach,
      w.obstacles.halfW[s0]!,
      2 * w.obstacles.half[s0]!,
      2,
      -0.8,
      s0,
      -1,
      -1,
      lvl0,
      this.pa,
      this.pb,
    );
    const claims = mode === MODE.rail ? this.railClaims : this.claims;
    const claimGap = claims.claim(d0, shape, key, last, Math.min(reach, Math.max(1, ahead0)), w.tick);
    let claimBy = claims.found;
    // a claim by a trip held by this one's body (a ring of two left by a jump or a spawn): ignored
    // after RING_TICKS, as the tram held by the claim is the one that can move
    const claimRing =
      claimBy >= 0 && this.heldT[key]! >= RING_TICKS && this.sectionKey(this.heldBy[claimBy]!) === key;
    if (claimRing) claimBy = -1;
    if (adv > 0) {
      const pos = w.agents.pos;
      const h = pos[s0 * 4 + 3]!;
      const half = kindLook(w.agents.kind[s0]!).length * 0.5;
      const fx = pos[s0 * 4]! + Math.cos(h) * half;
      const fz = pos[s0 * 4 + 2]! + Math.sin(h) * half;
      // everything on the track except oncoming traffic (cos < -0.8): cars heading the same way and cars
      // crossing it stop the tram, which cannot steer round them
      const lvl = w.agents.level[s0]!;
      // a ring of vehicles each held by the next (noses into each other's sides at a junction, or
      // placed overlapping): after RING_TICKS the one with the lowest key goes, ignoring the others
      // (never one of trams: their ways are settled before they enter, track-rights.ts)
      const ring =
        this.heldT[key]! >= RING_TICKS && !this.settled(key, this.heldBy[key]!) && this.ringLeader(key);
      // its own half width, and its longest section for the bulge on curves (pathAhead)
      const halfW = w.obstacles.halfW[s0]!;
      const secLen = 2 * w.obstacles.half[s0]!;
      // hidden and beyond sensing: it queues behind other trams, buses and trains only. Cars there do
      // not sense it either, and one it runs onto leaves unseen (traffic/place.ts insideFar)
      const near = senses(w, fx, fz);
      const all = near ? 7 : 2;
      // those it settles its way with (track-rights.ts) count where they are ahead on its own track, by the same
      // geometry. One beside it, or across its way further on, has its place by right: the look's margins reach into it
      const free0 = this.rights?.held.has(key) ? this.rights.leader(key, look, w.tick) : Infinity;
      this.veilPartners(w, key, true);
      // as far as it moves this tick and then needs to stop, along its own track
      const pa = this.pa;
      const pb = this.pb;
      let gap = pathAhead(
        w,
        d0,
        shape,
        last,
        look,
        halfW,
        secLen,
        ring ? all & 5 : all,
        -0.8,
        s0,
        -1,
        -1,
        lvl,
        pa,
        pb,
      );
      let by = gap < Infinity ? w.obstacles.found : -1;
      this.veilPartners(w, key, false);
      if (free0 < gap) {
        gap = free0;
        by = this.lastSection(this.rights!.by);
      }
      // oncoming cars too, where their body reaches into its own (a queue in a tight bend): it grazed them. After
      // a while one that only just does is passed after all (never one that stands in its way: it drove through a car
      // at (800, 36) after 20 s, M9; the cars get out of there by themselves, traffic/jams.ts)
      if (this.heldT[key]! >= GRAZE_TICKS) this.grazeT[key] = w.tick;
      if (near && Math.min(gap, look) > 0) {
        const on = Math.min(gap, look);
        const less = w.tick - this.grazeT[key]! > GRAZE_TICKS ? 0.05 : GRAZE_M;
        const g = pathAhead(w, d0, shape, last, on, halfW - less, secLen, 1, -2, s0, -1, -1, lvl, pa, pb);
        if (g < gap) {
          gap = g;
          by = w.obstacles.found;
        }
      }
      // two trams each standing in the other's way (crossing paths at a junction, Národní divadlo,
      // user 2026-12-09): the one with the lower key goes first, the other keeps waiting for it
      for (let r = 0, s1 = -1; r < 2 && by >= 0 && isTransit(w.agents.kind[by]!); r++) {
        const k2 = this.sectionKey(by);
        if (this.settled(key, by)) break;
        if (k2 < 0 || k2 <= key || this.sectionKey(this.heldBy[k2]!) !== key) break;
        // only across each other's path: a tram standing ahead on the same track (a stop) is never
        // skipped (the next tram drove into one standing at Palackého náměstí, user 2026-12-09)
        let dh = Math.abs(w.agents.pos[by * 4 + 3]! - h) % (2 * Math.PI);
        if (dh > Math.PI) dh = 2 * Math.PI - dh;
        if (dh < CROSS_MIN_RAD || dh > Math.PI - CROSS_MIN_RAD) break;
        if (r === 0) s1 = by;
        gap = pathAhead(w, d0, shape, last, look, halfW, secLen, all, -0.8, s0, s1, by, lvl, pa, pb);
        by = gap < Infinity ? w.obstacles.found : -1;
      }
      // whoever stands in its way is told so: a person steps aside, a car stops giving way to the
      // tram and clears the track (each waiting for the other was a deadlock)
      if (by >= 0 && !isTransit(w.agents.kind[by]!)) {
        w.agents.nudge[by] = w.tick;
        w.agents.nudgeBy[by] = s0;
        // ... and nobody else steps onto a crossing in front of it (peds/crossing-wait.ts)
        for (let k = 0; k < MAX_SECTIONS; k++) {
          const sl = this.slots[key * MAX_SECTIONS + k]!;
          if (sl >= 0) w.agents.press[sl] = w.tick;
        }
      }
      // a person within a few metres ahead is nudged early, before the tram has to stop (looked for every
      // EARLY_TICKS ticks: a nudge holds for longer)
      if (
        near &&
        (w.tick + key) % EARLY_TICKS === 0 &&
        w.obstacles.ahead(fx, fz, h, 25, 1.6, 4, -2, s0, -1, -1, lvl) < 25
      ) {
        w.agents.nudge[w.obstacles.found] = w.tick;
        w.agents.nudgeBy[w.obstacles.found] = s0;
      }
      // a red light at a signalled junction ahead: wait at its stop line (trams; trains and the
      // metro run on their own signals, which the timetable already keeps)
      // A light turning red too near to stop for even braking hard is driven through, as on amber
      let body = by >= 0;
      let why = by >= 0 ? 1 : 4;
      let cap = Infinity; // the room to the nearest line it must stop at (m)
      if (this.rail && mode === MODE.tram) {
        const red = this.rail.redAhead(shape, last, look) + MIN_GAP_M;
        // (every limit counts at once, not only the nearest thing: a tram following another one looked at
        // that alone until the line was nearer, and was then too near it to stop, user 2026-12-22)
        const must = !(phys && (v0 * v0) / (2 * emergency) > red - MIN_GAP_M + STOP_SLACK_M);
        if (must) cap = Math.min(cap, red - MIN_GAP_M);
        if (red < gap && must) {
          body = false;
          gap = red;
          by = -2;
          why = 2;
        }
      }
      // ... and on green it enters the junction only with room beyond it for the whole tram: a queue
      // behind a red further on reached back through a junction, the last tram stood across it and the
      // cross traffic, waiting for it, locked the junction for good (I. P. Pavlova, user 2026-12-21)
      if (this.rail && mode === MODE.tram && by !== -2) {
        const line = this.rail.lineAhead(shape, last, look);
        if (line > 0.5 && line < Infinity) {
          let len = 0;
          for (let k = 0; k < MAX_SECTIONS; k++) {
            const sl = this.slots[key * MAX_SECTIONS + k]!;
            if (sl >= 0) len += 2 * w.obstacles.half[sl]! + 1;
          }
          const need = BOX_M + len + MIN_GAP_M;
          const beyond = pathAhead(
            w,
            d0,
            shape,
            last + line,
            need,
            halfW,
            secLen,
            3,
            0.5,
            s0,
            -1,
            -1,
            lvl,
            pa,
            pb,
          );
          if (beyond < need && !(phys && (v0 * v0) / (2 * emergency) > line)) {
            cap = Math.min(cap, line);
            if (line + MIN_GAP_M < gap) {
              body = false;
              gap = line + MIN_GAP_M;
              by = w.obstacles.found;
              why = 5;
            }
            this.boxWaits++;
          }
        }
      }
      // a crossing a unit on a call waits to get into: short of it, unless its front is there already
      if (w.keepClear.any(w.tick) && mode !== MODE.metro) {
        for (let k = 0; k < w.keepClear.size; k++) {
          if (!w.keepClear.wanted(k, w.tick)) continue;
          const far = look + KEEP_CLEAR_M;
          const at = pathReaches(
            d0,
            shape,
            last,
            far,
            w.keepClear.x[k]!,
            w.keepClear.z[k]!,
            KEEP_CLEAR_M,
            pa,
          );
          if (at < 0.5 || at === Infinity) continue;
          if (phys && (v0 * v0) / (2 * emergency) > at) continue; // too near to stop
          cap = Math.min(cap, at);
          if (at + MIN_GAP_M >= gap) continue;
          body = false;
          gap = at + MIN_GAP_M;
          by = -1;
          why = 6;
        }
      }
      // a stretch it cannot share with another tram: it stops where it stands in nobody's way
      if (this.rights?.held.has(key)) {
        const free = this.rights.reach(key, look, w.tick) - last;
        cap = Math.min(cap, Math.max(0, free));
        if (free + MIN_GAP_M < gap && free < look) {
          gap = Math.max(0, free) + MIN_GAP_M;
          by = this.rights.by >= 0 ? this.slots[this.rights.by * MAX_SECTIONS]! : -1;
          body = false;
          why = 3;
        }
      }
      // another vehicle has the track space ahead (a merge or a crossing): wait short of it
      // ... and it never moves past the track it claimed
      if (!ring && !claimRing && Math.min(claimGap, reach) + MIN_GAP_M - CLAIM_CLEAR_M < gap) {
        gap = Math.min(claimGap, reach) + MIN_GAP_M - CLAIM_CLEAR_M;
        by = claimBy >= 0 ? this.slots[claimBy * MAX_SECTIONS]! : -1;
        body = false;
        why = 3;
      }
      const room = Math.max(0, gap - MIN_GAP_M);
      // no farther than lets it still stop short at its service braking: it slows down early
      let step = safeStep(Math.min(room, cap), dt, brake);
      // ... but it cannot shed speed faster than its emergency braking: something that came into its
      // way too close slows it only that fast, and if it reaches it, that is a collision (an incident;
      // the bodies touch but never overlap)
      if (phys && body) {
        const vMin = Math.max(0, v0 - emergency * dt);
        const minTravel = (v0 + vMin) * 0.5 * dt;
        if (step < minTravel) {
          step = Math.min(minTravel, Math.max(0, gap - CONTACT_M));
          if (
            minTravel >= gap - CONTACT_M &&
            w.incidents.record(w.agents, w.tick, w.time, INC_COLLISION, s0, by, fx, fz)
          )
            this.collisions++;
        }
      }
      if (adv > step) {
        s = last + step;
        this.held++;
        this.heldS[key] = room < 0.05 ? this.heldS[key]! + gameStep : 0;
        this.heldT[key] = room < 0.05 ? this.heldT[key]! + 1 : 0;
        this.waitAll(w, key, room < 0.05 && by >= 0 ? by : -1);
        this.heldBy[key] = by;
        this.holdWhy[key] = why;
        this.lost[why] = this.lost[why]! + (adv - step);
      } else {
        this.holdWhy[key] = 0;
        this.heldS[key] = 0;
        this.heldT[key] = 0;
        this.waitAll(w, key, -1);
        this.heldBy[key] = -1;
      }
    }
    if (s < last) s = last; // never backwards
    // diagnostics: a tram front passing a stop line that shows red (stats.redRuns)
    if (this.rail && s > last && this.rail.passedRed(shape, last, s)) this.redRuns++;
    this.vel[key] = dt > 0 ? (s - last) / dt : 0;
    this.lag[key] = dist - s;
    return s;
  }
}
