// Where a rally's stage stands on the event's streets (crowd-layer.ts).

/** A path of the course, a point every few metres (sim/events/course.ts). */
export interface Path {
  n: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  half: Float32Array;
}

/** x, z, heading, height (NaN: on the terrain). */
export type Front = [number, number, number, number];

interface Venue {
  x: number;
  z: number;
  paths: Path[] | null;
}

/** Where the stage stands and the way the crowd looks: the middle of the square, along its longer side. */
export function frontOf(e: Venue): Front | null {
  if (!e.paths) return null;
  let best: Front | null = null;
  let bestD = Infinity;
  let n = 0;
  let mx = 0;
  let mz = 0;
  for (const p of e.paths)
    for (let k = 0; k + 1 < p.n; k++) {
      n++;
      mx += p.x[k]!;
      mz += p.z[k]!;
      const d = Math.hypot(p.x[k]! - e.x, p.z[k]! - e.z);
      if (d >= bestD) continue;
      bestD = d;
      best = [p.x[k]!, p.z[k]!, Math.atan2(p.z[k + 1]! - p.z[k]!, p.x[k + 1]! - p.x[k]!), p.y[k]!];
    }
  if (best) {
    // the square's long axis, through the middle of its streets
    mx /= n;
    mz /= n;
    let xx = 0;
    let zz = 0;
    let xz = 0;
    for (const p of e.paths)
      for (let k = 0; k + 1 < p.n; k++) {
        const dx = p.x[k]! - mx;
        const dz = p.z[k]! - mz;
        xx += dx * dx;
        zz += dz * dz;
        xz += dx * dz;
      }
    let h = 0.5 * Math.atan2(2 * xz, xx - zz);
    const s = (e.x - mx) * Math.cos(h) + (e.z - mz) * Math.sin(h);
    best = [mx + Math.cos(h) * s, mz + Math.sin(h) * s, h, best[3]];
    // (looking away from the middle: the crowd has it behind)
    if (s < 0) h += Math.PI;
    best[2] = h;
  }
  return best;
}
