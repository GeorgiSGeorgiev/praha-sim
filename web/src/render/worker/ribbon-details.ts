// Ribbon details: bridge parapets, steel rails on tracks and tunnel portals (round 8).
import { type Mesh, type RGB, offsets, sideWall, strip } from './ribbon-mesh';

export const STEEL: RGB = [128, 128, 132];
export const PARAPET: RGB = [146, 140, 128]; // stone and concrete bridge walls
export const PARAPET_H = 1.1;
export const PARAPET_T = 0.4;
export const PORTAL_STONE: RGB = [138, 132, 120];
export const PORTAL_DARK: RGB = [14, 14, 16];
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

/**
 * A tunnel portal where a road or track enters a long tunnel: a stone headwall across the line with a
 * dark arched opening, facing back along the approach. (px, py, pz) is the line end on the road
 * surface; (dx, dz) the unit direction into the tunnel.
 */
export function portal(
  m: Mesh,
  px: number,
  py: number,
  pz: number,
  dx: number,
  dz: number,
  w: number,
  h: number,
): void {
  const rx = -dz; // the viewer's right when looking into the tunnel
  const rz = dx;
  const face = (back: number, half: number, y0: number, y1: number, c: RGB, arch: number) => {
    const bx = px + dx * back;
    const bz = pz + dz * back;
    const v0 = m.v;
    const nx = -dx;
    const nz = -dz;
    m.vert(bx - rx * half, y0, bz - rz * half, nx, 0, nz, c);
    m.vert(bx + rx * half, y0, bz + rz * half, nx, 0, nz, c);
    m.vert(bx + rx * half, y1, bz + rz * half, nx, 0, nz, c);
    m.vert(bx - rx * half, y1, bz - rz * half, nx, 0, nz, c);
    m.idx.push3(v0, v0 + 1, v0 + 2);
    m.idx.push3(v0, v0 + 2, v0 + 3);
    if (arch > 0) {
      m.vert(bx, y1 + arch, bz, nx, 0, nz, c);
      m.idx.push3(v0 + 3, v0 + 2, v0 + 4);
    }
  };
  const half = w / 2;
  face(0.6, half + 2.6, py - 2, py + h + 2.6, PORTAL_STONE, 0); // headwall
  face(0.55, half, py - 0.1, py + h * 0.72, PORTAL_DARK, h * 0.28); // opening with a vaulted crown
}
