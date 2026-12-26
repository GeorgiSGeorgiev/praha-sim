// Where a trip gets its vehicle (entry) and how its sections are hung on the track each tick (place),
// split out of transit/index.ts.
import { FLAG_DRAPE, FLAG_JUMP, FLAG_LEAVING, FLAG_SOURCE, FLAG_UNDERGROUND } from '../protocol';
import { kindLook, METRO_LINE_COLORS } from '../kinds';
import { MODE, type TransitData } from '../data/transit';
import { ZONE_OUTSIDE } from '../lod-window';
import type { SimWorld } from '../world';
import { consistOf, MAX_SECTIONS, tramSize } from './consists';
import { TransitHold } from './hold';
import { PT_HIGH, PT_UNDER } from './timetable';
import { levelOf, SPAWN_CLEAR_M, FRESH_MAX, ENTRY_BACK_M, ENTRY_STEP_M, ENTRY_LEN_M } from './state';

/** Metro line 0 A, 1 B, 2 C: the line colour nearest the route's GTFS colour. */
export function metroLine(rgb: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < METRO_LINE_COLORS.length; i++) {
    const c = METRO_LINE_COLORS[i]!;
    const dr = ((c >> 16) & 255) - ((rgb >> 16) & 255);
    const dg = ((c >> 8) & 255) - ((rgb >> 8) & 255);
    const db = (c & 255) - (rgb & 255);
    const dd = dr * dr + dg * dg + db * db;
    if (dd < bestD) {
      bestD = dd;
      best = i;
    }
  }
  return best;
}

/** A trip this much further out than any vehicle is kept (m) is looked at only every so many ticks. */
const SLEEP_M = 80;
const SLEEP_TICKS = 6;

export abstract class TransitPlace extends TransitHold {
  /**
   * Where a trip whose vehicle is not out yet gets it: its timetable point when that is out of view
   * (or underground); otherwise the nearest point behind it on its route, up to ENTRY_BACK_M, where
   * the whole vehicle is out of view, running late by the difference (hold() then catches up). A bus
   * or tram dissolving in mid-street in view (a trip starting, or one that waited unseen for room)
   * was one "popping out of nowhere" (user 2026-12-10). With no such point (a wide view), or the
   * route starting in view (a terminus), it dissolves in where it is.
   */
  protected entry(w: SimWorld, d: TransitData, key: number, trip: number, dist: number): number {
    const shape = d.patShape[d.profPattern[d.tripProfile[trip]!]!]!;
    const pt = this.pt;
    for (let back = 0; back <= ENTRY_BACK_M; back += ENTRY_STEP_M) {
      const s = dist - back;
      if (s < 0) break;
      this.cur.at(d, shape, s, pt);
      if (pt[4]! & PT_UNDER) return back === 0 ? dist : s; // underground: unseen
      if (w.window.zone(pt[0]!, pt[2]!) === ZONE_OUTSIDE) return dist; // past the buffer: as before
      if (!w.window.hidden(pt[0]!, pt[2]!)) continue;
      this.cur.at(d, shape, Math.max(0, s - ENTRY_LEN_M), pt);
      if (
        !(pt[4]! & PT_UNDER) &&
        w.window.zone(pt[0]!, pt[2]!) !== ZONE_OUTSIDE &&
        !w.window.hidden(pt[0]!, pt[2]!)
      )
        continue;
      this.lag[key] = back;
      if (back > 0) this.entered++;
      return s;
    }
    return dist;
  }

