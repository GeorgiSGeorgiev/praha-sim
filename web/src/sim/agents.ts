// Agent pool: structure-of-arrays slots with stable ids. Systems keep their own per-agent state in
// arrays indexed by slot. An id is given once at spawn and never reused, so the renderer can follow
// an agent across LOD changes (sprites ↔ models) and interpolate it between snapshots.
import { FLAG_LEAVING, FLAG_SOURCE, LEAVE_TICKS, snapshotViews, SOURCE_TICKS } from './protocol';

/**
 * Levels agents move on (AgentPool.level): the surface (streets, bridges) and underground (tunnels,
 * subways). Bridges stay on the surface level: cars, trams and people on one deck must meet.
 */
/** A car that has waited this long for people in its way asks them for room (AgentPool.press, s). */
export const PRESS_AFTER_S = 6;
export const LEVEL_GROUND = 0;
export const LEVEL_UNDER = 1;
/**
 * Railway tracks: trains meet only trains. Streets pass over and under them (none crosses on the level in
 * the pilot area), but the drawn tracks share the ground level: a train stood at a tunnel mouth for the
 * cars on the street above it (user 2026-12-23).
 */
export const LEVEL_RAIL = 2;

export class AgentPool {
  readonly capacity: number;
  readonly id: Uint32Array;
  /** x, y, z, heading per slot. */
  readonly pos: Float32Array;
  readonly kind: Uint8Array;
  readonly flags: Uint8Array;
  /**
   * Per slot: the level it moves on (LEVEL_GROUND, LEVEL_UNDER). Agents meet only agents on their own
   * level (obstacles.ts): a car in a tunnel no longer stopped for people walking over it (user
   * 2026-12-09).
   */
  readonly level: Uint8Array;
  /**
   * Per slot: 1 on a high deck (VF_HIGH: a bridge at least 3.5 m over the ground under it). A car up
   * there and a train or a person on the ground below never meet (obstacles.ts), though both are on
   * LEVEL_GROUND (user 2026-12-17: cars on a bridge stopped for every train under it).
   */
  readonly high: Uint8Array;
  /**
   * Per slot: the tick a vehicle last found this agent in its way: a person steps aside
   * (peds/make-room.ts), a car a tram waits for clears the track (traffic/vehicles.ts). 0: never
   * (a nudge at tick 0 is lost, harmlessly).
   */
  readonly nudge: Uint32Array;
  /** Speed (m/s) of vehicles, set by transit and traffic (0 for others). */
  readonly vel: Float32Array;
  /** The slot of the vehicle that nudged it last (with `nudge`). */
  readonly nudgeBy: Int32Array;
  /**
   * Per slot: the tick a vehicle that has long waited for people in its way last found one there
   * (traffic/vehicles.ts): people about to step onto a crossing near it wait and let it through
   * (peds/crossing-wait.ts). 0: never.
   */
  readonly press: Uint32Array;
  /**
   * 1: `press` was its own ask (it waited for people); 2: it follows one that asked, close behind it,
   * so a busy zebra lets two cars through between people's turns (M6b, user's choice A, 2026-12-18).
   */
  readonly pressGen: Uint8Array;
  /** Per slot: the slot this transit vehicle stands held by (−1 not held), for deadlock rings. */
  readonly waitFor: Int32Array;
  /**
   * Per slot: the agent it pulls or carries (a lorry's trailer, a towed car), −1 none. It is
   * despawned with it, fading alike.
   */
  readonly tow: Int32Array;
  /** Owning system index (registry order) + 1; 0 = free. */
  readonly owner: Uint8Array;
  /** Ticks left before a leaving agent's slot is freed. */
  private readonly leave: Uint8Array;
  /** Ticks left with FLAG_SOURCE after a source spawn. */
  private readonly source: Uint8Array;
  private readonly free: Int32Array;
  private freeTop = 0;
  /** One past the highest slot ever used (snapshot length). */
  count = 0;
  /** Live agents (not leaving). */
  live = 0;
  private nextId = 1;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.id = new Uint32Array(capacity);
    this.pos = new Float32Array(capacity * 4);
    this.kind = new Uint8Array(capacity);
    this.flags = new Uint8Array(capacity);
    this.owner = new Uint8Array(capacity);
    this.level = new Uint8Array(capacity);
    this.high = new Uint8Array(capacity);
    this.nudge = new Uint32Array(capacity);
    this.vel = new Float32Array(capacity);
    this.nudgeBy = new Int32Array(capacity).fill(-1);
    this.press = new Uint32Array(capacity);
    this.pressGen = new Uint8Array(capacity);
    this.waitFor = new Int32Array(capacity).fill(-1);
    this.tow = new Int32Array(capacity).fill(-1);
    this.leave = new Uint8Array(capacity);
    this.source = new Uint8Array(capacity);
    this.free = new Int32Array(capacity);
  }

  /** A new agent with a fresh id, or -1 when the pool is full. */
  spawn(owner: number, kind: number, flags = 0): number {
    let slot: number;
    if (this.freeTop > 0) slot = this.free[--this.freeTop]!;
    else if (this.count < this.capacity) slot = this.count++;
    else return -1;
    this.id[slot] = this.nextId++;
    this.kind[slot] = kind;
    this.flags[slot] = flags;
    this.owner[slot] = owner + 1;
    this.leave[slot] = 0;
    this.level[slot] = 0;
    this.high[slot] = 0;
    this.nudge[slot] = 0;
    this.vel[slot] = 0;
    this.nudgeBy[slot] = -1;
    this.press[slot] = 0;
    this.pressGen[slot] = 0;
    this.waitFor[slot] = -1;
    this.tow[slot] = -1;
    this.source[slot] = flags & FLAG_SOURCE ? SOURCE_TICKS : 0;
    // not placed yet (a reused slot must not keep its last agent's position)
    this.pos[slot * 4] = this.pos[slot * 4 + 1] = this.pos[slot * 4 + 2] = this.pos[slot * 4 + 3] = 0;
    this.live++;
    return slot;
  }

  set(slot: number, x: number, y: number, z: number, heading: number): void {
    const o = slot * 4;
    this.pos[o] = x;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z;
    this.pos[o + 3] = heading;
  }

  /**
   * Despawn. `fade` keeps the agent for LEAVE_TICKS with FLAG_LEAVING (at a sink in view); without it
   * the slot is freed at once (only allowed outside the view and the buffer).
   */
  despawn(slot: number, fade: boolean): void {
    if (!this.owner[slot] || this.flags[slot]! & FLAG_LEAVING) return;
    const t = this.tow[slot]!;
    if (t >= 0) {
      this.tow[slot] = -1;
      this.despawn(t, fade);
    }
    this.live--;
    if (fade) {
      this.flags[slot]! |= FLAG_LEAVING;
      this.leave[slot] = LEAVE_TICKS;
      this.owner[slot] = 255; // no system ticks it any more
    } else this.release(slot);
  }

  isLeaving(slot: number): boolean {
    return (this.flags[slot]! & FLAG_LEAVING) !== 0;
  }

  /** Once per tick: frees leaving slots whose dissolve has finished; clears one-tick flags. */
  endTick(oneTickFlags: number): void {
    for (let s = 0; s < this.count; s++) {
      if (!this.owner[s]) continue;
      this.flags[s]! &= ~oneTickFlags;
      if (this.source[s]! > 0 && --this.source[s]! === 0) this.flags[s]! &= ~FLAG_SOURCE;
      if (this.leave[s]! > 0 && --this.leave[s]! === 0) this.release(s);
    }
  }

  private release(slot: number): void {
    this.id[slot] = 0;
    this.owner[slot] = 0;
    this.flags[slot] = 0;
    this.leave[slot] = 0;
    this.free[this.freeTop++] = slot;
  }

  /** Copy the first `count` slots into a snapshot buffer of the pool's capacity. */
  write(buf: ArrayBuffer): number {
    const v = snapshotViews(buf, this.capacity);
    const n = this.count;
    v.ids.set(this.id.subarray(0, n));
    v.pos.set(this.pos.subarray(0, n * 4));
    v.kind.set(this.kind.subarray(0, n));
    v.flags.set(this.flags.subarray(0, n));
    return n;
  }
}
