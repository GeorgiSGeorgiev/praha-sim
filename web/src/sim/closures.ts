// One closure model for every event (M6, docs/m6-plan.md part 2). A closure says that some stretch of
// street is shut to some modes, for a reason, from a time until it is lifted. Events (crashes, fires,
// floods, water mains, marathons) open and lift closures here; each system maps them to its own graph
// once per change (`rev`): traffic to link stretches (traffic/closed.ts), transit to shape stretches,
// people to walkway edges. A closure is a polyline with a half-width (a street, a square) or one car
// link's stretch (a crash blocking its own direction only).

import { insideRing } from '../edits/houses';

export const CLOSE_CAR = 1;
export const CLOSE_TRAM = 2;
export const CLOSE_BUS = 4;
export const CLOSE_PED = 8;
export const CLOSE_ALL = CLOSE_CAR | CLOSE_TRAM | CLOSE_BUS | CLOSE_PED;

/** Levels of a closed line (pipeline pack/course.py). */
export const LEVEL = { any: -1, ground: 0, tunnel: 1, bridge: 2 } as const;

/** Why a street is closed (the event panel shows it). */
export const REASON = {
  crash: 1,
  fire: 2,
  flood: 3,
  waterMain: 4,
  marathon: 5,
  demonstration: 6,
  police: 7,
  breakdown: 8,
  outage: 9,
} as const;

export interface Closure {
  readonly id: number;
  readonly reason: number;
  /** CLOSE_* bits. */
  readonly modes: number;
  /** Scene x, z pairs of the closed line (one point: a spot), or empty with `link`. */
  readonly line: readonly number[];
  /** The ground inside is shut too: `line` is its edge, once round (a film set). */
  readonly ring?: boolean;
  /** Half-width of the closed band around the line (m). */
  readonly hw: number;
  /**
   * The level the band closes: ways on the ground, in a tunnel or on a bridge (the line alone also shut the
   * street over a race through a tunnel, user 2026-12-22); ANY_LEVEL: whatever lies within the band.
   */
  readonly level: number;
  /** A single car link closed over [s0, s1] (m along it), or -1. */
  readonly link: number;
  readonly s0: number;
  readonly s1: number;
  /** Agent time it was opened (s). */
  readonly t0: number;
}

export class Closures {
  readonly list: Closure[] = [];
  /** Bumped on every change: systems remap when it differs from the one they mapped. */
  rev = 0;
  private nextId = 1;
  /**
   * Replacement buses asked for by transit (transit/closed.ts), taken by traffic (traffic/replace.ts):
   * x, z of the stop before the closure and of the stop after it, per ask.
   */
  readonly busAsks: number[] = [];

  /** Closure id → when (agent s) a tram or bus was last seen on its way into it, past the stop it could wait at. */
  readonly coming = new Map<number, number>();

  /** Asks for a replacement bus from (ax, az) to (bx, bz); false when too many are waiting. */
  askBus(ax: number, az: number, bx: number, bz: number): boolean {
    if (this.busAsks.length >= 4 * 16) return false;
    this.busAsks.push(ax, az, bx, bz);
    return true;
  }

  /** Closes the band of half-width `hw` around `line` to `modes`; returns the closure's id. */
  add(
    reason: number,
    modes: number,
    line: readonly number[],
    hw: number,
    t0: number,
    level: number = LEVEL.any,
  ): number {
    const id = this.nextId++;
    this.list.push({ id, reason, modes, line: line.slice(), hw, level, link: -1, s0: 0, s1: 0, t0 });
    this.rev++;
    return id;
  }

  /** Closes the ground inside `ring` (x, z pairs) and `hw` metres round it. */
  addRing(
    reason: number,
    modes: number,
    ring: readonly number[],
    hw: number,
    t0: number,
    level: number,
  ): number {
    const id = this.nextId++;
    const line = [...ring, ring[0]!, ring[1]!];
    this.list.push({ id, reason, modes, line, ring: true, hw, level, link: -1, s0: 0, s1: 0, t0 });
    this.rings++;
    this.rev++;
    return id;
  }

  private rings = 0;
  /** Whether (x, z) lies in a ground shut to `mode`: for those who are bound to no way (people put down somewhere). */
  shuts(mode: number, x: number, z: number): boolean {
    if (this.rings) for (const c of this.list) if (c.ring && c.modes & mode && covers(c, x, z)) return true;
    return false;
  }

  /** Closes car link `link` over [s0, s1] (one direction only); returns the closure's id. */
  addLink(reason: number, link: number, s0: number, s1: number, t0: number): number {
    const id = this.nextId++;
    this.list.push({ id, reason, modes: CLOSE_CAR, line: [], hw: 0, level: LEVEL.any, link, s0, s1, t0 });
    this.rev++;
    return id;
  }

  remove(id: number): boolean {
    const k = this.list.findIndex((c) => c.id === id);
    if (k < 0) return false;
    if (this.list[k]!.ring) this.rings--;
    this.list.splice(k, 1);
    this.coming.delete(id);
    this.rev++;
    return true;
  }

  /** Rows for tools and the event panel: [id, reason, modes, x, z, links or points]. */
  rows(): number[][] {
    return this.list.map((c) => [c.id, c.reason, c.modes, c.line[0] ?? NaN, c.line[1] ?? NaN, c.link]);
  }
}

/** Whether closure c (a band or a ring) covers (x, z). */
export function covers(c: Pick<Closure, 'line' | 'hw' | 'ring'>, x: number, z: number): boolean {
  return (!!c.ring && insideRing(c.line, x, z)) || distToLine2(c.line, x, z) <= c.hw * c.hw;
}

/** Squared distance from (x, z) to the polyline `line` (x, z pairs; one point is a spot). */
export function distToLine2(line: readonly number[], x: number, z: number): number {
  let best = Infinity;
  if (line.length === 2) {
    const dx = x - line[0]!;
    const dz = z - line[1]!;
    return dx * dx + dz * dz;
  }
  for (let k = 0; k + 3 < line.length; k += 2) {
    const ax = line[k]!;
    const az = line[k + 1]!;
    const bx = line[k + 2]!;
    const bz = line[k + 3]!;
    const ex = bx - ax;
    const ez = bz - az;
    const len2 = ex * ex + ez * ez;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
    const dx = x - (ax + t * ex);
    const dz = z - (az + t * ez);
    best = Math.min(best, dx * dx + dz * dz);
  }
  return best;
}
