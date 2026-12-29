// What stands in the enclosures: rocks, trunks, dead trees, racks, climbing frames, burrows, shelters, the net over an
// aviary, ditches and pools.
import { ShapeUtils, Vector2 } from 'three';
import type { GroundAt } from './barriers';
import { hash, MAT, SHEET, type Sheets, type Solid, type V3 } from './build';
import { LIMB_R, LIMBS, PLATFORM_R, PLATFORMS, type Enclosure, type Prop } from './data';

const BARK = 0x6d5a47;
const PALE = 0xa89a85;
const TIMBER = 0x86694a;
const STONE = 0x9a9080;

export function prop(S: Solid, k: Prop, ground: GroundAt, i: number, forms: ReadonlySet<string>): void {
  const [kind, x, z, a, size] = k;
  const y = ground(x, z);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const seed = Math.round(x * 13 + z * 7) + i;
  switch (kind) {
    case 'rock':
      if (forms.has('elephant') && size > 0.6) {
        // Údolí slonů: pillars of sandstone blocks laid on each other
        S.paint(0xc2a273, MAT.rock, 0.85 + 0.25 * hash(seed));
        let up = 0;
        for (let k = 0, n = 2 + Math.floor(3 * hash(seed, 9)); k < n; k++) {
          const h = 0.5 + 0.35 * hash(seed, k + 11);
          const w = size * (1.5 - 0.12 * k) * (0.85 + 0.25 * hash(seed, k + 21));
          S.box(x, y + up - (k ? 0 : 0.5), z, a + 0.5 * hash(seed, k + 31), w, h + (k ? 0 : 0.5), w * 0.8);
          up += h;
        }
        break;
      }
      S.paint(STONE, MAT.rock, 0.75 + 0.45 * hash(seed));
      S.boulder(x, y, z, size, seed, 0.55 + 0.4 * hash(seed, 2), 0.8 + 0.4 * hash(seed, 6));
      break;
    case 'trunk': {
      const r = 0.13 + 0.1 * hash(seed);
      const [p, q] = [-size / 2, size / 2].map((t): V3 => [x + c * t, ground(x + c * t, z + s * t) + r * 0.75, z + s * t]); // prettier-ignore
      S.paint(hash(seed, 4) > 0.4 ? BARK : PALE, MAT.wood, 0.85 + 0.3 * hash(seed, 5));
      S.pole(p!, q!, r, r * 0.6, 8);
      for (let j = 0; j < 3; j++) {
        const t = 0.25 + 0.25 * j;
        const o: V3 = [p![0] + (q![0] - p![0]) * t, p![1] + (q![1] - p![1]) * t, p![2] + (q![2] - p![2]) * t];
        const e = hash(seed, j + 7) * 2 - 1;
        S.pole(o, [o[0] - s * e * 0.7 + c * 0.3, o[1] + 0.25 + 0.4 * hash(seed, j), o[2] + c * e * 0.7 + s * 0.3], r * 0.35, r * 0.12, 5); // prettier-ignore
      }
      break;
    }
    case 'snag': {
      S.paint(PALE, MAT.wood, 0.85 + 0.2 * hash(seed));
      const lean = 0.05 * size;
      const top: V3 = [x + c * lean, y + size, z + s * lean];
      S.pole([x, y - 0.3, z], [x + (c * lean) / 2, y + size / 2, z + (s * lean) / 2], 0.19, 0.14, 8, false);
      S.pole([x + (c * lean) / 2, y + size / 2, z + (s * lean) / 2], top, 0.14, 0.06, 7);
      for (const [h, t] of LIMBS) {
        const at: V3 = [x + c * lean * h, y + size * h - 0.35, z + s * lean * h];
        // the limb ends just past the place where one sits
        const [ex, ez] = [Math.cos(a + t), Math.sin(a + t)];
        const seat: V3 = [x + LIMB_R * ex, y + size * h - 0.05, z + LIMB_R * ez];
        S.pole(at, seat, 0.075, 0.055, 6, false);
        S.pole(seat, [x + (LIMB_R + 0.5) * ex, y + size * h + 0.05, z + (LIMB_R + 0.5) * ez], 0.055, 0.02, 5);
      }
      break;
    }
    case 'feed': {
      if (forms.has('giraffe')) {
        // a rack at the height of their heads
        S.paint(TIMBER, MAT.wood);
        S.pole([x, y - 0.4, z], [x, y + 3.6, z], 0.12, 0.1, 7);
        S.box(x, y + 2.9, z, a, 1.3, 0.7, 0.8);
        S.paint(0xa89a4e, MAT.thatch);
        S.box(x, y + 3.55, z, a, 1.1, 0.22, 0.6);
        break;
      }
      // a rack of hay under a small roof
      const w = 1.5 * size;
      S.paint(TIMBER, MAT.wood);
      const h = 1.5 * Math.max(0.6, size);
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const [px, pz] = [x + c * u * w * 0.5 - s * v * 0.32 * w, z + s * u * w * 0.5 + c * v * 0.32 * w];
        S.pole([px, y - 0.3, pz], [px, y + h, pz], 0.045, 0.045, 5);
      } // prettier-ignore
      S.box(x, y + h * 0.35, z, a, w, 0.06, 0.5 * w);
      S.paint(0xa59650, MAT.thatch);
      S.box(x, y + h * 0.35 + 0.06, z, a, w * 0.9, h * 0.3, 0.42 * w);
      S.paint(0x6f5a43, MAT.wood);
      roof(S, x, y + h, z, a, w * 1.25, w * 0.95, 0.35 * h);
      break;
    }
    case 'climb': {
      for (const [k2, [h, t]] of PLATFORMS.entries()) {
        const [px, pz] = [x + PLATFORM_R * Math.cos(a + t), z + PLATFORM_R * Math.sin(a + t)];
        const g = ground(px, pz);
        const top = y + size * h;
        S.paint(BARK, MAT.wood, 0.9 + 0.2 * hash(seed, k2));
        S.pole([px, g - 0.4, pz], [px, top + (k2 === 2 ? 0.9 : 0.35), pz], 0.11, 0.09, 7);
        S.paint(TIMBER, MAT.wood, 1.05);
        for (let j = -1; j <= 1; j++)
          S.box(px - s * j * 0.3, top - 0.07, pz + c * j * 0.3, a, 1.05, 0.07, 0.26);
        // a beam up to the next platform, and a rope
        const [h2, t2] = PLATFORMS[(k2 + 1) % 3]!;
        const q: V3 = [
          x + PLATFORM_R * Math.cos(a + t2),
          y + size * h2 - 0.1,
          z + PLATFORM_R * Math.sin(a + t2),
        ];
        S.paint(BARK, MAT.wood, 0.95);
        if (k2 < 2) S.pole([px, top - 0.1, pz], q, 0.06, 0.06, 6, false);
        else {
          S.paint(0x9c8558, MAT.plain);
          const m: V3 = [(px + q[0]) / 2, (top + q[1]) / 2 - 0.3 * size * 0.4, (pz + q[2]) / 2];
          S.pole([px, top, pz], m, 0.025, 0.025, 4, false);
          S.pole(m, q, 0.025, 0.025, 4, false);
        }
      }
      break;
    }
    case 'burrow': {
      S.paint(0x7c6345, MAT.rock, 0.9);
      S.boulder(x, y - 0.12, z, 0.55 * Math.max(size, 0.6), seed, 0.45, 1.2);
      S.paint(0x0d0a08, MAT.plain);
      const r = 0.17;
      const m: V3 = [x + c * 0.5, y + 0.16, z + s * 0.5];
      S.pole([m[0] - c * 0.12, m[1], m[2] - s * 0.12], m, r, r * 0.95, 8);
      break;
    }
    case 'tier': {
      const [p, q] = [-size / 2, size / 2].map((t): V3 => [x + c * t, ground(x + c * t, z + s * t) + 0.04, z + s * t]); // prettier-ignore
      S.paint(0x6e543a, MAT.wood, 0.85 + 0.25 * hash(seed));
      S.pole(p!, q!, 0.09, 0.08, 6);
      break;
    }
    case 'shelter': {
      // an open hut on posts with a closed back
      const [w, d] = [size, size * 0.7];
      const high = forms.has('elephant') ? 4.6 : forms.has('giraffe') ? 5.8 : Math.max(1.0, Math.min(2.6, size * 0.55)); // prettier-ignore
      S.paint(TIMBER, MAT.wood, 0.95);
      const at = (u: number, v: number): V3 => {
        const [px, pz] = [x + c * u - s * v, z + s * u + c * v];
        return [px, ground(px, pz), pz];
      };
      for (const [u, v] of [[-1, -1], [0, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const q = at((u * w) / 2, (v * d) / 2);
        S.pole([q[0], q[1] - 0.4, q[2]], [q[0], y + high, q[2]], 0.09, 0.08, 6);
      } // prettier-ignore
      const wall = (p: V3, q: V3): void => {
        const boards = Math.round(high / 0.3);
        for (let j = 0; j < boards; j++) {
          S.paint(TIMBER, MAT.wood, 0.8 + 0.3 * hash(seed + j, 3));
          S.board(
            [p[0], y, p[2]],
            [q[0], y, q[2]],
            (high * j) / boards - 0.1,
            (high * (j + 1)) / boards - 0.12,
            0.04,
          );
        }
      };
      wall(at(-w / 2, d / 2), at(w / 2, d / 2));
      wall(at(-w / 2, -d / 2), at(-w / 2, d / 2));
      wall(at(w / 2, d / 2), at(w / 2, -d / 2));
      S.paint(0x8d7a52, MAT.thatch);
      roof(S, x, y + high, z, a, w * 1.2, d * 1.35, 0.32 * d);
    }
  }
}

/** A gabled roof standing on (x, y, z): along, across and high. */
export function roof(
  S: Solid,
  x: number,
  y: number,
  z: number,
  a: number,
  long: number,
  wide: number,
  high: number,
): void {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const p = (u: number, v: number, h: number): V3 => [x + (c * u * long) / 2 - (s * v * wide) / 2, y + h, z + (s * u * long) / 2 + (c * v * wide) / 2]; // prettier-ignore
  const t = 0.08;
  for (const v of [-1, 1] as const) {
    const [e0, e1, r0, r1] = [p(-1, v, 0), p(1, v, 0), p(-1, 0, high), p(1, 0, high)];
    const dn = (q: V3): V3 => [q[0], q[1] - t, q[2]];
    if (v > 0) {
      S.quad(e0, e1, r1, r0);
      S.quad(dn(e1), dn(e0), dn(r0), dn(r1));
      S.quad(dn(e0), dn(e1), e1, e0);
    } else {
      S.quad(e1, e0, r0, r1);
      S.quad(dn(e0), dn(e1), dn(r1), dn(r0));
      S.quad(dn(e1), dn(e0), e0, e1);
    }
  }
  for (const u of [-1, 1] as const) {
    const [e, f, r] = [p(u, -1, 0), p(u, 1, 0), p(u, 0, high)];
    if (u > 0) S.tri(f, e, r);
    else S.tri(e, f, r);
  }
}

/** Triangles of a polygon with holes, cut until no side is longer than `most` (m). */
export function cover(rings: readonly number[][], most: number, face: (t: number[]) => void): void {
  const pts = rings.map((r) => {
    const v: Vector2[] = [];
    for (let i = 0; i < r.length; i += 2) v.push(new Vector2(r[i]!, r[i + 1]!));
    return v;
  });
  if (ShapeUtils.isClockWise(pts[0]!)) pts[0]!.reverse();
  for (const h of pts.slice(1)) if (!ShapeUtils.isClockWise(h)) h.reverse();
  const all = pts.flat();
  const cut = (a: Vector2, b: Vector2, c: Vector2): void => {
    const [ab, bc, ca] = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)];
    const m = Math.max(ab, bc, ca);
    if (m <= most) return face([a.x, a.y, b.x, b.y, c.x, c.y]);
    if (m === ab) {
      const h = a.clone().add(b).multiplyScalar(0.5);
      cut(a, h, c);
      cut(h, b, c);
    } else if (m === bc) {
      const h = b.clone().add(c).multiplyScalar(0.5);
      cut(a, b, h);
      cut(a, h, c);
    } else {
      const h = c.clone().add(a).multiplyScalar(0.5);
      cut(a, b, h);
      cut(h, b, c);
    }
  };
  for (const [a, b, c] of ShapeUtils.triangulateShape(pts[0]!, pts.slice(1)) as [number, number, number][])
    cut(all[a]!, all[b]!, all[c]!);
}

