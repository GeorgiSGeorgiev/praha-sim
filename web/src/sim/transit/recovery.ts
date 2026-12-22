// The recovery tram (user 2026-12-22: "a special tram unit with a tow hook would come and take the broken
// tram away"): a short service tram backs up to the broken one along the track ahead of it, which has run
// empty, couples up and pulls it off out of sight. It keeps clear of whoever is on the track. How long all
// that takes is an estimate; no DPP document on it was found (emergency_rules.yaml).
import { LEVEL_GROUND, LEVEL_UNDER } from '../agents';
import type { TransitData } from '../data/transit';
import { KIND, kindLook } from '../kinds';
import { FLAG_DRAPE, FLAG_SOURCE, FLAG_UNDERGROUND } from '../protocol';
import type { SimWorld } from '../world';
import { PT_HIGH, PT_UNDER, ShapeCursor } from './timetable';

export const TOW = { none: 0, coming: 1, coupling: 2, pulling: 3 } as const;

/** It comes from this far ahead (m), from out of view where it can. */
const FROM_MIN_M = 60;
const FROM_MAX_M = 260;
const FROM_SEEN_M = 110;
/** Between its hook and the broken tram's front (m). */
export const HOOK_M = 1.1;
const COME_MPS = 6;
const PULL_MPS = 7;
const ACC = 0.8;
const COUPLE_S = 9;
/** It gives up after this long without getting on (s); it has done its work after this far (m). */
const STUCK_S = 60;
const PULL_MAX_M = 1200;

export class Recovery {
  phase: number = TOW.none;
  slot = -1;
  /** Its rear end along the track (m). */
  rear = 0;
  private id = 0;
  private from = 0;
  private v = 0;
  private wait = 0;
  private t = 0;
  private shape = 0;
  private readonly len = kindLook(KIND.tramTow).length;
  private readonly cur = new ShapeCursor();
  private readonly a = new Float64Array(5);
  private readonly b = new Float64Array(5);

  /** Sends it to a tram whose front stands at s of `shape`; false when it cannot come. */
  start(w: SimWorld, owner: number, d: TransitData, shape: number, s: number): boolean {
    const end = d.sd[d.shapeStart[shape + 1]! - 1]! - this.len - 1;
    let at = -1;
    for (let q = s + FROM_MIN_M; q <= Math.min(s + FROM_MAX_M, end) && at < 0; q += 10) {
      this.cur.at(d, shape, q, this.a);
      if (this.a[4]! & PT_UNDER || w.window.hidden(this.a[0]!, this.a[2]!)) at = q;
    }
    if (at < 0) at = Math.min(s + FROM_SEEN_M, end);
    if (at < s + HOOK_M + 2) return false;
    this.slot = w.agents.spawn(owner, KIND.tramTow, FLAG_SOURCE);
    if (this.slot < 0) return false;
    this.id = w.agents.id[this.slot]!;
    this.shape = shape;
    this.from = s;
    this.rear = at;
    this.v = this.wait = this.t = 0;
    this.phase = TOW.coming;
    this.place(w, d);
    return true;
  }

  /** Moves it (step: s); returns where the broken tram's front now is (m), or NaN when it is all over. */
  tick(w: SimWorld, d: TransitData, s: number, step: number): number {
    if (this.phase === TOW.none) return s;
    if (w.agents.id[this.slot] !== this.id) {
      this.phase = TOW.none;
      return NaN;
    }
    if (step <= 0) return s;
    if (this.phase === TOW.coupling) {
      this.t += step;
      if (this.t > COUPLE_S) this.phase = TOW.pulling;
      this.place(w, d);
      return s;
    }
    const coming = this.phase === TOW.coming;
    const left = coming ? this.rear - s - HOOK_M : Infinity;
    const top = coming ? Math.min(COME_MPS, 0.4 + Math.sqrt(2 * 0.6 * Math.max(left, 0))) : PULL_MPS;
    const room = this.clear(w, d, coming, Math.min(left, 4 + this.v * 3));
    this.v = room ? Math.min(top, this.v + ACC * step) : Math.max(0, this.v - 2.5 * step);
    this.wait = this.v < 0.1 ? this.wait + step : 0;
    if (this.wait > STUCK_S) return NaN;
    if (coming) {
      this.rear -= Math.min(this.v * step, Math.max(left, 0));
      this.place(w, d);
      if (this.rear - s - HOOK_M < 0.02) {
        this.phase = TOW.coupling;
        this.v = this.t = 0;
      }
      return s;
    }
    const end = d.sd[d.shapeStart[this.shape + 1]! - 1]! - this.len - 1;
    this.rear = Math.min(this.rear + this.v * step, end);
    this.place(w, d);
    const at = this.rear - HOOK_M;
    this.cur.at(d, this.shape, Math.max(at - 30, 0), this.a);
    const gone =
      this.rear >= end ||
      at - this.from > PULL_MAX_M ||
      (at - this.from > 40 &&
        w.window.hidden(this.a[0]!, this.a[2]!) &&
        w.window.hidden(w.agents.pos[this.slot * 4]!, w.agents.pos[this.slot * 4 + 2]!));
    return gone ? NaN : at;
  }

  /** It leaves (dissolving where it can be seen). */
  end(w: SimWorld): void {
    if (this.slot >= 0 && w.agents.id[this.slot] === this.id) w.agents.despawn(this.slot, true);
    this.slot = -1;
    this.phase = TOW.none;
  }

  /** Whether the track is free for `range` m the way it goes; who stands there is asked to step aside. */
  private clear(w: SimWorld, d: TransitData, back: boolean, range: number): boolean {
    if (range <= 0.5) return true;
    const p = this.a;
    this.cur.at(d, this.shape, back ? this.rear : this.rear + this.len, p);
    const h = back ? p[3]! + Math.PI : p[3]!;
    const lvl = p[4]! & PT_UNDER ? LEVEL_UNDER : LEVEL_GROUND;
    // (not what comes the other way on the track beside)
    if (w.obstacles.ahead(p[0]!, p[2]!, h, range, 1.35, 7, -0.8, this.slot, -1, -1, lvl) >= range)
      return true;
    const who = w.obstacles.found;
    if (who >= 0) {
      w.agents.nudge[who] = w.tick;
      w.agents.nudgeBy[who] = this.slot;
    }
    return false;
  }

  private place(w: SimWorld, d: TransitData): void {
    const { a, b } = this;
    this.cur.at(d, this.shape, this.rear + this.len, a);
    this.cur.at(d, this.shape, this.rear, b);
    const h = Math.atan2(a[2]! - b[2]!, a[0]! - b[0]!);
    const x = (a[0]! + b[0]!) / 2;
    const z = (a[2]! + b[2]!) / 2;
    this.cur.at(d, this.shape, this.rear + this.len / 2, a);
    const drape = Number.isNaN(a[1]!);
    const under = a[4]! & PT_UNDER;
    const A = w.agents;
    A.set(this.slot, x, drape ? 0 : a[1]!, z, h);
    A.level[this.slot] = under ? LEVEL_UNDER : LEVEL_GROUND;
    A.high[this.slot] = a[4]! & PT_HIGH ? 1 : 0;
    A.flags[this.slot] =
      (A.flags[this.slot]! & FLAG_SOURCE) | (under ? FLAG_UNDERGROUND : 0) | (drape ? FLAG_DRAPE : 0);
    w.obstacles.update(this.slot);
  }
}
