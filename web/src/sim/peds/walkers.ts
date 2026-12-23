// Pedestrian state, structure of arrays (one entry per person near the camera).
export class Walkers {
  readonly cap: number;
  n = 0;
  live = 0;
  readonly alive: Uint8Array;
  readonly slot: Int32Array;
  readonly arch: Uint8Array;
  /** Directed link (traffic/links.ts numbering on the walkable graph) and distance along it (m). */
  readonly link: Int32Array;
  readonly s: Float32Array;
  /** Which side of the edge (+1 right of the link's direction, -1 left) and the spread in the width. */
  readonly sign: Int8Array;
  readonly off: Float32Array;
  readonly v: Float32Array;
  readonly hint: Int32Array;
  readonly pose: Uint8Array;
  /** Seconds left in the current stay (0 = walking). */
  readonly timer: Float32Array;
  /** Goals left before the person goes in somewhere or leaves the window. */
  readonly goals: Uint8Array;
  readonly goalEdge: Int32Array;
  readonly goalS: Float32Array;
  readonly goalSpot: Int32Array;
  readonly goalX: Float32Array;
  readonly goalZ: Float32Array;
  /** A link chosen but not yet entered (waiting at a crossing), else -1. */
  readonly next: Int32Array;
  /** Drawn position and heading: follows the path point at walking pace (no jumps between paths). */
  readonly dispX: Float32Array;
  readonly dispZ: Float32Array;
  readonly dispH: Float32Array;
  /** 0 until the drawn position is first set. */
  readonly placed: Uint8Array;
  /** Hidden from view when last placed: placed every other tick with twice the step (peds/index.ts). */
  readonly far: Uint8Array;
  /** 1 when standing and drawn where they stand: placed again only every few ticks (peds/placing.ts). */
  readonly settled: Uint8Array;
  /** 1 while not moving this tick (waiting at a crossing, stuck): drawn standing. */
  readonly still: Uint8Array;
  /** Seconds waited at the current crossing. */
  readonly waitT: Float32Array;
  /** Making room for a vehicle on a shared surface (make-room.ts): 0 no vehicle, 1 stepping aside, 2 staying. */
  readonly room: Uint8Array;
  /** Offset (m) a person standing in a vehicle's way has stepped back by (peds/step-back.ts). */
  readonly asideX: Float32Array;
  readonly asideZ: Float32Array;
  /** The shift off a tram track under the path (m), looked up every few ticks (peds/placing.ts offTrack). */
  readonly trackX: Float32Array;
  readonly trackZ: Float32Array;
  /** Seconds in a vehicle's way without a break (AgentPool.nudge; peds/index.ts lets them leave). */
  readonly blockT: Float32Array;
  /** 1 + the busker this person listens to (peds/street-life.ts), or 0. */
  readonly hears: Int32Array;
  /** At an event (peds/gather.ts): 0 none, 1 evacuated resident, 2 onlooker; and the event id. */
  readonly role: Uint8Array;
  readonly roleEv: Int32Array;
  private readonly free: Int32Array;
  private freeTop = 0;

