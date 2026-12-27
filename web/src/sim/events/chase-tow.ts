// The wrecks of a chase are taken away before its streets open again (docs/film-shoots.md 6): a tow truck for each comes
// along the loop, stops beside it, lifts it onto its deck and drives off with it, as after a crash (traffic/load.ts). All of
// it follows from the time since the start, like the chase itself.
import { KIND } from '../kinds';
import { FLAG_DRAPE, FLAG_SOURCE } from '../protocol';
import type { SimWorld } from '../world';
import type { ActScript, Pose } from './chase';

/** Seconds after the last car has stopped that they set off; metres they come from and drive on. */
const AFTER_S = 5;
const COME_M = 80;
const GO_M = 110;
const MPS = 8;
const ACC = 2;
const RAMP_S = MPS / ACC;
const RAMP_M = (MPS * RAMP_S) / 2;
/** Slinging the wreck, lifting it over, and until it drives (s). */
const SLING_S = 7;
const LIFT_S = 9;
const OFF_S = 2;
/** The deck's height and its middle behind the truck's (m); how high the arm lifts a car over; the way beside the line. */
const DECK_M = 1.16;
const DECK_BACK_M = 1.35;
const OVER_M = 3.2;
const SIDE_M = 1.9;

const COME_S = (COME_M - RAMP_M) / MPS + RAMP_S;
const GO_S = RAMP_S + (GO_M - RAMP_M) / MPS;
/** From the end of the chase until the last wreck is gone (s). */
export const TOW_S = AFTER_S + COME_S + SLING_S + LIFT_S + OFF_S + GO_S;
/** From the end of the chase until a wreck is slung: its fire is out by then (s). */
export const SLUNG_S = AFTER_S + COME_S;

const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return u * u * (3 - 2 * u);
};
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Metres along the way of a truck `u` seconds after it set off; its stop is at 0. */
export function towAlong(u: number): number {
  const cruise = COME_S - RAMP_S;
  if (u < cruise) return -COME_M + MPS * Math.max(u, 0);
  if (u < COME_S) return -(ACC / 2) * (COME_S - u) ** 2;
  const g = u - COME_S - SLING_S - LIFT_S - OFF_S;
  if (g <= 0) return 0;
  return g < RAMP_S ? (ACC / 2) * g * g : RAMP_M + MPS * (g - RAMP_S);
}

/** Where truck k is `after` seconds after the end of the chase (null: not there). */
export function towPose(s: ActScript, k: number, after: number, out: Pose): Pose | null {
  const u = after - AFTER_S;
  if (u < 0 || after >= TOW_S) return null;
  const l = s.lost[k]!;
  const L = s.line;
  const stand = Math.min(L.n - GO_M - 2, l.i + l.slide / 2 + DECK_BACK_M);
  const i = stand + towAlong(u);
  const half = L.half[Math.round(stand)]!;
  return L.put(i, -l.side * Math.max(0, Math.min(SIDE_M, half - 1.4)), 0, out);
}

export class Tows {
  private readonly trucks: number[] = [];
  private readonly P: Pose = { x: 0, z: 0, h: 0 };
  private readonly W: Pose = { x: 0, z: 0, h: 0 };

  constructor(
    private readonly s: ActScript,
    private readonly owner: number,
  ) {}

  /** `t`: seconds since "action"; `wrecks`: the slots of the lost cars (−1: gone). */
  tick(w: SimWorld, t: number, dt: number, wrecks: number[]): void {
    const after = t - this.s.time;
    if (after < AFTER_S || !this.s.lost.length) return;
    const A = w.agents;
    for (let k = 0; k < this.s.lost.length; k++) {
      const p = towPose(this.s, k, after, this.P);
      if (this.trucks[k] === undefined)
        this.trucks[k] = p ? A.spawn(this.owner, KIND.tow, FLAG_DRAPE | FLAG_SOURCE) : -1;
      const truck = this.trucks[k]!;
      if (truck < 0) continue;
      if (!p) {
        // (the load goes with its truck)
        A.despawn(truck, true);
        this.trucks[k] = -1;
        if (wrecks[k]! >= 0) A.despawn(wrecks[k]!, true);
        wrecks[k] = -1;
        continue;
      }
      const o = truck * 4;
      A.vel[truck] =
        dt > 0 && A.pos[o] ? Math.min(MPS, Math.hypot(p.x - A.pos[o]!, p.z - A.pos[o + 2]!) / dt) : 0;
      A.set(truck, p.x, 0, p.z, p.h);
      if (wrecks[k]! >= 0) this.load(w, k, after - SLUNG_S, truck, wrecks[k]!, p);
    }
  }

  /** The wreck: where it lies, lifted over, on the deck. */
  private load(w: SimWorld, k: number, slung: number, truck: number, car: number, p: Pose): void {
    if (slung < 0) return;
    const A = w.agents;
    A.tow[truck] = car;
    const u = (slung - SLING_S) / LIFT_S;
    const lie = this.s.pose(2 + k, this.s.time, this.W);
    const over = smooth(0.25, 0.8, u);
    const lift = smooth(0, 0.35, u) * OVER_M + (DECK_M - OVER_M) * smooth(0.78, 1, u);
    let dh = wrap(p.h - lie.h);
    if (Math.abs(dh) > Math.PI / 2) dh -= Math.sign(dh) * Math.PI;
    const bx = p.x - Math.cos(p.h) * DECK_BACK_M;
    const bz = p.z - Math.sin(p.h) * DECK_BACK_M;
    A.set(car, lie.x + (bx - lie.x) * over, lift, lie.z + (bz - lie.z) * over, lie.h + dh * over);
  }

  /** The trucks that are still there leave. */
  end(w: SimWorld): void {
    for (const s of this.trucks) if (s >= 0) w.agents.despawn(s, true);
    this.trucks.length = 0;
  }
}
