// Small helpers for the things of a film scene (metres; +x is the side one looks at, z across).
import { fixed, type GeoBuilder, lamp } from '../../agents/geo-builder';

export type Draw = (b: GeoBuilder) => void;
type YZ = readonly [number, number];

export const INK = {
  black: fixed(0x17181b),
  dark: fixed(0x2b2e33),
  grey: fixed(0x767c83),
  steel: fixed(0xb4b9bf),
  white: fixed(0xeeece6),
  wood: fixed(0x8a6a42),
  ply: fixed(0xc9a878),
  red: fixed(0xa31f26),
  gold: fixed(0xc9a13a),
  stone: fixed(0xa79c88),
  green: fixed(0x3f5a3a),
  olive: fixed(0x5b6236),
  warm: lamp(0xffd08a),
} as const;

/** A convex shape in (z, y), as thick as x0 to x1. */
export function slab(b: GeoBuilder, shape: readonly YZ[], x0: number, x1: number): void {
  let [cz, cy] = [0, 0];
  for (const [z, y] of shape) {
    cz += z / shape.length;
    cy += y / shape.length;
  }
  const c = [(x0 + x1) / 2, cy, cz] as const;
  for (const x of [x0, x1])
    for (let i = 1; i + 1 < shape.length; i++) {
      const [p, q, r] = [shape[0]!, shape[i]!, shape[i + 1]!];
      b.tri([x, p[1], p[0]], [x, q[1], q[0]], [x, r[1], r[0]], c);
    }
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length]!;
    b.quad([x0, p[1], p[0]], [x0, q[1], q[0]], [x1, q[1], q[0]], [x1, p[1], p[0]], c);
  });
}

/** A wall `2 × half` wide and `high`, x0 to x1 thick, with a round hole of radius r round (0, y). */
export function holed(
  b: GeoBuilder,
  half: number,
  high: number,
  r: number,
  y: number,
  x0: number,
  x1: number,
): void {
  const N = 24;
  const at = (k: number): YZ => [
    Math.cos((k / N) * 2 * Math.PI) * r,
    y + Math.sin((k / N) * 2 * Math.PI) * r,
  ];
  for (let k = 0; k < N; k++) {
    const [p, q] = [at(k), at(k + 1)];
    // (columns over and under the hole)
    const up = (p[1] + q[1]) / 2 > y;
    const edge = up ? high : 0;
    slab(b, [p, q, [q[0], edge], [p[0], edge]], x0, x1);
  }
  slab(b, [[r, 0], [half, 0], [half, high], [r, high]], x0, x1); // prettier-ignore
  slab(b, [[-half, 0], [-r, 0], [-r, high], [-half, high]], x0, x1); // prettier-ignore
}

/** Timber that holds up a wall of the set from behind (it stands at x). */
export function props(b: GeoBuilder, x: number, half: number, high: number): void {
  b.set(1, INK.ply);
  for (let z = -half + 0.5; z <= half - 0.4; z += Math.max(1.6, half - 0.5)) {
    b.beam([x - 1.1, 0.04, z], [x - 0.04, high * 0.8, z], 0.09);
    b.beam([x - 1.1, 0.06, z], [x - 0.02, 0.06, z], 0.08);
  }
}

/** A table with a cloth to the ground. */
export function table(b: GeoBuilder, x: number, z: number, r: number, cloth = INK.white): void {
  b.set(1, cloth);
  b.lathe(x, z, r, r, [[1.06, 0.14], [1, 0.74], [1, 0.78]], 10); // prettier-ignore
}

export function glass(b: GeoBuilder, x: number, y: number, z: number): void {
  b.set(1, INK.steel);
  b.lathe(x, z, 0.045, 0.045, [[0.8, y], [0.15, y + 0.03], [0.15, y + 0.1], [0.9, y + 0.15], [1, y + 0.22]], 6); // prettier-ignore
}

/** Someone sitting that is a thing: a figure of a show. `h` turns it round (0 looks along +x). */
export function seated(
  b: GeoBuilder,
  x: number,
  z: number,
  h: number,
  flesh: ReturnType<typeof fixed>,
  bone: ReturnType<typeof fixed>,
): void {
  const [c, s] = [Math.cos(h), Math.sin(h)];
  const P = (f: number, y: number, r: number): [number, number, number] => [
    x + f * c - r * s,
    y,
    z + f * s + r * c,
  ];
  b.set(1, flesh);
  for (const k of [-1, 1]) {
    b.beam(P(0, 0.55, 0.1 * k), P(0.44, 0.56, 0.13 * k), 0.15);
    b.beam(P(0.44, 0.56, 0.13 * k), P(0.42, 0.1, 0.13 * k), 0.11);
    b.beam(P(0.02, 1.12, 0.21 * k), P(0.2, 0.86, 0.27 * k), 0.09);
    b.beam(P(0.2, 0.86, 0.27 * k), P(0.46, 0.95, 0.12 * k), 0.075);
  }
  const [hx, , hz] = P(0.03, 0, 0);
  b.lathe(x, z, 0.19, 0.19, [[0.7, 0.5], [0.72, 0.7], [1, 1.02], [0.95, 1.14], [0.35, 1.2]], 7); // prettier-ignore
  b.lathe(hx, hz, 0.1, 0.1, [[0.5, 1.2], [0.95, 1.3], [1, 1.4], [0.6, 1.5]], 7); // prettier-ignore
  // ribs and teeth: light strokes that stand out of the flesh
  b.set(1, bone);
  for (let k = 0; k < 3; k++) b.beam(P(0.19, 0.8 + k * 0.1, -0.1), P(0.19, 0.8 + k * 0.1, 0.1), 0.028);
  b.beam(P(0.135, 1.28, -0.045), P(0.135, 1.28, 0.045), 0.035);
}