  constructor(cap: number) {
    this.cap = cap;
    this.alive = new Uint8Array(cap);
    this.slot = new Int32Array(cap).fill(-1);
    this.arch = new Uint8Array(cap);
    this.link = new Int32Array(cap);
    this.s = new Float32Array(cap);
    this.sign = new Int8Array(cap);
    this.off = new Float32Array(cap);
    this.v = new Float32Array(cap);
    this.hint = new Int32Array(cap);
    this.pose = new Uint8Array(cap);
    this.timer = new Float32Array(cap);
    this.goals = new Uint8Array(cap);
    this.goalEdge = new Int32Array(cap).fill(-1);
    this.goalS = new Float32Array(cap);
    this.goalSpot = new Int32Array(cap).fill(-1);
    this.goalX = new Float32Array(cap);
    this.goalZ = new Float32Array(cap);
    this.next = new Int32Array(cap).fill(-1);
    this.dispX = new Float32Array(cap);
    this.dispZ = new Float32Array(cap);
    this.dispH = new Float32Array(cap);
    this.placed = new Uint8Array(cap);
    this.far = new Uint8Array(cap);
    this.still = new Uint8Array(cap);
    this.settled = new Uint8Array(cap);
    this.waitT = new Float32Array(cap);
    this.room = new Uint8Array(cap);
    this.asideX = new Float32Array(cap);
    this.blockT = new Float32Array(cap);
    this.trackX = new Float32Array(cap);
    this.trackZ = new Float32Array(cap);
    this.asideZ = new Float32Array(cap);
    this.hears = new Int32Array(cap);
    this.role = new Uint8Array(cap);
    this.roleEv = new Int32Array(cap);
    this.free = new Int32Array(cap);
  }

  add(): number {
    let i: number;
    if (this.freeTop > 0) i = this.free[--this.freeTop]!;
    else if (this.n < this.cap) i = this.n++;
    else return -1;
    this.alive[i] = 1;
    this.hint[i] = 0;
    this.pose[i] = 0;
    this.timer[i] = 0;
    this.goalSpot[i] = -1;
    this.next[i] = -1;
    this.placed[i] = 0;
    this.far[i] = 0;
    this.still[i] = 0;
    this.settled[i] = 0;
    this.waitT[i] = 0;
    this.room[i] = 0;
    this.asideX[i] = 0;
    this.blockT[i] = 0;
    this.trackX[i] = 0;
    this.trackZ[i] = 0;
    this.asideZ[i] = 0;
    this.hears[i] = 0;
    this.role[i] = 0;
    this.live++;
    return i;
  }

  remove(i: number): void {
    if (!this.alive[i]) return;
    this.alive[i] = 0;
    this.slot[i] = -1;
    this.free[this.freeTop++] = i;
    this.live--;
  }
}

/** The drawn position follows the path point at up to this multiple of the walking speed. */
const FOLLOW = 1.8;
/** Beyond this (m) the drawn position snaps (a spawn, a jump), it does not walk there. */
const SNAP_M = 30;

/**
 * The drawn position of person i walks after the path point pt (x, y, z, heading) at up to FOLLOW ×
 * the walking speed: changing between a road's sidewalk and a footway, or a side, takes a few steps
 * instead of a jump. The heading is the way it moved. Returns whether it moved this tick.
 */
export function follow(P: Walkers, i: number, pt: Float64Array, dt: number): boolean {
  if (!P.placed[i]) {
    P.dispX[i] = pt[0]!;
    P.dispZ[i] = pt[2]!;
    P.dispH[i] = pt[3]!;
    P.placed[i] = 1;
    return false;
  }
  const dx = pt[0]! - P.dispX[i]!;
  const dz = pt[2]! - P.dispZ[i]!;
  const dist = Math.sqrt(dx * dx + dz * dz);
  if (dist > SNAP_M) {
    P.dispX[i] = pt[0]!;
    P.dispZ[i] = pt[2]!;
    P.dispH[i] = pt[3]!;
    return false;
  }
  if (dist < 0.005) return false;
  const max = (P.v[i]! * FOLLOW + 0.3) * dt;
  const f = dist <= max ? 1 : max / dist;
  P.dispX[i] = P.dispX[i]! + dx * f;
  P.dispZ[i] = P.dispZ[i]! + dz * f;
  // turn towards the motion, a little at a time (no snap when the path bends)
  let dh = Math.atan2(dz, dx) - P.dispH[i]!;
  if (dh > Math.PI) dh -= 2 * Math.PI;
  else if (dh < -Math.PI) dh += 2 * Math.PI;
  P.dispH[i] = P.dispH[i]! + dh * Math.min(1, 0.35 + 6 * dt);
  return true;
}
