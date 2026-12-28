// Emergency calls (M6): an event (a fire, later others) opens a call with the units it needs; the
// traffic system answers it with a scene (traffic/scenes.ts: units dispatched by travel time, driving
// with blue lights, the police closing the street once they are on site) and reports back when the
// units are there. The event ends the call; the units then drive on and the street opens again.
// Plain state shared through the world: no system imports another.

export const CALL_FIRE = 1;
/** A dark junction in a power outage: a police officer directs the traffic (events/outage.ts). */
export const CALL_OUTAGE = 2;

export interface Call {
  readonly id: number;
  readonly type: number;
  /** Where help is needed (scene x, z): the units go to the street point nearest it. */
  readonly x: number;
  readonly z: number;
  /** Unit kinds to send (KIND.*), in dispatch order. */
  readonly kinds: readonly number[];
  /** Agent time it was made (s). */
  readonly t0: number;
  /** Set by traffic: answered (a scene is open), units on site, the first one's arrival (agent s, NaN). */
  answered: boolean;
  /** Set by the event: the building's outline (x, z pairs), for stands on all its sides (a fire). */
  outline?: readonly number[];
  /** ... and which building it is (index in the fire data) and its height (m): water must reach it. */
  building?: number;
  height?: number;
  onSite: number;
  /** Per unit of `kinds`: it is on site, drawn where the scene can be seen (set by traffic). */
  shown: boolean[];
  firstOnSite: number;
  /**
   * Set by traffic, per unit of `kinds`: the post it comes from (name), its travel time (s), the
   * lowest travel time of any post of its service (s; busy or not) and when it got there (agent s of
   * traffic's clock, NaN on the way).
   */
  posts: string[];
  travel: number[];
  bestTravel: number[];
  arrived: number[];
  /** Set by traffic, per unit: its agent slot while its vehicle is drawn (the jets aim from it), else -1. */
  slots: number[];
  /** Set by the event: help is no longer needed (the units leave, the street opens). */
  ended: boolean;
  /** The police close the street round the scene once help is there (a fire), or not (an officer). */
  readonly closeStreet: boolean;
}

const BLUE_MAX = 24;

export class Calls {
  readonly list: Call[] = [];
  /** Traffic's agent clock (s), set every tick: compare with a call's `arrived`. */
  now = 0;
  /** Vehicles driving with blue lights now (traffic/corridor.ts): x, z, heading each; people let them pass. */
  readonly blue = new Float32Array(3 * BLUE_MAX);
  /** … and which agents they are (audio/world.ts asks). */
  readonly blueId = new Uint32Array(BLUE_MAX);
  blueN = 0;
  private nextId = 1;

  /** One with blue lights comes this way within r m of (x, z). */
  blueComing(x: number, z: number, r: number): boolean {
    for (let k = 0; k < this.blueN; k++) {
      const dx = x - this.blue[3 * k]!;
      const dz = z - this.blue[3 * k + 1]!;
      const h = this.blue[3 * k + 2]!;
      const d = Math.hypot(dx, dz);
      if (d < r && dx * Math.cos(h) + dz * Math.sin(h) > 0.5 * d) return true;
    }
    return false;
  }

  open(type: number, x: number, z: number, kinds: readonly number[], t0: number, closeStreet = true): Call {
    const c: Call = {
      id: this.nextId++,
      type,
      x,
      z,
      kinds: kinds.slice(),
      t0,
      answered: false,
      onSite: 0,
      shown: [],
      firstOnSite: NaN,
      posts: [],
      travel: [],
      bestTravel: [],
      arrived: [],
      slots: [],
      ended: false,
      closeStreet,
    };
    this.list.push(c);
    return c;
  }

  /** Drops calls that have ended and were closed by traffic (or never answered). */
  prune(): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const c = this.list[k]!;
      if (c.ended && !c.answered) this.list.splice(k, 1);
    }
  }
}
