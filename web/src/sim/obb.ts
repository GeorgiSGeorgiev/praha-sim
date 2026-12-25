// Oriented rectangles (vehicle bodies) against each other: the exact overlap test.

/** Do two oriented rectangles (centre, heading, half length, half width) overlap? (separating axes) */
export function overlap(
  ax: number,
  az: number,
  ah: number,
  al: number,
  aw: number,
  bx: number,
  bz: number,
  bh: number,
  bl: number,
  bw: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const r = al + aw + bl + bw;
  if (dx * dx + dz * dz > r * r) return false;
  const ac = Math.cos(ah);
  const as = Math.sin(ah);
  const bc = Math.cos(bh);
  const bs = Math.sin(bh);
  // the four axes: a's length and width, b's length and width
  return (
    within(dx, dz, ac, as, ac, as, al, aw, bc, bs, bl, bw) &&
    within(dx, dz, -as, ac, ac, as, al, aw, bc, bs, bl, bw) &&
    within(dx, dz, bc, bs, ac, as, al, aw, bc, bs, bl, bw) &&
    within(dx, dz, -bs, bc, ac, as, al, aw, bc, bs, bl, bw)
  );
}

/** How far two bodies may reach into each other already (m), tried in turn: never deeper than now. */
const DEEP = [0, -0.1, -0.2, -0.35, -0.5, -0.8];

/**
 * A body at (x, z, h) comes into rectangle b by margin m; one that is that near already, seen from where it is
 * now (px, pz, ph), only if it goes nearer still.
 */
export function deeper(
  x: number,
  z: number,
  h: number,
  hl: number,
  hw: number,
  m: number,
  px: number,
  pz: number,
  ph: number,
  bx: number,
  bz: number,
  bh: number,
  bl: number,
  bw: number,
): boolean {
  if (!overlap(x, z, h, hl + m, hw + m, bx, bz, bh, bl, bw)) return false;
  if (!overlap(px, pz, ph, hl + m, hw + m, bx, bz, bh, bl, bw)) return true;
  for (const d of DEEP) {
    if (d >= m || overlap(px, pz, ph, hl + d, hw + d, bx, bz, bh, bl, bw)) continue;
    return overlap(x, z, h, hl + d - 0.02, hw + d - 0.02, bx, bz, bh, bl, bw);
  }
  return false;
}

/** The projections of both rectangles on axis (ux, uz) overlap. */
function within(
  dx: number,
  dz: number,
  ux: number,
  uz: number,
  ac: number,
  as: number,
  al: number,
  aw: number,
  bc: number,
  bs: number,
  bl: number,
  bw: number,
): boolean {
  const pa = al * Math.abs(ac * ux + as * uz) + aw * Math.abs(-as * ux + ac * uz);
  const pb = bl * Math.abs(bc * ux + bs * uz) + bw * Math.abs(-bs * ux + bc * uz);
  return Math.abs(dx * ux + dz * uz) <= pa + pb;
}
