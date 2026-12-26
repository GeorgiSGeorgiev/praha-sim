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
  /** Drawn position and heading: walks after the path point (walking.ts; no jumps between paths). */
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
  readonly trackToX: Float32Array;
  readonly trackToZ: Float32Array;
  /** Seconds in a vehicle's way without a break (AgentPool.nudge; peds/index.ts lets them leave). */
  readonly blockT: Float32Array;
  /** Walking (walking.ts): speed (m/s), turning (rad/s), 1 on the move, and the weather's share of the pace. */
  readonly spd: Float32Array;
  readonly turn: Float32Array;
  readonly goes: Uint8Array;
  readonly pace: Float32Array;
  /** How they really moved last (m/s). */
  readonly velX: Float32Array;
  readonly velZ: Float32Array;
  /** Their place on the way when last placed, and the way they want to go. */
  readonly toX: Float32Array;
  readonly toZ: Float32Array;
  readonly wishH: Float32Array;
  /** Feeling their way along a wall or a vehicle: for how long still (s), and which way that goes. */
  readonly feelT: Float32Array;
  readonly feelH: Float32Array;
  /** It is a vehicle (bodies.ts): which way round (±1; 2 not said yet), and for how long (s). */
  readonly car: Int8Array;
  readonly carT: Float32Array;
  /** Passing others (avoid.ts): turned off their way by (rad), share of the pace, the side kept and for how long. */
  readonly dev: Float32Array;
  readonly slow: Float32Array;
  readonly side: Int8Array;
  readonly sideT: Float32Array;
  /** ... seconds held up by them, and moving apart from who is too near (m/s). */
  readonly jamT: Float32Array;
  readonly sepX: Float32Array;
  readonly sepZ: Float32Array;
  /** Where across the walkway they walk now (m right of its line), on link latOf - 1; how far beside it they are. */
  readonly latNow: Float32Array;
  readonly latOf: Int32Array;
  readonly across: Float32Array;
  /** Seconds a walking person has stood (drawn standing after a moment; placing.ts). */
  readonly slowT: Float32Array;
  /** Held off a wall or a stall (peds/solids.ts): which way round it (±1, 0 free), and for how long (s). */
  readonly round: Int8Array;
  readonly heldT: Float32Array;
  /** Where the gap between standing cars is they go over a zebra by (m to the right of its line; NaN none). */
  readonly gap: Float32Array;
  /** 1 + the link on which something stood in their way: they keep to its middle there. */
  readonly tight: Int32Array;
  /** The corner ahead (corners.ts): 1 + the link it ends, the link after it, and what is left out of both (m). */
  readonly cutOf: Int32Array;
  readonly cutTo: Int32Array;
  readonly cutA: Float32Array;
  readonly cutB: Float32Array;
  /** Seconds a person who has decided to cross still goes (crossings without lights). */
  readonly goT: Float32Array;
  /** How far (m) the drawn position is from its place on the way (walking.ts). */
  readonly lag: Float32Array;
  /** Where they came into the scene (m): a door or a street (journey.ts). */
  readonly bornX: Float32Array;
  readonly bornZ: Float32Array;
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
    this.trackToX = new Float32Array(cap);
    this.trackToZ = new Float32Array(cap);
    this.asideZ = new Float32Array(cap);
    this.spd = new Float32Array(cap);
    this.turn = new Float32Array(cap);
    this.pace = new Float32Array(cap);
    this.velX = new Float32Array(cap);
    this.velZ = new Float32Array(cap);
    this.toX = new Float32Array(cap);
    this.toZ = new Float32Array(cap);
    this.wishH = new Float32Array(cap);
    this.feelT = new Float32Array(cap);
    this.feelH = new Float32Array(cap);
    this.dev = new Float32Array(cap);
    this.slow = new Float32Array(cap);
    this.sideT = new Float32Array(cap);
    this.jamT = new Float32Array(cap);
    this.sepX = new Float32Array(cap);
    this.sepZ = new Float32Array(cap);
    this.latNow = new Float32Array(cap);
    this.across = new Float32Array(cap);
    this.slowT = new Float32Array(cap);
    this.goes = new Uint8Array(cap);
    this.car = new Int8Array(cap);
    this.carT = new Float32Array(cap);
    this.side = new Int8Array(cap);
    this.latOf = new Int32Array(cap);
    this.round = new Int8Array(cap);
    this.heldT = new Float32Array(cap);
    this.tight = new Int32Array(cap);
    this.gap = new Float32Array(cap).fill(NaN);
    this.cutOf = new Int32Array(cap);
    this.cutTo = new Int32Array(cap);
    this.cutA = new Float32Array(cap);
    this.cutB = new Float32Array(cap);
    this.goT = new Float32Array(cap);
    this.lag = new Float32Array(cap);
    this.bornX = new Float32Array(cap);
    this.bornZ = new Float32Array(cap);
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
    this.spd[i] = 0;
    this.turn[i] = 0;
    this.goes[i] = 0;
    this.velX[i] = 0;
    this.velZ[i] = 0;
    this.feelT[i] = 0;
    this.car[i] = 0;
    this.dev[i] = 0;
    this.side[i] = 0;
    this.sideT[i] = 0;
    this.jamT[i] = 0;
    this.sepX[i] = 0;
    this.sepZ[i] = 0;
    this.latOf[i] = 0;
    this.across[i] = 0;
    this.slowT[i] = 0;
    this.pace[i] = 1;
    this.slow[i] = 1;
    this.round[i] = 0;
    this.heldT[i] = 0;
    this.tight[i] = 0;
    this.gap[i] = NaN;
    this.cutOf[i] = 0;
    this.goT[i] = 0;
    this.lag[i] = 0;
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