  protected place(
    w: SimWorld,
    d: TransitData,
    key: number,
    trip: number,
    dist: number,
    jump: boolean,
  ): number {
    const route = d.tripRoute[trip]!;
    const mode = d.routeMode[route]!;
    const cons = consistOf(mode, trip, mode === MODE.metro ? metroLine(d.routeColor[route]!) : 0);
    const kinds = cons.kinds;
    const n = kinds.length;
    const base = key * MAX_SECTIONS;
    const shape = d.patShape[d.profPattern[d.tripProfile[trip]!]!]!;
    const sp = this.secPts;
    const pt = this.pt;
    // the whole consist far outside the buffer (most trips of the area, most ticks): every section lies
    // within its length of the front point, so one point decides (three shapePoints per section did)
    let reach = 0;
    for (let k = 0; k < n; k++) reach += kindLook(kinds[k]!).length + cons.gap;
    this.cur.at(d, shape, dist, pt);
    let outside = 0;
    let far = 0;
    if (w.window.allFarFrom(pt[0]!, pt[2]!, reach)) {
      outside = far = n;
      // (well beyond: nothing to do for a few ticks)
      if (this.slots[base]! < 0 && w.window.ready && w.window.allFarFrom(pt[0]!, pt[2]!, reach + SLEEP_M))
        this.asleep[key] = w.tick + SLEEP_TICKS;
      sp[0] = pt[0]!;
      sp[2] = pt[2]!;
    }
    // each section hangs between its front and rear end on the track (a chord of the curve), the
    // next one starting a coupler gap behind: coupled bodies, no section with its own heading
    let s = dist;
    for (let k = 0; k < n && outside < n; k++) {
      const len = kindLook(kinds[k]!).length;
      this.cur.at(d, shape, s, pt);
      const fx = pt[0]!;
      const fz = pt[2]!;
      this.cur.at(d, shape, s - len, pt);
      const rx = pt[0]!;
      const rz = pt[2]!;
      this.cur.at(d, shape, s - len / 2, pt); // height and underground flag at the middle
      const o = k * 5;
      const x = (fx + rx) / 2;
      const z = (fz + rz) / 2;
      sp[o] = x;
      sp[o + 1] = pt[1]!;
      sp[o + 2] = z;
      sp[o + 3] = fx === rx && fz === rz ? pt[3]! : Math.atan2(fz - rz, fx - rx);
      sp[o + 4] = pt[4]!;
      s -= len + cons.gap;
      if (w.window.zone(x, z) === ZONE_OUTSIDE) {
        outside++;
        if (w.window.farOutside(x, z)) far++;
      }
    }
    // no agents while outside the buffer; agents that have them keep them until well outside
    const has = this.slots[base]! >= 0;
    if (has ? far === n : outside === n) {
      // outside the buffer: no agents (the trip is still tracked)
      if (this.slots[base]! >= 0) {
        if (this.drops.length >= 20) this.drops.shift();
        this.drops.push([
          w.tick,
          Math.round(sp[0]!),
          Math.round(sp[2]!),
          Math.round(w.window.camX),
          Math.round(w.window.camZ),
        ]);
        // fading, not silent: at clock speed a tram covers hundreds of metres between two slow
        // frames, so the last frame may still have shown it in view
        for (let k = 0; k < n; k++) {
          w.agents.despawn(this.slots[base + k]!, true);
          this.slots[base + k] = -1;
        }
        this.rights?.forget(key);
      }
      this.lag[key] = 0;
      return 0;
    }
    if (this.slots[base]! < 0) {
      // not on top of another tram, bus or train: two trips with the same timetable (route variants)
      // were given vehicles in one place, each then standing in the other's way for good (Karlovo
      // náměstí, user 2026-12-09); the trip waits unseen until its place is free
      if (this.occupied(w, n, kinds, mode)) return 0;
      // ... nor where it would block another tram's way, which cannot go round it
      if ((mode === MODE.tram || mode === MODE.bus) && this.rights) {
        const { body, len } = tramSize(cons);
        if (!this.rights.enter(key, shape, body, len, dist, sp[0]!, sp[2]!, w.tick, mode === MODE.tram))
          return 0;
      }
      // always dissolving in: transit runs at clock speed, so a vehicle entering the buffer out of
      // view can be on screen by the next (slow) frame
      const flags = FLAG_SOURCE;
      for (let k = 0; k < n; k++) {
        const slot = w.agents.spawn(this.owner, kinds[k]!, flags);
        if (slot < 0) {
          for (let j = 0; j < k; j++) w.agents.despawn(this.slots[base + j]!, false);
          for (let j = 0; j < k; j++) this.slots[base + j] = -1;
          this.dropped++;
          this.rights?.forget(key);
          return 0;
        }
        this.slots[base + k] = slot;
        if (this.keyOf.length < w.agents.capacity) this.keyOf = new Int32Array(w.agents.capacity).fill(-1);
        this.keyOf[slot] = key;
      }
    }
    this.rights?.moved(key, dist, sp[0]!, sp[2]!);
    for (let k = 0; k < n; k++) {
      const slot = this.slots[base + k]!;
      const o = k * 5;
      const drape = Number.isNaN(sp[o + 1]!);
      w.agents.set(slot, sp[o]!, drape ? 0 : sp[o + 1]!, sp[o + 2]!, sp[o + 3]!);
      const keep = w.agents.flags[slot]! & (FLAG_SOURCE | FLAG_LEAVING);
      const under = sp[o + 4]! & PT_UNDER;
      w.agents.level[slot] = levelOf(mode, under !== 0);
      w.agents.high[slot] = sp[o + 4]! & PT_HIGH ? 1 : 0;
      w.agents.flags[slot] =
        keep | (under ? FLAG_UNDERGROUND : 0) | (drape ? FLAG_DRAPE : 0) | (jump ? FLAG_JUMP : 0);
      w.obstacles.update(slot); // the trips after it this tick see it where it now is
    }
    return n;
  }

  /**
   * Another transit vehicle stands where the n sections in secPts would go: one already drawn (the
   * obstacle grid) or one given its vehicles earlier this tick (`fresh`, after a jump all trips are).
   */
  protected occupied(w: SimWorld, n: number, kinds: ArrayLike<number>, mode: number): boolean {
    const sp = this.secPts;
    if (w.tick !== this.freshTick) {
      this.freshTick = w.tick;
      this.freshN = 0;
    }
    let hit = false;
    for (let k = 0; k < n && !hit; k++) {
      const o = k * 5;
      const len = kindLook(kinds[k]!).length;
      const h = sp[o + 3]!;
      const x = sp[o]!;
      const z = sp[o + 2]!;
      const lvl = levelOf(mode, (sp[o + 4]! & PT_UNDER) !== 0);
      // with a margin at both ends: a car moving up behind or in front cannot stop in no distance
      const rx = x - Math.cos(h) * (len * 0.5 + SPAWN_CLEAR_M);
      const rz = z - Math.sin(h) * (len * 0.5 + SPAWN_CLEAR_M);
      const span = len + 2 * SPAWN_CLEAR_M;
      // cars too: a tram given its vehicles on top of a car standing on the track (user 2026-12-09)
      if (w.obstacles.ahead(rx, rz, h, span, 0.8, 3, -2, -1, -1, -1, lvl) < span) hit = true;
      for (let f = 0; f < this.freshN && !hit; f++) {
        const q = f * 3;
        if (Math.hypot(this.fresh[q]! - x, this.fresh[q + 1]! - z) < (len + this.fresh[q + 2]!) * 0.5)
          hit = true;
      }
    }
    if (hit) return true;
    for (let k = 0; k < n && this.freshN < FRESH_MAX; k++) {
      const q = this.freshN++ * 3;
      this.fresh[q] = sp[k * 5]!;
      this.fresh[q + 1] = sp[k * 5 + 2]!;
      this.fresh[q + 2] = kindLook(kinds[k]!).length;
    }
    return false;
  }
}
