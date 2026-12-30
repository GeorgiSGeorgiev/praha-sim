// Where the things of a technical works stand: a plant spreads over sloping ground, so every row brings the
// height of the ground (or of the bridge deck) under it (pipeline landmarks/works.py `place`).
import type { Works } from '../../src/render/landmarks/types';

/** Is this point the foot of one of the works' own things? */
export function standsAt(works: Works[], x: number, y: number, z: number): boolean {
  const foot = (px: number, pz: number, ground: number, r: number): boolean =>
    y < ground + 0.3 && Math.hypot(px - x, pz - z) < r;
  return works.some(
    (w) =>
      (w.lamps ?? []).some((q) => foot(q.at[0], q.at[1], q.y, 0.5)) ||
      (w.tanks ?? []).some((q) => foot(q.at[0], q.at[1], q.foot, q.r + 0.5)) ||
      (w.pipes ?? []).some((q) => q.posts.some((p) => foot(p[0]!, p[1]!, p[2]!, 2.5))) ||
      // a bridge's trusses stand on the deck the bridge layer draws, at both ends
      (w.trusses ?? []).some((q) => [q.from, q.to].some((e) => foot(e[0], e[1], e[2], q.w))),
  );
}
