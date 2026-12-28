// What an explosion or a crash leaves: a burnt car, parts one recognises that fly and lie, a stair of stone, a rail.
import { fixed, type GeoBuilder } from '../../agents/geo-builder';
import { type Draw, INK } from './shapes';

const SOOT = fixed(0x15120f);
const ASH = fixed(0x4a443d);
const RUST = fixed(0x6b412a);
const PAINT = fixed(0x33363c);
const PANE = fixed(0xb9d2da);

/** A bent sheet of metal in the plane of x and z, `n` strips along x that sag and curl. */
function sheet(
  b: GeoBuilder,
  x0: number,
  x1: number,
  w: number,
  y: number,
  bend: (u: number) => number,
  thick = 0.03,
): void {
  const n = 5;
  const at = (k: number): [number, number] => {
    const u = k / n;
    return [x0 + (x1 - x0) * u, y + bend(u)];
  };
  for (let k = 0; k < n; k++) {
    const [p, q] = [at(k), at(k + 1)];
    b.prism([p, q, [q[0], q[1] + thick], [p[0], p[1] + thick]], -w * (1 - 0.08 * (k % 2)), w * (1 - 0.05 * ((k + 1) % 2))); // prettier-ignore
  }
}

export const WRECKS: Record<string, Draw> = {
  /** Burnt out: the body sunk on its rims, posts of the cabin, an empty engine bay, one door hanging. */
  burnt(b) {
    b.set(1, SOOT);
    for (const s of [-1, 1]) {
      // the sides: sill, wings with their arches, the waist
      const [z0, z1] = s < 0 ? [-0.84, -0.72] : [0.72, 0.84];
      b.prism([[-2.15, 0.42], [-1.78, 0.42], [-1.72, 0.66], [-1.4, 0.76], [-1.06, 0.64], [-1.0, 0.2], [0.95, 0.2], [1.02, 0.64], [1.36, 0.76], [1.7, 0.62], [1.78, 0.4], [2.12, 0.4], [2.16, 0.66], [1.1, 0.84], [-1.5, 0.88], [-2.18, 0.8]], z0, z1); // prettier-ignore
    }
    b.box(-1.0, 0.95, 0.16, 0.24, -0.75, 0.75);
    b.box(-2.2, -2.08, 0.34, 0.82, -0.76, 0.76);
    b.box(2.02, 2.16, 0.32, 0.6, -0.78, 0.72);
    // the engine and what is left of the seats
    b.set(1, ASH);
    b.box(1.15, 1.75, 0.3, 0.66, -0.34, 0.3);
    for (const x of [1.3, 1.6]) b.box(x - 0.04, x + 0.04, 0.32, 0.42, -0.8, 0.8);
    b.box(1.25, 1.6, 0.66, 0.76, -0.2, 0.12);
    for (const z of [-0.4, 0.4]) {
      b.box(-0.35, 0.15, 0.24, 0.42, z - 0.2, z + 0.2);
      b.prism([[-0.42, 0.4], [-0.3, 0.4], [-0.5, 1.02], [-0.58, 1.0]], z - 0.19, z + 0.19); // prettier-ignore
    }
    b.box(-1.25, -0.8, 0.24, 0.5, -0.62, 0.62);
    // posts and roof, sagging in the middle
    b.set(1, RUST);
    for (const s of [-1, 1]) {
      b.beam([1.02, 0.84, s * 0.74], [0.42, 1.34, s * 0.6], 0.07);
      b.beam([-0.4, 0.86, s * 0.76], [-0.42, 1.36, s * 0.6], 0.075);
      b.beam([-1.6, 0.87, s * 0.74], [-1.12, 1.32, s * 0.6], 0.085);
    }
    sheet(b, -1.14, 0.44, 0.61, 1.33, (u) => -0.12 * Math.sin(u * Math.PI));
    // the bonnet, buckled and up
    b.set(1, SOOT);
    b.prism([[1.0, 0.86], [1.45, 1.2], [1.42, 1.24], [0.96, 0.9]], -0.68, 0.66); // prettier-ignore
    b.prism([[1.45, 1.2], [1.95, 1.34], [1.94, 1.38], [1.42, 1.24]], -0.66, 0.62); // prettier-ignore
    // bare rims, the tyres gone; it sits lower on one side
    b.set(1, ASH);
    for (const x of [-1.4, 1.36])
      for (const s of [-1, 1]) {
        b.wheel(x, 0.21, 0.21, s * 0.8 - 0.09, s * 0.8 + 0.09, 12);
        b.set(1, SOOT);
        b.wheel(x, 0.21, 0.09, s * 0.8 - 0.1, s * 0.8 + 0.1, 8);
        b.set(1, ASH);
      }
    // the left door hangs open
    b.set(1, RUST);
    b.slab([[0.86, 0.3, 0.86], [0.5, 0.26, 1.66], [0.5, 0.82, 1.66], [0.86, 0.84, 0.86]], [[0.82, 0.3, 0.84], [0.46, 0.26, 1.64], [0.46, 0.82, 1.64], [0.82, 0.84, 0.84]]); // prettier-ignore
    b.quad([0.82, 0.3, 0.82], [0.46, 0.26, 1.64], [0.46, 0.82, 1.64], [0.82, 0.84, 0.82], [-2, 0.5, -1]);
  },
  // ---- parts, lying flat about their middle
  door(b) {
    b.set(1, PAINT);
    b.prism([[-0.5, 0], [0.46, 0], [0.54, 0.05], [0.3, 0.09], [-0.44, 0.07]], -0.3, 0.32); // prettier-ignore
    b.set(1, SOOT);
    b.beam([-0.42, 0.05, 0.32], [-0.2, 0.06, 0.66], 0.045);
    b.beam([-0.2, 0.06, 0.66], [0.32, 0.05, 0.62], 0.045);
    b.beam([0.32, 0.05, 0.62], [0.46, 0.05, 0.32], 0.045);
    b.set(1, INK.steel);
    b.box(-0.34, -0.2, 0.07, 0.1, 0.18, 0.23);
  },
  bonnet(b) {
    b.set(1, PAINT);
    sheet(b, -0.55, 0.55, 0.62, 0.02, (u) => 0.24 * Math.abs(u - 0.42) ** 1.3 + 0.03 * Math.sin(u * 9));
    b.set(1, SOOT);
    b.beam([-0.4, 0.05, -0.4], [0.3, 0.1, 0.1], 0.03);
  },
  bumper(b) {
    b.set(1, SOOT);
    b.beam([-0.7, 0.07, -0.12], [-0.2, 0.08, 0.1], 0.13);
    b.beam([-0.2, 0.08, 0.1], [0.42, 0.08, 0.08], 0.13);
    b.beam([0.42, 0.08, 0.08], [0.8, 0.16, -0.2], 0.12);
    b.set(1, INK.steel);
    b.box(-0.05, 0.22, 0.11, 0.17, 0.0, 0.02);
  },
  tyre(b) {
    b.set(1, fixed(0x101113));
    b.lathe(0, 0, 0.31, 0.31, [[0.62, 0.01], [0.96, 0.02], [1, 0.1], [0.96, 0.18], [0.62, 0.19]], 14); // prettier-ignore
    b.set(1, ASH);
    b.lathe(0, 0, 0.19, 0.19, [[1, 0.05], [0.9, 0.13], [0.25, 0.11]], 10); // prettier-ignore
  },
  scrap(b) {
    b.set(1, PAINT);
    b.prism([[-0.16, 0.0], [0.13, 0.01], [0.2, 0.08], [0.02, 0.05]], -0.1, 0.07); // prettier-ignore
    b.set(1, RUST);
    b.beam([-0.1, 0.03, 0.05], [0.14, 0.06, 0.14], 0.025);
  },
  glassbit(b) {
    b.set(1, PANE);
    for (let k = 0; k < 6; k++) {
      const [w, r] = [k * 2.4, 0.05 + 0.045 * k];
      const [x, z] = [Math.cos(w) * r, Math.sin(w) * r];
      b.tri([x, 0.012, z], [x + 0.05, 0.014, z + 0.012], [x + 0.014, 0.03, z + 0.05], [x, -1, z]);
      b.tri([x, 0.012, z], [x + 0.014, 0.03, z + 0.05], [x + 0.05, 0.014, z + 0.012], [x, 1, z]);
    }
  },
  // ---- what one stands and slides on
  /** One step: a metre long and wide (its instance stretches it), its top at 0. */
  tread(b) {
    b.set(1, fixed(0x8f8778));
    b.box(-0.5, 0.32, -0.5, 0, -0.5, 0.5);
    b.box(0.32, 0.5, -0.5, -0.075, -0.5, 0.5);
    b.set(1, fixed(0xb3aa98));
    b.box(0.32, 0.505, -0.075, 0, -0.5, 0.5);
  },
  /** Two dark tubes side by side, a metre long, their tops at 0. */
  twinrail(b) {
    b.set(1, fixed(0x3a3f45));
    for (const s of [-1, 1]) tube(b, s * 0.11, 0.038);
  },
  /** The rounded end of the two: a loop. */
  railend(b) {
    b.set(1, fixed(0x3a3f45));
    const n = 7;
    for (let k = 0; k < n; k++) {
      const at = (j: number): [number, number, number] => {
        const w = -Math.PI / 2 + (j / n) * Math.PI;
        return [Math.cos(w) * 0.16, -0.038, Math.sin(w) * 0.11];
      };
      b.beam(at(k), at(k + 1), 0.076);
    }
  },
  railpost(b) {
    b.set(1, fixed(0x33383e));
    b.box(-0.03, 0.03, 0, 0.96, -0.03, 0.03);
    b.box(-0.028, 0.028, 0.93, 0.985, -0.13, 0.13);
    b.box(-0.07, 0.07, 0, 0.018, -0.07, 0.07);
  },
};

function tube(b: GeoBuilder, z: number, r: number): void {
  const n = 8;
  for (let k = 0; k < n; k++) {
    const [a, c] = [(k / n) * Math.PI * 2, ((k + 1) / n) * Math.PI * 2];
    const at = (x: number, w: number): [number, number, number] => [
      x,
      -r + Math.cos(w) * r,
      z + Math.sin(w) * r,
    ];
    b.quad(at(-0.5, a), at(0.5, a), at(0.5, c), at(-0.5, c), [0, -r, z]);
  }
}
