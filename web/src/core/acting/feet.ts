// Feet that stand: a foot put down stays where it is in the world until the body has gone too far from it, then it
// steps to where the body will be. Walking, running, stumbling and shuffling in a fight all come out of this one rule,
// so a sole never slides over the ground.
import { ANKLE_Y } from './rig';

export interface Foot {
  x: number;
  z: number;
  /** Over the ground, the toe down (rad). */
  up: number;
  toe: number;
  /** Seconds in the air, of how many; from where to where. */
  s: number;
  of: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** The toe as it left the ground. */
  toe0: number;
}
export const newFoot = (): Foot => ({
  x: 0,
  z: 0,
  up: 0,
  toe: 0,
  s: 0,
  of: 0,
  x0: 0,
  z0: 0,
  x1: 0,
  z1: 0,
  toe0: 0,
});

/** Where the body is and goes: `at(s)` its place `s` seconds on, and where that foot would stand then. */
export type Ahead = (s: number, right: boolean) => readonly [number, number];

/** How high the ankle is over its height at rest when the heel comes up. */
const tipped = (toe: number): number => 0.15 * Math.sin(Math.max(0, toe)) + ANKLE_Y * (Math.cos(toe) - 1);
const smooth = (t: number): number => t * t * (3 - 2 * t);

export function place(f: Foot, x: number, z: number): void {
  f.x = f.x0 = f.x1 = x;
  f.z = f.z0 = f.z1 = z;
  f.s = f.of = f.up = f.toe = f.toe0 = 0;
}

/** One foot over `dt`; `o`: the other one; `v`, `dx`, `dz`: how fast and which way the body goes; `long`: a step (m). */
export function step(
  f: Foot,
  o: Foot,
  right: boolean,
  dt: number,
  v: number,
  dx: number,
  dz: number,
  ahead: Ahead,
  /** How far along the way from a place there is a tread to stand on (m; 0: right there). */
  hold: (x: number, z: number) => number = () => 0,
): void {
  const run = Math.min(1, Math.max(0, (v - 1.9) / 1.3));
  const half = v < 0.5 ? 0.02 : Math.min(0.31, 0.2 + 0.1 * v) + 0.14 * run;
  if (f.of > 0) {
    f.s += dt;
    const t = Math.min(1, f.s / f.of);
    // (the end of the step moves with the body, less and less)
    const [ex, ez] = ahead(Math.max(0, f.of - f.s), right);
    const w = t < 0.75 ? 0.35 : 0;
    if (w) {
      const go = half + hold(ex + dx * half, ez + dz * half);
      f.x1 += (ex + dx * go - f.x1) * w;
      f.z1 += (ez + dz * go - f.z1) * w;
    }
    const u = smooth(t);
    f.x = f.x0 + (f.x1 - f.x0) * u;
    f.z = f.z0 + (f.z1 - f.z0) * u;
    const far = Math.min(1, Math.hypot(f.x1 - f.x0, f.z1 - f.z0) / 0.5);
    const heel = f.toe0 + (0.9 * far - f.toe0) * Math.min(1, t * 4);
    f.toe = heel * (1 - smooth(Math.min(1, t * 1.7))) - 0.22 * far * smooth(Math.max(0, t * 2 - 1));
    f.up =
      (0.05 + 0.05 * far + 0.13 * run) * Math.sin(Math.PI * t) ** 0.8 * (0.4 + 0.6 * far) + tipped(f.toe);
    if (t >= 1) {
      f.of = f.s = 0;
      f.up = tipped(f.toe);
    }
    return;
  }
  // it stands: the heel comes up as the body goes over it, the toe down after landing
  const [x, z] = ahead(0, right);
  const [ox, oz] = [x - f.x, z - f.z];
  const behind = ox * dx + oz * dz;
  const roll = v < 0.5 ? 0 : Math.min(1, Math.max(0, (behind + half * 0.1) / (half * 1.1)));
  const want = 0.6 * roll * roll;
  f.toe += (want - f.toe) * Math.min(1, dt * 14);
  f.up = tipped(f.toe);
  const off = Math.hypot(ox, oz);
  const free = o.of === 0 || (run > 0.5 && o.s / o.of > 0.62) || o.s / o.of > 0.93;
  const go = v < 0.5 ? off > 0.13 : behind > half || off > half + 0.16;
  if (!go || (!free && off < half + 0.2)) return;
  f.s = 0;
  f.toe0 = f.toe;
  f.of = v < 0.5 ? 0.24 + 0.2 * Math.min(1, off) : Math.min(0.5, Math.max(0.17, (half * 2 * (1 + 0.45 * run)) / v * 0.92)); // prettier-ignore
  [f.x0, f.z0] = [f.x, f.z];
  const [ex, ez] = ahead(f.of, right);
  const long = half + hold(ex + dx * half, ez + dz * half);
  f.x1 = ex + dx * long;
  f.z1 = ez + dz * long;
}
