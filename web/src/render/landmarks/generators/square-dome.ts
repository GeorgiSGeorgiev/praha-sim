// A dome on a square plan with its lantern (the National Museum).
import { shade, shifted, type Frame, type Geom, type Profile, type Rgb } from '../geom';
import { pairs, prism } from './roofs';

/** A dome on a square plan (cloister vault): four curved sides with gilt frames; a square open lantern on a
 * big one, a gilt ball and spike on a small one (the National Museum; proportions read off photos). */
export function squareDome(
  g: Geom,
  f: Frame,
  w: number,
  d: number,
  y0: number,
  y1: number,
  col: Rgb,
  lantern: number | undefined,
  gilt: Rgb,
): void {
  const h = y1 - y0;
  const prof = pairs([1, 0, 0.985, 0.2, 0.94, 0.4, 0.86, 0.58, 0.74, 0.75, 0.58, 0.88, 0.4, 0.96, 0.24, 1]);
  const abs: Profile = prof.map(([s, t]) => [s, y0 + t * h]);
  g.lathe(f, 4, w, d, abs, col, true);
  const at = (u: number, v: number, s: number, y: number) => {
    const q = shifted(f, (u * w * s * 1.006) / 2, (v * d * s * 1.006) / 2);
    return { x: q.x, y, z: q.z };
  };
  const t = Math.max(0.14, 0.02 * w);
  const line = (u: (s: number) => [number, number], k: number): void => {
    for (let i = 0; i + 1 < abs.length; i++) {
      const [s0, a] = abs[i]!;
      const [s1, b] = abs[i + 1]!;
      g.beam(at(...u(s0), s0, a), at(...u(s1), s1, b), k, gilt);
    }
  };
  for (const [u, v] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) line(() => [u, v], t * 1.7); // prettier-ignore
  for (const c of [-0.5, 0, 0.5])
    for (const [u, v] of [[c, 1], [c, -1], [1, c], [-1, c]] as const) line(() => [u, v], t * 0.6); // prettier-ignore
  for (const i of [0, 3]) {
    const [s, y] = abs[i]!;
    const c = [at(1, 1, s, y), at(-1, 1, s, y), at(-1, -1, s, y), at(1, -1, s, y)];
    for (let k = 0; k < 4; k++) g.beam(c[k]!, c[(k + 1) % 4]!, t, gilt);
  }
  if (lantern === undefined || lantern <= y1) return;
  const L = lantern - y1;
  const ball = (y: number, r: number): void =>
    g.lathe(
      f,
      8,
      2 * r,
      2 * r,
      pairs([0.3, y - r, 0.9, y - 0.5 * r, 1, y, 0.7, y + 0.7 * r, 0.15, y + r]),
      gilt,
    );
  if (w < 11) {
    g.lathe(
      f,
      8,
      0.12 * w,
      0.12 * w,
      pairs([1.6, y1 - 0.1, 1, y1 + 0.1 * L, 0.5, y1 + 0.3 * L, 0.3, y1 + 0.4 * L]),
      gilt,
    );
    ball(y1 + 0.48 * L, 0.1 * L);
    g.lathe(f, 6, 0.05 * L, 0.05 * L, pairs([1, y1 + 0.55 * L, 0, lantern]), gilt);
    return;
  }
  const lw = 0.26 * w;
  const dark = shade(col, 0.55);
  prism(g, f, 4, lw * 1.35, lw * 1.35, y1 - 0.5, y1 + 0.08 * L, dark);
  prism(g, f, 4, lw * 0.62, lw * 0.62, y1, y1 + 0.5 * L, [0.05, 0.07, 0.08]);
  for (const [u, v] of [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ] as const)
    // prettier-ignore
    prism(g, shifted(f, u * lw * 0.4, v * lw * 0.4), 4, lw * 0.22, lw * 0.22, y1, y1 + 0.46 * L, dark);
  for (const [u, v] of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ] as const)
    // prettier-ignore
    prism(g, shifted(f, u * lw * 0.42, v * lw * 0.42), 4, lw * 0.12, lw * 0.12, y1, y1 + 0.46 * L, dark);
  prism(g, f, 4, lw * 1.25, lw * 1.25, y1 + 0.46 * L, y1 + 0.52 * L, dark);
  g.lathe(
    f,
    4,
    lw,
    lw,
    pairs([1.05, y1 + 0.52 * L, 0.95, y1 + 0.58 * L, 0.6, y1 + 0.66 * L, 0.2, y1 + 0.7 * L]),
    gilt,
  );
  ball(y1 + 0.78 * L, 0.06 * L);
  g.lathe(f, 6, 0.04 * L, 0.04 * L, pairs([1, y1 + 0.82 * L, 0, lantern]), gilt);
}
