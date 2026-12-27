// The car that races a boat along the quay (user 2026-12-27: a second chase for the stunt film, down on the Náplavka;
// what happens in it: data/curated/film_scenes.B.yaml). One way along the river: the camera car ahead, the muscle car,
// beside it on the water a boat without a crew. The roof of the car is blown off, a cable flies over to the boat, and
// the one who stands in the car is lifted off by a parachute and comes down on the deck. Plain arithmetic from the
// time since the start; the boat, the roof and the rider are drawn by render/street/river-fx.ts from the same script.
import { KIND } from '../kinds';
import { type ActScript, Line, type Pose } from './chase';

/** Metres from the ends of the line: the muscle car, the camera car ahead of it. */
const START_M = [10, 24] as const;
const END_M = [26, 9] as const;
const EASE_S = 6;
/** Shares of the way: the roof, the cable, the lift; seconds in the air. */
const ROOF = 0.3;
const CABLE = 0.45;
const LIFT = 0.58;
export const FLY_S = 6.5;
/** The boat keeps so far ahead of the car (m). */
const BOAT_M = 7;

export class RiverScript implements ActScript {
  readonly line: Line;
  readonly lost = [];
  readonly cues = [];
  readonly kinds = [KIND.muscle, KIND.suv];
  readonly paints = [-1, 1];
  readonly time: number;
  /** Seconds after "action". */
  readonly roof: number;
  readonly cable: number;
  readonly lift: number;

  constructor(
    track: readonly number[],
    private readonly river: number,
  ) {
    const L = (this.line = new Line(track, true));
    const [a, b] = [L.t[START_M[0]]!, L.t[L.n - END_M[0]]!];
    this.time = b - a + EASE_S;
    const at = (share: number): number => L.t[Math.round(L.n * share)]! - a + EASE_S / 2;
    [this.roof, this.cable, this.lift] = [at(ROOF), at(CABLE), at(LIFT)];
  }

  /** The kind of car k at time t: without its roof once that is off. */
  kindAt(k: number, t: number): number {
    return k === 0 && t >= this.roof ? KIND.muscleOpen : this.kinds[k]!;
  }

  private along(k: number, t: number): number {
    const L = this.line;
    const from = L.t[START_M[k]!]!;
    const to = L.t[L.n - END_M[k]!]!;
    const u = Math.max(0, t);
    let T = from + (u < EASE_S ? (u * u) / (2 * EASE_S) : u - EASE_S / 2);
    if (to - T < EASE_S / 2) {
      const e = u - (to - from);
      T = e >= EASE_S ? to : to - (EASE_S - e) ** 2 / (2 * EASE_S);
    }
    return L.at(T);
  }

  pose(k: number, t: number, out: Pose): Pose {
    return this.line.put(this.along(k, t), 0, 0, out);
  }

  /** The boat, on the water beside the car. */
  boat(t: number, out: Pose): Pose {
    return this.line.put(Math.min(this.line.n - 1, this.along(0, t) + BOAT_M), this.river, 0, out);
  }

  /** The rider: 0 in the car … 1 on the deck; between them in the air. */
  over(t: number): number {
    const u = Math.min(1, Math.max(0, (t - this.lift) / FLY_S));
    return u * u * (3 - 2 * u);
  }
}
