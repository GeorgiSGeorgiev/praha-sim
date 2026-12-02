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
