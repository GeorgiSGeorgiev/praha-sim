// One slab under a multi-track railway bridge (tile line kind 5, pipeline pack/slabs.py): the outline of
// the bridge's track decks with the gaps between them closed. Drawn as a deck: a top a hair under the
// track ribbons (which keep their own strips and rails), deck-side walls round the edge and an
// underside seen from the street below. Any outline works, so it is the one bridge model for a
// railway over a street, however many tracks fan across it.
import earcut from 'earcut';
import { DECK_DEPTH, Mesh, sideWall, type RGB } from './ribbon-mesh';

/** The slab top lies this far under the track decks' surface, so their ribbons paint over it. */
const UNDER_TRACKS_M = 0.06;

/** `xs, zs, ys`: the outline (not closed) and its deck heights; `lift` as for the track decks. */
export function slab(
  m: Mesh,
  xs: number[],
  zs: number[],
  ys: number[],
  lift: number,
  top: RGB,
  side: RGB,
): void {
  const n = xs.length;
  if (n < 3) return;
  const flat = new Array<number>(2 * n);
  let area = 0;
  for (let i = 0; i < n; i++) {
    flat[2 * i] = xs[i]!;
    flat[2 * i + 1] = zs[i]!;
    const j = (i + 1) % n;
    area += xs[i]! * zs[j]! - xs[j]! * zs[i]!;
  }
  const tris = earcut(flat, undefined, 2);
  const y = ys.map((v) => v + lift - UNDER_TRACKS_M);
  for (const [ny, dy] of [
    [1, 0],
    [-1, -DECK_DEPTH],
  ] as const) {
    const v0 = m.v;
    for (let i = 0; i < n; i++) m.vert(xs[i]!, y[i]! + dy, zs[i]!, 0, ny, 0, ny > 0 ? top : side);
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t]!;
      let b = tris[t + 1]!;
      let c = tris[t + 2]!;
      // a triangle faces up (+y) when its (x, z) area is negative (x east, z south)
      const cross = (xs[b]! - xs[a]!) * (zs[c]! - zs[a]!) - (zs[b]! - zs[a]!) * (xs[c]! - xs[a]!);
      if (cross > 0 === ny > 0) [b, c] = [c, b];
      m.idx.push3(v0 + a, v0 + b, v0 + c);
    }
  }
  // walls face outwards: left of travel for a ring with positive (x, z) area
  const rx = [...xs, xs[0]!];
  const rz = [...zs, zs[0]!];
  sideWall(m, rx, rz, [...y, y[0]!], area > 0 ? 1 : -1, side);
}
