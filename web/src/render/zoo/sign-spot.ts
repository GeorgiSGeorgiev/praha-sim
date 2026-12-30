// Where the board of an enclosure stands: at one of the places where one looks in, with room for it before the wall or
// fence. No three.js here: tests/unit/zoo-signs.test.ts runs it bare.
import type { BarrierType, Enclosure, ZooFile } from './data';

/** Half the board's width (m), and the room its middle and its ends want to the nearest barrier or house. */
export const HALF_M = 0.46;
export const ROOM_M = 0.26;
/** How far before the place one stands at, towards the yard; the nearest first. */
const BEFORE_M = [0.42, 0.25, 0.1, -0.1, -0.3, -0.6, -0.9];
/** Half the thickness of a barrier as it is drawn (m); columns of basalt stand closer than boulders. */
export const thickOf = (type: BarrierType, basalt = false): number =>
  type === 'rocks' && basalt ? 0.45 : (THICK_M[type] ?? THIN_M);
const THICK_M: Partial<Record<BarrierType, number>> = { rocks: 1.15, wall: 0.24, logfence: 0.12 };
const THIN_M = 0.08;

/** From a point to the nearest of the stretches [x0, z0, x1, z1, half their thickness, ...]. */
export function room(near: readonly number[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < near.length; i += 5) {
    const [ax, az] = [near[i]!, near[i + 1]!];
    const [dx, dz] = [near[i + 2]! - ax, near[i + 3]! - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z) - near[i + 4]!);
  }
  return best;
}

/** The barriers of one enclosure as stretches. */
export function barriersOf(e: Pick<Enclosure, 'lines' | 'has'>): number[] {
  const out: number[] = [];
  for (const [type, , , l] of e.lines)
    for (let i = 0; i + 3 < l.length; i += 2)
      out.push(l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!, thickOf(type, !!e.has.basalt));
  return out;
}

/** Every barrier of the zoo and the outlines of its pavilions as stretches. */
export function obstacles(zoo: Pick<ZooFile, 'enclosures' | 'pavilions'>): number[] {
  const out: number[] = [];
  const add = (l: readonly number[], shut: boolean, half: number): void => {
    for (let i = 0; i + 3 < l.length; i += 2) out.push(l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!, half);
    if (shut && l.length > 5) out.push(l.at(-2)!, l.at(-1)!, l[0]!, l[1]!, half);
  };
  for (const e of zoo.enclosures)
    for (const [type, , , line] of e.lines) add(line, false, THICK_M[type] ?? THIN_M);
  for (const p of zoo.pavilions) add(p.ring, true, 0);
  return out;
}

/** The least room of a board standing at x, z and facing `face`: at its middle and both ends. */
export function roomOf(near: readonly number[], x: number, z: number, face: number): number {
  const [c, s] = [-Math.sin(face) * HALF_M, Math.cos(face) * HALF_M];
  return Math.min(room(near, x, z), room(near, x + c, z + s), room(near, x - c, z - s));
}

/** x, z and the way it faces, for each enclosure (null: nobody looks in there). */
export function signSpots(
  zoo: Pick<ZooFile, 'enclosures' | 'pavilions'>,
): ([number, number, number] | null)[] {
  const all = obstacles(zoo);
  return zoo.enclosures.map((e) => {
    if (!e.look.length) return null;
    const xs = e.look.map((l) => l[0]);
    const zs = e.look.map((l) => l[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs) - 3, Math.max(...xs) + 3, Math.min(...zs) - 3, Math.max(...zs) + 3]; // prettier-ignore
    const near: number[] = [];
    for (let i = 0; i < all.length; i += 5)
      if (Math.max(all[i]!, all[i + 2]!) > x0 && Math.min(all[i]!, all[i + 2]!) < x1 && Math.max(all[i + 1]!, all[i + 3]!) > z0 && Math.min(all[i + 1]!, all[i + 3]!) < z1) near.push(all[i]!, all[i + 1]!, all[i + 2]!, all[i + 3]!, all[i + 4]!); // prettier-ignore
    const first = Math.floor(e.look.length * 0.3);
    let best: [number, number, number] | null = null;
    let most = -Infinity;
    e.look.forEach((l, i) => {
      BEFORE_M.forEach((d, k) => {
        const [x, z, face] = [l[0] + d * Math.cos(l[2]), l[1] + d * Math.sin(l[2]), l[2] + Math.PI];
        const good = 10 * Math.min(ROOM_M, roomOf(near, x, z, face)) - 0.02 * Math.abs(i - first) - 0.1 * k;
        if (good > most) [most, best] = [good, [x, z, face]];
      });
    });
    return best;
  });
}
