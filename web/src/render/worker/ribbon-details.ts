// Ribbon details: bridge parapets, steel rails on tracks and tunnel portals (round 8).
import { type Mesh, type RGB, offsets, sideWall, strip } from './ribbon-mesh';

export const STEEL: RGB = [128, 128, 132];
export const PARAPET: RGB = [146, 140, 128]; // stone and concrete bridge walls
export const PARAPET_H = 1.1;
export const PARAPET_T = 0.4;
export const RAIL_W = 0.1; // rail head width drawn (m)
export const RAIL_TOP = 0.1; // rails sit this far above the ballast ribbon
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

/** Two steel rails along a track centreline, at the given heights (LOD 0 only: they are 10 cm wide). */
export function rails(m: Mesh, xs: number[], zs: number[], ys: number[], halfGauge: number): void {
  const c = offsets(xs, zs, halfGauge);
  for (const side of [0, 2]) {
    const rx: number[] = [];
    const rz: number[] = [];
    for (let k = 0; k < xs.length; k++) {
      rx.push(c[k * 4 + side]!);
      rz.push(c[k * 4 + side + 1]!);
    }
    const off = offsets(rx, rz, RAIL_W / 2);
    const top = ys.map((y) => y + RAIL_TOP);
    strip(m, off, top, top, STEEL);
  }
}
