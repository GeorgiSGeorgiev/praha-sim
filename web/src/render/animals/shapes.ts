// A red squirrel and a coypu, our own low-poly shapes in metres, nose to +x, feet at y = 0. Sizes:
// data/curated/animals.A1.yaml.
import type * as THREE from 'three';
import { fixed, GeoBuilder } from '../agents/geo-builder';

type Ring = readonly [x: number, y: number, half: number, high: number];

/** A round body through rings along x: middle height, half width and half height of each. */
function loft(b: GeoBuilder, rings: readonly Ring[], n = 7, z = 0): void {
  const p = (r: Ring, k: number): [number, number, number] => {
    const a = (k / n) * 2 * Math.PI;
    return [r[0], r[1] + r[3] * Math.cos(a), z + r[2] * Math.sin(a)];
  };
  for (let i = 0; i + 1 < rings.length; i++) {
    const [q, r] = [rings[i]!, rings[i + 1]!];
    for (let k = 0; k < n; k++)
      b.quad(p(q, k), p(q, k + 1), p(r, k + 1), p(r, k), [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2, z]);
  }
}

export function squirrelGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const [red, dark, cream, black] = [fixed(0xa4512a), fixed(0x7d3a1e), fixed(0xe8dcc6), fixed(0x1c1512)];
  b.set(1, red);
  loft(b, [[-0.1, 0.055, 0.012, 0.014], [-0.075, 0.062, 0.036, 0.042], [-0.02, 0.065, 0.034, 0.036], [0.04, 0.066, 0.026, 0.028], [0.075, 0.078, 0.014, 0.016]]); // prettier-ignore
  loft(b, [[0.06, 0.09, 0.012, 0.014], [0.085, 0.095, 0.022, 0.022], [0.112, 0.088, 0.014, 0.014], [0.126, 0.083, 0.004, 0.005]]); // prettier-ignore
  b.set(1, cream);
  loft(b, [[-0.05, 0.036, 0.01, 0.008], [0, 0.036, 0.02, 0.01], [0.06, 0.05, 0.012, 0.012]], 5); // prettier-ignore
  // the bushy tail: up behind the back and over
  b.set(1, dark);
  loft(b, [[-0.09, 0.06, 0.012, 0.016], [-0.135, 0.09, 0.026, 0.034], [-0.15, 0.14, 0.032, 0.036], [-0.142, 0.185, 0.028, 0.026], [-0.115, 0.205, 0.012, 0.012]]); // prettier-ignore
  for (const s of [-1, 1]) {
    b.set(1, dark);
    b.prism([[0.074, 0.112], [0.09, 0.112], [0.076, 0.146]], s * 0.013 - 0.005, s * 0.013 + 0.005); // prettier-ignore
    b.box(-0.075, -0.035, 0, 0.03, s * 0.028 - 0.009, s * 0.028 + 0.009);
    b.box(0.035, 0.052, 0, 0.045, s * 0.018 - 0.006, s * 0.018 + 0.006);
    b.set(1, black);
    b.box(0.093, 0.1, 0.094, 0.102, s * 0.0195 - 0.003, s * 0.0195 + 0.003);
  }
  return b.build(1, 1, 1);
}

export function coypuGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const [fur, dark, grey, orange] = [fixed(0x5c4a3a), fixed(0x3a2d24), fixed(0xb9ada0), fixed(0xd8782a)];
  b.set(1, fur);
  loft(b, [[-0.27, 0.09, 0.03, 0.04], [-0.2, 0.13, 0.105, 0.105], [-0.05, 0.145, 0.12, 0.115], [0.1, 0.13, 0.09, 0.09], [0.18, 0.14, 0.055, 0.06]], 8); // prettier-ignore
  loft(b, [[0.13, 0.155, 0.05, 0.055], [0.2, 0.165, 0.062, 0.06], [0.27, 0.15, 0.048, 0.045]], 8); // prettier-ignore
  b.set(1, grey);
  loft(b, [[0.268, 0.15, 0.047, 0.044], [0.305, 0.14, 0.036, 0.034], [0.318, 0.138, 0.01, 0.01]], 7); // prettier-ignore
  b.set(1, orange);
  b.box(0.3, 0.318, 0.108, 0.13, -0.012, 0.012);
  b.set(1, dark);
  loft(b, [[-0.25, 0.08, 0.022, 0.022], [-0.4, 0.035, 0.016, 0.016], [-0.62, 0.02, 0.006, 0.006]], 5); // prettier-ignore
  for (const s of [-1, 1]) {
    b.box(-0.2, -0.08, 0, 0.05, s * 0.085 - 0.03, s * 0.085 + 0.03);
    b.box(0.08, 0.15, 0, 0.08, s * 0.06 - 0.02, s * 0.06 + 0.02);
    b.box(0.165, 0.185, 0.205, 0.235, s * 0.045 - 0.012, s * 0.045 + 0.012);
    b.box(0.235, 0.25, 0.178, 0.192, s * 0.052 - 0.005, s * 0.052 + 0.005);
  }
  return b.build(1, 1, 1);
}
