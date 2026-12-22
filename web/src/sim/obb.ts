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
