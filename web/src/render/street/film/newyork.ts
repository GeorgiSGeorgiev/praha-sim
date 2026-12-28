// What makes the street by the National Theatre a street of New York for a night (docs/film-shoots.md F): things the crew
// can carry there. The walls stay those of Prague.
import { fixed, type GeoBuilder, type P } from '../../agents/geo-builder';
import { type Draw, INK } from './shapes';

const CHROMA = fixed(0x1f6fd6);
const BAG = fixed(0x15161a);

/** A full rubbish bag: sagging, tied at its neck. */
function bag(b: GeoBuilder, x: number, z: number, r: number, h: number): void {
  b.set(1, BAG);
  b.lathe(x, z, r, r * 0.9, [[0.7, 0], [1, h * 0.22], [0.97, h * 0.48], [0.62, h * 0.78], [0.16, h * 0.92], [0.24, h * 1.06], [0.1, h * 1.08]], 9); // prettier-ignore
}

export const NEWYORK: Record<string, Draw> = {
  /** A short iron hydrant with its caps. */
  /** The left door of the two-door car, open: round the middle of the car, as the car is. */
  opendoor(b) {
    // the hole in its side: the cabin, the sill, the edge of the seat
    b.set(1, INK.black);
    b.prism([[-0.62, 0.3], [0.76, 0.3], [0.8, 0.9], [-0.7, 0.93]], -0.965, -0.9); // prettier-ignore
    b.prism([[0.62, 0.92], [0.02, 1.27], [-0.45, 1.28], [-0.7, 0.94]], -0.93, -0.74); // prettier-ignore
    b.set(1, fixed(0x3a2f29));
    b.box(-0.55, 0.02, 0.34, 0.6, -0.985, -0.93);
    // the leaf, hinged in front, about seventy degrees open
    const [hx, hz] = [0.78, -0.95];
    const [ux, uz] = [-0.34, -0.94];
    const at = (u: number, y: number, o: number): [number, number, number] => [
      hx + ux * u + uz * o,
      y,
      hz + uz * u - ux * o,
    ];
    const leaf = (o: number, i: number): void => {
      const low = (q: number) =>
        [at(0, 0.27, q), at(1.32, 0.27, q), at(1.38, 0.62, q), at(0, 0.6, q)] as const;
      const top = (q: number) => [at(0, 0.6, q), at(1.38, 0.62, q), at(1.34, 0.92, q), at(0.02, 0.89, q)] as const; // prettier-ignore
      b.slab(low(o), low(i));
      b.slab(top(o), top(i));
    };
    b.set(1);
    leaf(0.04, 0);
    b.set(1, INK.dark);
    leaf(0, -0.05);
    // its edge, the frame of the pane, the mirror, the handle inside
    b.set(1);
    b.beam(at(1.32, 0.29, 0), at(1.37, 0.62, 0), 0.07);
    b.beam(at(1.37, 0.62, 0), at(1.33, 0.91, 0), 0.07);
    b.set(1, INK.black);
    b.beam(at(0.05, 0.9, 0), at(0.6, 1.25, 0), 0.035);
    b.beam(at(0.6, 1.25, 0), at(1.2, 1.24, 0), 0.035);
    b.beam(at(1.2, 1.24, 0), at(1.32, 0.92, 0), 0.035);
    b.beam(at(0.14, 0.95, 0.06), at(0.14, 0.97, 0.26), 0.13);
    b.set(1, INK.grey);
    b.beam(at(0.75, 0.68, -0.09), at(1.12, 0.7, -0.09), 0.045);
  },
  hydrant(b) {
    b.set(1, fixed(0x9c2a22));
    b.lathe(0, 0, 0.13, 0.13, [[1.35, 0], [1.35, 0.06], [1, 0.08], [1, 0.5], [1.25, 0.52], [1.25, 0.57], [1.02, 0.6], [0.75, 0.72], [0.3, 0.78]], 10); // prettier-ignore
    b.box(-0.03, 0.03, 0.78, 0.83, -0.03, 0.03);
    b.set(1, INK.steel);
    b.wheel(0, 0.42, 0.055, 0.12, 0.2, 8);
    b.wheel(0, 0.42, 0.055, -0.2, -0.12, 8);
    b.beam([0.1, 0.4, 0], [0.22, 0.4, 0], 0.12);
  },
  /** Street names across each other on a post, a one-way arrow, when not to park. */
  nysign(b) {
    b.set(1, fixed(0x59605f));
    b.lathe(0, 0, 0.045, 0.045, [[1.8, 0], [1.8, 0.04], [1, 0.08], [1, 3.8], [0.4, 3.84]], 8); // prettier-ignore
    b.set(1, INK.dark);
    b.box(-0.018, 0.018, 3.19, 3.45, 0.1, 1.14);
    b.box(0.1, 1.14, 3.49, 3.75, -0.018, 0.018);
    // (the clamps that hold them to the post)
    for (const y of [3.24, 3.4]) b.beam([0, y, 0], [0, y, 0.14], 0.035);
    for (const y of [3.54, 3.7]) b.beam([0, y, 0], [0.14, y, 0], 0.035);
    b.box(0.02, 0.05, 2.56, 2.88, -0.46, 0.46);
    b.box(0.02, 0.05, 2.02, 2.54, -0.18, 0.18);
  },
  /** A box that sells newspapers. */
  newsbox(b) {
    b.set(1, fixed(0x1d3f8a));
    b.box(-0.2, 0.2, 0.32, 1.12, -0.25, 0.25);
    b.prism([[-0.2, 1.12], [0.22, 1.12], [0.12, 1.2], [-0.2, 1.24]], -0.25, 0.25); // prettier-ignore
    b.set(1, INK.white);
    b.box(0.2, 0.215, 0.5, 0.88, -0.19, 0.19);
    b.set(1, INK.steel);
    b.box(0.215, 0.25, 0.9, 0.93, -0.12, 0.12);
    for (const x of [-0.16, 0.16]) for (const z of [-0.2, 0.2]) b.box(x - 0.02, x + 0.02, 0, 0.32, z - 0.02, z + 0.02); // prettier-ignore
  },
  /** Rubbish put out for the night. */
  bags(b) {
    bag(b, 0, 0, 0.34, 0.66);
    bag(b, 0.1, 0.56, 0.3, 0.56);
    bag(b, -0.05, -0.52, 0.32, 0.6);
    bag(b, 0.42, 0.24, 0.27, 0.46);
    bag(b, 0.02, 0.24, 0.27, 0.98);
    b.set(1, INK.ply);
    b.box(0.3, 0.72, 0, 0.3, -0.62, -0.18);
    b.set(1, fixed(0xa88a5c));
    b.slab([[0.3, 0.3, -0.62], [0.72, 0.3, -0.62], [0.76, 0.42, -0.8], [0.28, 0.42, -0.8]], [[0.3, 0.285, -0.63], [0.72, 0.285, -0.63], [0.76, 0.405, -0.81], [0.28, 0.405, -0.81]]); // prettier-ignore
  },
  /** A dented bin of steel, its lid gone. */
  ashcan(b) {
    b.set(1, fixed(0x8b9196));
    b.lathe(0, 0, 0.27, 0.27, [[0.86, 0], [0.9, 0.05], [0.98, 0.6], [1.06, 0.62], [1.06, 0.66], [0.96, 0.66], [0.8, 0.3]], 12); // prettier-ignore
    for (const y of [0.2, 0.42]) b.lathe(0, 0, 0.27, 0.27, [[0.95, y], [1.02, y + 0.02], [0.96, y + 0.04]], 12); // prettier-ignore
    bag(b, 0, 0, 0.24, 0.8);
  },
  /** The lid of a dustbin, leaning against it (arms.ts binlid is the same one in the hand). */
  canlid(b) {
    b.set(1, INK.steel);
    const at = (w: number, r: number, x: number): P => {
      const up = 0.28 + Math.sin(w) * r;
      return [x + 0.13 - up * 0.3, up, Math.cos(w) * r];
    };
    for (let k = 0; k < 10; k++) {
      const [a, c] = [(k / 10) * Math.PI * 2, ((k + 1) / 10) * Math.PI * 2];
      for (const away of [-1, 1]) {
        const o = away < 0 ? 0 : -0.012;
        b.quad(at(a, 0.27, o), at(c, 0.27, o), at(c, 0.12, 0.05 + o), at(a, 0.12, 0.05 + o), [away, 0.3, 0]);
        b.tri(at(a, 0.12, 0.05 + o), at(c, 0.12, 0.05 + o), at(0, 0, 0.06 + o), [away, 0.3, 0]);
      }
      b.beam(at(a, 0.27, 0), at(c, 0.27, 0), 0.022);
    }
  },
  /** A cover in the road that steams, an orange striped pipe over it. */
  steampipe(b) {
    b.set(1, INK.dark);
    b.lathe(0, 0, 0.42, 0.42, [[1, 0.005], [1, 0.03], [0.4, 0.035]], 14); // prettier-ignore
    for (let k = 0; k < 6; k++) {
      b.set(1, k % 2 ? INK.white : fixed(0xe0601a));
      b.lathe(0, 0, 0.2, 0.2, [[1.05 - k * 0.012, 0.03 + k * 0.36], [1.04 - k * 0.012, 0.39 + k * 0.36]], 12); // prettier-ignore
    }
  },
  /** Plain blue cloth on a frame of tubes with sand bags on its feet: what is behind the street is put in later. */
  bluescreen(b) {
    b.set(1, CHROMA);
    b.box(-0.02, 0.02, 0.35, 5.0, -3.4, 3.4);
    b.set(1, INK.grey);
    for (const y of [0.32, 2.7, 5.04]) b.beam([-0.06, y, -3.45], [-0.06, y, 3.45], 0.06);
    for (const z of [-3.45, -1.15, 1.15, 3.45]) {
      b.beam([-0.06, 0, z], [-0.06, 5.06, z], 0.06);
      b.beam([-1.5, 0.04, z], [-0.08, 3.4, z], 0.05);
      b.beam([-1.6, 0.04, z], [0.5, 0.04, z], 0.06);
    }
    b.set(1, INK.olive);
    for (const z of [-3.45, -1.15, 1.15, 3.45]) {
      b.box(-1.62, -1.22, 0.06, 0.24, z - 0.24, z + 0.24);
      b.prism([[-1.56, 0.24], [-1.28, 0.24], [-1.34, 0.36], [-1.5, 0.36]], z - 0.2, z + 0.2); // prettier-ignore
    }
  },
};
