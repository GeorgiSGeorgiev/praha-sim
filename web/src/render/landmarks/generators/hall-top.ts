// The upper storey of a concert hall with a hipped copper roof round a railed flat top (roof `deck-hip`):
// a rectangular block whose front may bow out (`bow_m`), as on the Rudolfinum. Its tiers go round the
// bowed front too. Sizes come from the record; the forms are our own.
import { shade, type Frame, type Rgb } from '../geom';
import type { LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import { paintTiers } from './tiers';
import { block, face, type Wall } from './wall';

const RAIL: Rgb = [0.035, 0.04, 0.045];
const SEGMENTS = 9;

/** The front edge of the block: points [u, v] from its left to its right end, bowed by `bow` metres. */
export function bowed(w: number, d: number, bow: number, n = SEGMENTS): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (2 * i) / n - 1;
    return [(t * w) / 2, d / 2 + bow * (1 - t * t)];
  });
}

export function hallTop(
  G: LandmarkGeoms,
  f: Frame,
  p: LandmarkPart,
  ground: number,
  y0: number,
  body: number,
  top: number,
  look: Look,
): void {
  const g = G.main;
  const bow = p.extra?.bow_m ?? 0;
  const [dw, dd] = [p.extra?.deck_w_m ?? 0.4 * p.w, p.extra?.deck_d_m ?? 0.4 * p.d];
  const at = (u: number, v: number, y: number) => ({
    x: f.x + u * f.rx + v * f.fx,
    y,
    z: f.z + u * f.rz + v * f.fz,
  });
  const front = bowed(p.w, p.d, bow);
  // the bowed front: its walls with the tiers, and the flat top between it and the block's straight edge
  for (let i = 0; i < SEGMENTS && bow > 0; i++) {
    const [a, b] = [front[i]!, front[i + 1]!];
    const [A, B] = [at(a[0], a[1], 0), at(b[0], b[1], 0)];
    const L = Math.hypot(B.x - A.x, B.z - A.z);
    const [ux, uz] = [(B.x - A.x) / L, (B.z - A.z) / L];
    let [nx, nz] = [-uz, ux];
    if (nx * f.fx + nz * f.fz < 0) [nx, nz] = [-nx, -nz];
    const wall: Wall = { ax: A.x, az: A.z, ux, uz, nx, nz, L };
    const flip = -uz * nx + ux * nz < 0;
    g.mirror = flip;
    face(g, wall, 0, L, 0, y0, body, look.wall);
    block(g, wall, 0, L, 0.5, body - 0.4, body + 0.05, look.trim);
    g.mirror = false;
    paintTiers(G, wall, ground, p.tiers?.map((t) => ({ ...t, bays: 1 })) ?? [], look);
  }
  // the roof: from the eaves (a hand over the walls) up to the flat top
  const e = 0.5;
  const eave: [number, number][] = [
    ...front.map(([u, v]): [number, number] => [u * (1 + (2 * e) / p.w), v + e]),
    [p.w / 2 + e, -p.d / 2 - e],
    [-p.w / 2 - e, -p.d / 2 - e],
  ];
  const deck = front
    .map(([u]): [number, number] => [(u * dw) / p.w, dd / 2 + 0.25 * bow * (1 - ((2 * u) / p.w) ** 2)])
    .concat([
      [dw / 2, -dd / 2],
      [-dw / 2, -dd / 2],
    ]);
  const n = eave.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [a, b, c, d] = [
      at(...eave[i]!, body + 0.05),
      at(...eave[j]!, body + 0.05),
      at(...deck[j]!, top),
      at(...deck[i]!, top),
    ];
    // the outline runs clockwise seen from above
    g.quad(d, c, b, a, look.roof);
    g.tri(at(0, 0, top), at(...deck[j]!, top), at(...deck[i]!, top), shade(look.roof, 0.62));
    // seams of the copper, a dark railing round the flat top
    if (i < SEGMENTS) G.near.beam(a, d, 0.1, shade(look.roof, 0.85));
    const [q, r] = [at(...deck[i]!, top + 1.1), at(...deck[j]!, top + 1.1)];
    g.beam(q, r, 0.12, RAIL);
    g.beam({ ...q, y: top + 0.6 }, { ...r, y: top + 0.6 }, 0.08, RAIL);
    g.beam({ ...q, y: top }, q, 0.14, RAIL);
  }
  // chimneys on the four corners of the block, a glazed lid in the middle of the flat top
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    // prettier-ignore
    const q = { ...f, ...at(u * (p.w / 2 - 0.6), v * (p.d / 2 - 0.6), 0) };
    g.box(q, 1.5, 1.5, body, body + 2.6, look.trim);
    g.box(q, 1.9, 1.9, body + 2.6, body + 2.95, look.trim);
  }
  g.box(f, dw * 0.45, dd * 0.3, top, top + 0.9, shade(look.roof, 0.5));
}
