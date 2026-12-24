// A plain airliner (length 1, nose to +x) and the helicopter of the air ambulance (metres), our own shapes;
// no airline's colours or logo. Sizes: data/curated/aviation.A1.yaml.
import type * as THREE from 'three';
import { fixed, GeoBuilder, lamp } from '../agents/geo-builder';

const WHITE = fixed(0xe9ebec);
const GREY = fixed(0xb4babd);
const DARK = fixed(0x33393e);
const BLUE = fixed(0x2a5b96);
const RED = fixed(0xc8202a);
const BLUR = fixed(0x8b9196);
const YELLOW = fixed(0xe6c52e);
const CABIN = lamp(0xffe2b0);

/** A round body along x: [x, radius, height of the axis]. */
function body(b: GeoBuilder, ring: readonly (readonly [number, number, number])[], n = 8): void {
  for (let i = 0; i + 1 < ring.length; i++) {
    const [x0, r0, y0] = ring[i]!;
    const [x1, r1, y1] = ring[i + 1]!;
    const c = [(x0 + x1) / 2, (y0 + y1) / 2, 0] as const;
    for (let k = 0; k < n; k++) {
      const [a, d] = [(k / n) * 2 * Math.PI, ((k + 1) / n) * 2 * Math.PI];
      const p = (x: number, r: number, y: number, t: number) => [x, y + r * Math.cos(t), r * Math.sin(t)] as const; // prettier-ignore
      b.quad(
        [...p(x0, r0, y0, a)],
        [...p(x0, r0, y0, d)],
        [...p(x1, r1, y1, d)],
        [...p(x1, r1, y1, a)],
        [...c],
      );
    }
  }
}
/** A thin slab between two edges: root and tip, front and back. */
function wing(
  b: GeoBuilder,
  root: readonly [number, number, number, number],
  tip: readonly [number, number, number, number],
  thick: number,
): void {
  // prettier-ignore
  // each: [front x, back x, y, z]
  const p = (r: typeof root, back: boolean, up: number): [number, number, number] => [back ? r[1] : r[0], r[2] + up, r[3]];
  const c: [number, number, number] = [(root[0] + tip[1]) / 2, (root[2] + tip[2]) / 2 + thick / 2, (root[3] + tip[3]) / 2]; // prettier-ignore
  for (const u of [0, thick]) b.quad(p(root, false, u), p(root, true, u), p(tip, true, u * 0.5), p(tip, false, u * 0.5), c); // prettier-ignore
  b.quad(p(root, false, 0), p(tip, false, 0), p(tip, false, thick * 0.5), p(root, false, thick), c);
  b.quad(p(root, true, 0), p(tip, true, 0), p(tip, true, thick * 0.5), p(root, true, thick), c);
}

export function planeGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, WHITE);
  body(b, [[0.5, 0.004, -0.012], [0.47, 0.033, -0.006], [0.41, 0.052, 0], [-0.2, 0.052, 0], [-0.44, 0.02, 0.026], [-0.5, 0.004, 0.034]]); // prettier-ignore
  b.set(1, DARK);
  b.box(0.445, 0.462, 0.012, 0.03, -0.024, 0.024);
  for (const s of [-1, 1]) {
    b.set(1, CABIN);
    b.box(-0.24, 0.38, 0.008, 0.016, s * 0.0505, s * 0.0525);
    b.set(1, GREY);
    wing(b, [0.12, -0.08, -0.03, s * 0.04], [-0.12, -0.165, 0.012, s * 0.47], 0.014);
    wing(b, [-0.39, -0.47, 0.03, s * 0.01], [-0.47, -0.505, 0.04, s * 0.17], 0.008);
    body2(b, 0.13, 0.0, -0.062, s * 0.15);
  }
  b.set(1, BLUE);
  b.prism([[-0.36, 0.04], [-0.46, 0.2], [-0.505, 0.2], [-0.47, 0.03]], -0.006, 0.006); // prettier-ignore
  return b.build(1, 1, 1);
}
/** An engine under the wing. */
function body2(b: GeoBuilder, x1: number, x0: number, y: number, z: number): void {
  b.set(1, WHITE);
  b.taper(x0, x1, y - 0.028, y + 0.028, z - 0.028, z + 0.028, 0.9, 0.7);
  b.set(1, DARK);
  b.box(x1 - 0.002, x1 + 0.002, y - 0.02, y + 0.02, z - 0.02, z + 0.02);
}

