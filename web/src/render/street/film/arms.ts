// What those who play have in the right hand: built round the hand at rest (person-shape.ts: 0.03, 0.75, 0.225), along
// +x; the shader turns it to where it points (part 6). Stage weapons, plain, of no make.
import { fixed } from '../../agents/geo-builder';
import { type Draw, INK } from './shapes';

const [X, Y, Z] = [0.05, 0.84, 0.225];
const GUN = fixed(0x202226);

export const ARMS: Record<string, Draw> = {
  gun(b) {
    b.set(1, GUN, 0, 6);
    b.prism([[X, Y + 0.02], [X + 0.25, Y + 0.02], [X + 0.25, Y + 0.065], [X, Y + 0.065]], Z - 0.015, Z + 0.015); // prettier-ignore
    b.prism([[X, Y - 0.09], [X + 0.05, Y - 0.09], [X + 0.075, Y + 0.025], [X + 0.01, Y + 0.025]], Z - 0.014, Z + 0.014); // prettier-ignore
    b.beam([X + 0.07, Y - 0.015, Z], [X + 0.12, Y + 0.02, Z], 0.012);
  },
  rifle(b) {
    b.set(1, GUN, 0, 6);
    b.beam([X - 0.22, Y - 0.01, Z], [X + 0.3, Y + 0.04, Z], 0.05);
    b.beam([X + 0.28, Y + 0.045, Z], [X + 0.56, Y + 0.045, Z], 0.026);
    b.beam([X + 0.16, Y + 0.01, Z], [X + 0.2, Y - 0.14, Z], 0.035);
    b.beam([X + 0.0, Y + 0.0, Z], [X - 0.03, Y - 0.09, Z], 0.035);
    b.beam([X + 0.02, Y + 0.085, Z], [X + 0.16, Y + 0.085, Z], 0.03);
  },
  baton(b) {
    b.set(1, fixed(0x17181b), 0, 6);
    b.beam([X - 0.1, Y - 0.02, Z], [X + 0.46, Y - 0.02, Z], 0.034);
    b.beam([X + 0.06, Y - 0.02, Z], [X + 0.06, Y - 0.02, Z + 0.1], 0.03);
  },
  /** Field glasses, round their middle, the eyepieces at −x. */
  binoculars(b) {
    b.set(1, GUN, 0, 6);
    for (const s of [-1, 1]) {
      b.beam([-0.085, 0, s * 0.033], [0.02, 0, s * 0.036], 0.036);
      b.beam([0.01, 0, s * 0.036], [0.085, 0, s * 0.044], 0.058);
    }
    b.beam([0, 0.004, -0.04], [0, 0.004, 0.04], 0.026);
  },
  /** The lid of a dustbin, held by its grip: a shield and a blow. */
  binlid(b) {
    b.set(1, INK.steel, 0, 6);
    for (let k = 0; k < 10; k++) {
      const [a, c] = [(k / 10) * Math.PI * 2, ((k + 1) / 10) * Math.PI * 2];
      const at = (w: number, r: number, x: number): [number, number, number] => [X + x, Y - 0.03 + Math.sin(w) * r, Z + Math.cos(w) * r]; // prettier-ignore
      // (both sides: one sees into it as she swings it)
      for (const away of [X - 1, X + 1] as const) {
        const o = away < X ? 0 : -0.012;
        const from: [number, number, number] = [away, Y - 0.03, Z];
        b.quad(
          at(a, 0.27, 0.06 + o),
          at(c, 0.27, 0.06 + o),
          at(c, 0.12, 0.11 + o),
          at(a, 0.12, 0.11 + o),
          from,
        );
        b.tri(at(a, 0.12, 0.11 + o), at(c, 0.12, 0.11 + o), [X + 0.12 + o, Y - 0.03, Z], from);
      }
      b.beam(at(a, 0.27, 0.06), at(c, 0.27, 0.06), 0.022);
    }
  },
  /** A jacket just taken off, held by the collar. */
  coat(b) {
    b.set(1, fixed(0x8f2a22), 0, 6);
    b.prism([[X - 0.04, Y - 0.07], [X + 0.62, Y - 0.2], [X + 0.66, Y + 0.18], [X - 0.04, Y + 0.05]], Z - 0.06, Z + 0.06); // prettier-ignore
    b.beam([X + 0.1, Y + 0.08, Z + 0.07], [X + 0.52, Y + 0.16, Z + 0.1], 0.1);
  },
  /** A holdall that hangs from the hand. */
  holdall(b) {
    b.set(1, fixed(0x4a4a3a), 0, 4);
    b.taper(-0.26, 0.32, 0.28, 0.58, Z - 0.02, Z + 0.24, 0.92, 0.85);
    b.set(1, fixed(0x23231d), 0, 4);
    for (const x of [-0.08, 0.14]) b.beam([x, 0.58, Z + 0.1], [0.03, 0.75, Z + 0.03], 0.02);
  },
};
