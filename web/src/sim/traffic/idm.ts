// Intelligent Driver Model (Treiber, Hennecke & Helbing 2000): car-following acceleration.
// Parameters are typical urban values (estimates, not calibrated per vehicle class yet).

export const IDM = {
  /** max acceleration (m/s²) */
  a: 1.4,
  /** comfortable deceleration (m/s²) */
  b: 2.0,
  /** safe time headway (s) */
  T: 1.3,
  /** jam distance (m) */
  s0: 2.0,
  /** hard braking limit (m/s²) */
  bMax: 8.0,
};

/**
 * Acceleration for speed v (m/s), desired speed v0, bumper-to-bumper gap (m) to the leader and the
 * leader's speed vl. gap = Infinity for a free road.
 */
export function idmAccel(v: number, v0: number, gap: number, vl: number): number {
  const free = 1 - (v / Math.max(v0, 0.1)) ** 4;
  if (gap === Infinity) return IDM.a * free;
  const dv = v - vl;
  const sStar = IDM.s0 + Math.max(0, v * IDM.T + (v * dv) / (2 * Math.sqrt(IDM.a * IDM.b)));
  const g = Math.max(gap, 0.1);
  const acc = IDM.a * (free - (sStar / g) ** 2);
  return Math.max(acc, -IDM.bMax);
}

/** Ballistic update over dt: never a negative speed (a stopping vehicle stops where v reaches 0). */
export function integrate(v: number, acc: number, dt: number): [dv: number, ds: number] {
  const v1 = v + acc * dt;
  if (v1 >= 0) return [v1 - v, (v + v1) * 0.5 * dt];
  // stops within the step: distance to standstill
  return [-v, acc < 0 ? (v * v) / (-2 * acc) : 0];
}

/** Equilibrium speed for a spacing (front to front) on a road with desired speed v0. */
export function equilibriumSpeed(spacing: number, length: number, v0: number): number {
  const gap = spacing - length;
  if (gap <= IDM.s0) return 0;
  // solve free = (sStar/gap)² with dv = 0 by bisection (cheap, used only at spawn)
  let lo = 0;
  let hi = v0;
  for (let i = 0; i < 24; i++) {
    const v = (lo + hi) / 2;
    if (idmAccel(v, v0, gap, v) > 0) lo = v;
    else hi = v;
  }
  return lo;
}
