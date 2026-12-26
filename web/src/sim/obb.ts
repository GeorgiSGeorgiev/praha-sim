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

/**
 * How far apart two oriented rectangles are (m), along the axis that shows it best; negative: how deep they are in
 * each other. (Past a corner a little less than the real distance.)
 */
export function apart(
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
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const ac = Math.cos(ah);
  const as = Math.sin(ah);
  const bc = Math.cos(bh);
  const bs = Math.sin(bh);
  const c = Math.abs(ac * bc + as * bs);
  const s = Math.abs(ac * bs - as * bc);
  return Math.max(
    Math.abs(dx * ac + dz * as) - al - bl * c - bw * s,
    Math.abs(dz * ac - dx * as) - aw - bl * s - bw * c,
    Math.abs(dx * bc + dz * bs) - bl - al * c - aw * s,
    Math.abs(dz * bc - dx * bs) - bw - al * s - aw * c,
  );
}

/** Two bodies that touch come no deeper into each other than this in one step (m). */
const CREEP_M = 1e-4;

/**
 * A body at (x, z, h) comes into rectangle b by margin m; one that is that near already, seen from where it is now
 * (px, pz, ph), only if they would touch, or go deeper into each other than they are. (In steps of 10 to 30 cm, as it
 * was, a car that touched another crept a step further each time, until it was right in it.)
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
  const dx = bx - x;
  const dz = bz - z;
  const r = hl + hw + bl + bw + 2 * m;
  if (dx * dx + dz * dz > r * r) return false;
  const next = apart(x, z, h, hl, hw, bx, bz, bh, bl, bw);
  if (next >= m) return false;
  const now = apart(px, pz, ph, hl, hw, bx, bz, bh, bl, bw);
  return now >= m || (next < 0 && next < now - CREEP_M);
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
