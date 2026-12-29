// Ribbon details: bridge parapets, steel rails on tracks and tunnel portals (round 8).
import { railing } from './footbridge';
import { type Mesh, type RGB, offsets, sideWall, strip } from './ribbon-mesh';

export const STEEL: RGB = [128, 128, 132];
export const PARAPET: RGB = [146, 140, 128]; // stone and concrete bridge walls
export const PARAPET_H = 1.1;
export const PARAPET_T = 0.4;
export const RAIL_W = 0.1; // rail head width drawn (m)
/** Half gauge (m) by rail class: standard 1435 mm; narrow gauge (the Petřín funicular is 1000 mm). */
export const HALF_GAUGE: Record<number, number> = {
  1: 0.7175,
  2: 0.7175,
  3: 0.7175,
  4: 0.7175,
  5: 0.5,
  6: 0.5,
};
// tunnel openings (m): a single-track railway tube is about 5.5-6 m wide and 7 m high at the crown
// (adjacent tracks give adjacent openings in one long headwall); a road tunnel spans its carriageway
// plus walkways, about 5.5 m clear
export const PORTAL_H_ROAD = 5.5;
export const PORTAL_H_RAIL = 7.0;
// an underpass's opening fits under the street over it, never lower than this (pack/portals.py MIN_OPEN)
export const PORTAL_MIN_ROAD = 4.2;
export const PORTAL_MIN_RAIL = 4.6;
export const PORTAL_W_RAIL = 5.8;
export const PORTAL_SIDE_ROAD = 2.0; // walkways and kerbs beside the carriageway inside the tube

/**
 * Parapets on both deck edges: an outer face, an inner face and a cap, `h` high and `t` thick.
 * `off` holds the deck edges (offsets of the centreline), `inner` the edges moved in by t.
 */
export function parapets(
  m: Mesh,
  off: Float64Array,
  inner: Float64Array,
  top: number[],
  h: number,
  c: RGB,
  sides: { left: boolean; right: boolean } = { left: true, right: true },
): void {
  const n = top.length;
  const up = top.map((y) => y + h);
  for (const [o, sign] of [
    [0, 1],
    [2, -1],
  ] as const) {
    if (!(sign > 0 ? sides.left : sides.right)) continue;
    const ox: number[] = [];
    const oz: number[] = [];
    const ix: number[] = [];
    const iz: number[] = [];
    for (let k = 0; k < n; k++) {
      ox.push(off[k * 4 + o]!);
      oz.push(off[k * 4 + o + 1]!);
      ix.push(inner[k * 4 + o]!);
      iz.push(inner[k * 4 + o + 1]!);
    }
    sideWall(m, ox, oz, up, sign, c, h); // outer face
    sideWall(m, ix, iz, up, -sign, c, h); // inner face, towards the deck
    const cap = new Float64Array(n * 4);
    for (let k = 0; k < n; k++) {
      const [lx, lz, rx, rz] = sign > 0 ? [ox[k]!, oz[k]!, ix[k]!, iz[k]!] : [ix[k]!, iz[k]!, ox[k]!, oz[k]!];
      cap[k * 4] = lx;
      cap[k * 4 + 1] = lz;
      cap[k * 4 + 2] = rx;
      cap[k * 4 + 3] = rz;
    }
    strip(m, cap, up, up, c);
  }
}

/** Railing class of a deck outline (pack/deck_outline.py): 1 = a railway bridge's low railing, 2 = posts and rails. */
const OUTLINE_RAILING = 1;
const OUTLINE_POSTS = 2;

/**
 * The railing of a whole bridge along its deck outline (line kind 7): the line is the outer edge, the
 * deck lies to the right of travel ((dz, -dx) is the left), `top` is the deck top under it.
 */
export function outlineParapet(m: Mesh, xs: number[], zs: number[], top: number[], cls: number): void {
  const n = xs.length;
  if (n < 2) return;
  if (cls === OUTLINE_POSTS) {
    const o = offsets(xs, zs, 0.1);
    railing(m, xs.map((_, k) => o[k * 4 + 2]!), xs.map((_, k) => o[k * 4 + 3]!), top, false); // prettier-ignore
    return;
  }
  const rail = cls === OUTLINE_RAILING;
  const t = rail ? 0.15 : PARAPET_T;
  const h = rail ? 1.0 : PARAPET_H;
  const off = new Float64Array(n * 4);
  const inner = new Float64Array(n * 4);
  const o = offsets(xs, zs, t);
  for (let k = 0; k < n; k++) {
    off[k * 4] = xs[k]!;
    off[k * 4 + 1] = zs[k]!;
    inner[k * 4] = o[k * 4 + 2]!;
    inner[k * 4 + 1] = o[k * 4 + 3]!;
  }
  parapets(m, off, inner, top, h, PARAPET, { left: true, right: false });
}

/** Two steel rails along a track centreline, at the given heights (LOD 0 only: they are 10 cm wide). */
export function rails(
  m: Mesh,
  xs: number[],
  zs: number[],
  ys: number[],
  halfGauge: number,
  railTop: number,
): void {
  const c = offsets(xs, zs, halfGauge);
  for (const side of [0, 2]) {
    const rx: number[] = [];
    const rz: number[] = [];
    for (let k = 0; k < xs.length; k++) {
      rx.push(c[k * 4 + side]!);
      rz.push(c[k * 4 + side + 1]!);
    }
    const off = offsets(rx, rz, RAIL_W / 2);
    const top = ys.map((y) => y + railTop);
    strip(m, off, top, top, STEEL);
  }
}