/** The net over an aviary at `h` over the ground, on masts, hanging a little between them. */
export function netRoof(S: Solid, T: Sheets, e: Enclosure, h: number, ground: GroundAt): void {
  const [x0, z0] = [
    Math.min(...e.ring.filter((_, i) => !(i % 2))),
    Math.min(...e.ring.filter((_, i) => i % 2)),
  ];
  const every = 9;
  const edge = (x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i < e.ring.length; i += 2) {
      const j = (i + 2) % e.ring.length;
      const [ax, az, bx, bz] = [e.ring[i]!, e.ring[i + 1]!, e.ring[j]!, e.ring[j + 1]!];
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
      best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)));
    }
    return best;
  };
  const top = (x: number, z: number): V3 => {
    // flat at the fence, up to the masts, down between them
    const inside = Math.min(1, edge(x, z) / 4);
    const wave = 0.5 + 0.25 * (Math.cos((2 * Math.PI * (x - x0)) / every) + Math.cos((2 * Math.PI * (z - z0)) / every)); // prettier-ignore
    return [x, ground(x, z) + h + inside * (0.9 * wave - 0.1) * Math.min(1, h / 4), z];
  };
  cover([e.ring], 2.4, (t) =>
    T.face(
      top(t[0]!, t[1]!),
      top(t[2]!, t[3]!),
      top(t[4]!, t[5]!),
      e.has.roofed && h > 5.4 ? SHEET.mesh : SHEET.fine,
    ),
  );
  S.paint(0x2f4a3c, MAT.steel);
  const [x1, z1] = [
    Math.max(...e.ring.filter((_, i) => !(i % 2))),
    Math.max(...e.ring.filter((_, i) => i % 2)),
  ];
  for (let x = x0; x <= x1; x += every)
    for (let z = z0; z <= z1; z += every) {
      const inside = edge(x, z);
      if (inside < 2.2 || !within(e.ring, x, z)) continue;
      const q = top(x, z);
      S.pole([x, ground(x, z) - 0.4, z], q, 0.07, 0.06, 6);
    }
}