/** Body (rotor apart), standing on its skids at y = 0; 12.3 m over all. */
export function heliGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, WHITE);
  body(b, [[3.6, 0.1, 1.35], [3.1, 0.62, 1.4], [2.2, 0.98, 1.55], [0.6, 1.05, 1.65], [-1.2, 0.95, 1.7], [-2.6, 0.38, 2.1], [-6.2, 0.2, 2.25]], 10); // prettier-ignore
  b.set(1, DARK);
  body(
    b,
    [
      [3.5, 0.25, 1.62],
      [2.9, 0.62, 1.68],
      [2.0, 0.92, 1.72],
    ],
    8,
  );
  // the red of an ambulance: a broad band along the cabin with a yellow line under it, the engine cowling, the
  // tail boom and the fin (the city's real machine flies in police colours: data/curated/aviation.A1.yaml)
  b.set(1, RED);
  for (const s of [-1, 1]) b.box(-1.5, 2.0, 1.28, 1.72, s * 0.98, s * 1.09);
  b.set(1, YELLOW);
  for (const s of [-1, 1]) b.box(-1.5, 2.0, 1.12, 1.26, s * 0.96, s * 1.07);
  b.set(1, DARK);
  for (const s of [-1, 1]) for (const x of [-0.7, 0.5]) b.box(x, x + 0.9, 1.8, 2.25, s * 0.88, s * 1.05);
  b.set(1, RED);
  b.box(-1.5, 1.2, 2.5, 3.0, -0.52, 0.52);
  body(b, [[-2.55, 0.4, 2.1], [-4.6, 0.31, 2.17]], 10); // prettier-ignore
  b.set(1, DARK);
  b.box(-0.1, 0.1, 3.0, 3.35, -0.1, 0.1);
  // the shrouded tail rotor and its fin
  b.set(1, RED);
  b.prism([[-5.5, 1.9], [-6.1, 1.7], [-6.9, 2.0], [-7.1, 3.6], [-6.6, 3.7], [-5.8, 2.6]], -0.12, 0.12); // prettier-ignore
  b.box(-5.6, -5.0, 2.2, 2.28, -1.2, 1.2);
  b.set(1, DARK);
  for (const s of [-1, 1]) {
    b.box(-1.4, 2.2, 0, 0.08, s * 1.0 - 0.04, s * 1.0 + 0.04);
    for (const x of [-0.8, 1.3]) b.box(x - 0.04, x + 0.04, 0, 0.8, s * 0.95 - 0.04, s * 0.95 + 0.04);
  }
  return b.build(1, 1, 1);
}
/** Four blades about the origin, 10.4 m across, with yellow tips. */
export function rotorGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, DARK);
  b.box(-4.6, 4.6, 0, 0.07, -0.17, 0.17);
  b.box(-0.17, 0.17, 0, 0.07, -4.6, 4.6);
  b.box(-0.35, 0.35, -0.1, 0.16, -0.35, 0.35);
  b.set(1, YELLOW);
  for (const s of [-1, 1]) {
    b.box(s * 4.6, s * 5.2, 0, 0.07, -0.17, 0.17);
    b.box(-0.17, 0.17, 0, 0.07, s * 4.6, s * 5.2);
  }
  return b.build(1, 1, 1);
}
/** The disc that fast blades blur into (drawn mostly see-through). */
export function rotorDiscGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, BLUR);
  const n = 24;
  for (let i = 0; i < n; i++) {
    const [a, d] = [(i / n) * 2 * Math.PI, ((i + 1) / n) * 2 * Math.PI];
    const p = (r: number, t: number): [number, number, number] => [r * Math.cos(t), 0.03, r * Math.sin(t)];
    for (const c of [-1, 1]) b.quad(p(0.5, a), p(0.5, d), p(5.2, d), p(5.2, a), [0, c, 0]);
  }
  return b.build(1, 1, 1);
}
