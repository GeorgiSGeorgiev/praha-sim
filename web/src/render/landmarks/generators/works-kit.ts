// Small shapes of the technical works: round pipes, bars and railings between two points.
import { shade, type Geom, type Rgb } from '../geom';

export type P3 = { x: number; y: number; z: number };

const ROUND = 10;

export function bar(g: Geom, a: P3, b: P3, t: number, c: Rgb): void {
  g.beam(a, b, t, c);
}

/** Two rails on posts between two points of a walkway's edge. */
export function rail(g: Geom, a: P3, b: P3, c: Rgb): void {
  const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const n = Math.max(1, Math.round(l / 1.6));
  const at = (t: number, h: number): P3 => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t + h,
    z: a.z + (b.z - a.z) * t,
  });
  for (let i = 0; i <= n; i++) g.beam(at(i / n, 0), at(i / n, 1.1), 0.06, c);
  for (const h of [0.55, 1.1]) g.beam(at(0, h), at(1, h), 0.06, c);
}

/**
 * A round pipe along points [x, z, y], `side` metres beside them. Its rings are mitred at the bends and
 * carried from one point to the next, so a pipe that turns down to the ground does not twist.
 */
export function tube(g: Geom, line: number[][], d: number, side: number, c: Rgb): void {
  const pts = line
    .map(([x, z, y]) => [x!, y!, z!])
    .filter((p, i, all) => i === 0 || Math.hypot(...p.map((v, k) => v - all[i - 1]![k]!)) > 0.02);
  if (pts.length < 2) return;
  const unit = (v: number[]): number[] => {
    const l = Math.hypot(...v) || 1;
    return v.map((q) => q / l);
  };
  const cross = (a: number[], b: number[]): number[] => [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  const way = pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    return unit(b.map((v, k) => v - a[k]!));
  });
  // sideways: level at the first level stretch, then carried along
  const first = way.find((t) => Math.abs(t[1]!) < 0.9) ?? [1, 0, 0];
  let across = unit(cross(first, [0, 1, 0]));
  let last: P3[] | null = null;
  const ends: P3[][] = [];
  pts.forEach((p, i) => {
    const t = way[i]!;
    const dot = across.reduce((s, v, k) => s + v * t[k]!, 0);
    across = unit(across.map((v, k) => v - dot * t[k]!));
    const up = cross(across, t);
    const ring: P3[] = [];
    for (let k = 0; k < ROUND; k++) {
      const a = (k / ROUND) * 2 * Math.PI;
      const [u, v] = [side + (Math.cos(a) * d) / 2, (Math.sin(a) * d) / 2];
      ring.push({
        x: p[0]! + across[0]! * u + up[0]! * v,
        y: p[1]! + across[1]! * u + up[1]! * v,
        z: p[2]! + across[2]! * u + up[2]! * v,
      });
    }
    if (last)
      for (let k = 0; k < ROUND; k++) {
        const n = (k + 1) % ROUND;
        const lit = Math.sin(((k + 0.5) / ROUND) * 2 * Math.PI);
        g.quad(last[k]!, ring[k]!, ring[n]!, last[n]!, shade(c, 0.94 + 0.06 * lit));
      }
    last = ring;
    if (i === 0 || i === pts.length - 1) ends.push(ring);
  });
  const [a, b] = ends as [P3[], P3[]];
  for (let k = 1; k < ROUND - 1; k++) {
    g.tri(a[0]!, a[k]!, a[k + 1]!, c);
    g.tri(b[0]!, b[k + 1]!, b[k]!, c);
  }
}