function within(ring: readonly number[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** How far the water of a pool stands under the lowest point of its edge (m). */
export const FREEBOARD_M = 0.14;
export const POOL_DEEP_M = 1.3;

/** The level of the water in a pool of these rings. */
export function poolLevel(rings: readonly number[][], ground: GroundAt): number {
  let low = Infinity;
  for (let i = 0; i < rings[0]!.length; i += 2) low = Math.min(low, ground(rings[0]![i]!, rings[0]![i + 1]!));
  return low - FREEBOARD_M;
}

/** A hole in the ground: walls down from the edge, a floor, and water when it is a pool. */
export function pit(
  S: Solid,
  T: Sheets,
  rings: readonly number[][],
  deep: number,
  wet: boolean,
  ground: GroundAt,
): void {
  const level = poolLevel(rings, ground);
  const floor = level + FREEBOARD_M - deep;
  for (const [k, raw] of rings.entries()) {
    const ring: number[] = [];
    for (let i = 0; i < raw.length; i += 2) {
      const j = (i + 2) % raw.length;
      const n = Math.max(1, Math.ceil(Math.hypot(raw[j]! - raw[i]!, raw[j + 1]! - raw[i + 1]!) / 2.5));
      for (let q = 0; q < n; q++) ring.push(raw[i]! + ((raw[j]! - raw[i]!) * q) / n, raw[i + 1]! + ((raw[j + 1]! - raw[i + 1]!) * q) / n); // prettier-ignore
    }
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const [ax, az, bx, bz] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
      const [ya, yb] = [ground(ax, az), ground(bx, bz)];
      S.paint(wet ? 0x8b8676 : 0x93836a, wet ? MAT.concrete : MAT.stone, 0.85);
      const [a, b, c, d]: V3[] = [[ax, floor, az], [bx, floor, bz], [bx, yb + 0.02, bz], [ax, ya + 0.02, az]] as V3[] as [V3, V3, V3, V3]; // prettier-ignore
      // seen from inside and from outside
      S.quad(a!, b!, c!, d!);
      S.quad(b!, a!, d!, c!);
      // the rim: stones round a pool, logs along a ditch
      S.paint(wet ? 0xa79a83 : 0x75593d, wet ? MAT.stone : MAT.wood, 0.85 + 0.3 * hash(i, k));
      if (wet) S.board([ax, ya, az], [bx, yb, bz], -0.12, 0.07, 0.5);
      else S.pole([ax, ya + 0.02, az], [bx, yb + 0.02, bz], 0.13, 0.12, 6);
    }
  }
  S.paint(wet ? 0x5d7a78 : 0x6d5d44, wet ? MAT.concrete : MAT.rock, 0.8);
  cover(rings, 5, (t) => {
    S.tri([t[0]!, floor, t[1]!], [t[4]!, floor, t[5]!], [t[2]!, floor, t[3]!]);
    if (wet) T.face([t[0]!, level, t[1]!], [t[4]!, level, t[5]!], [t[2]!, level, t[3]!], SHEET.water);
  });
}
