// Building outlines (x, z pairs) and points near them: shared by the fire service's stands and jets in
// the worker and by the water and ladders drawn (render/fx).

/**
 * The point of the outline nearest (ux, uz), moved `shift` × the edge's length along that edge (clamped
 * to it), into out[0], out[1]; the edge's direction along it in out[2], out[3] when there is room.
 * Without an outline: the building's centre. Returns the distance to the unshifted point.
 */
export function nearestOnRing(
  ring: readonly number[],
  cx: number,
  cz: number,
  ux: number,
  uz: number,
  shift: number,
  out: Float64Array,
): number {
  const n = ring.length >> 1;
  out[0] = cx;
  out[1] = cz;
  if (n < 2) return Math.hypot(cx - ux, cz - uz);
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const ax = ring[2 * i]!;
    const az = ring[2 * i + 1]!;
    const bx = ring[2 * ((i + 1) % n)]!;
    const bz = ring[2 * ((i + 1) % n) + 1]!;
    const ex = bx - ax;
    const ez = bz - az;
    const l2 = ex * ex + ez * ez;
    if (l2 < 1e-6) continue;
    const f = Math.min(Math.max(((ux - ax) * ex + (uz - az) * ez) / l2, 0), 1);
    const px = ax + ex * f;
    const pz = az + ez * f;
    const d = (px - ux) ** 2 + (pz - uz) ** 2;
    if (d < best) {
      best = d;
      const g = shift ? Math.min(Math.max(f + shift, 0.05), 0.95) : f;
      out[0] = ax + ex * g;
      out[1] = az + ez * g;
    }
  }
  return Math.sqrt(best);
}
