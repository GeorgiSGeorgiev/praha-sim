// The boats of the Vltava as plain shapes of our own, in metres: x to the bow, y up from the waterline. The
// first vertex colour (no fixed colour) takes the instance's (canopies, small hulls). Sizes come from
// data/curated/boats.B1.yaml, looks are estimates; no name, logo or livery is copied.
import * as THREE from 'three';
import { fixed, GeoBuilder, lamp, type Fixed } from '../agents/geo-builder';

const WHITE = fixed(0xeceae2);
const CREAM = fixed(0xddd3bb);
const DECK = fixed(0xa98a62);
const WOOD = fixed(0x6e4526);
const GLASS = fixed(0x33454f);
/** Cabin windows: dark by day, lit at night. */
const CABIN = lamp(0xffd9a0);
const RED = fixed(0x8e2320);
const BLACK = fixed(0x1c1d20);
const RUST = fixed(0x4a2a22);
const GRAVEL = fixed(0x85827a);
const BLUE = fixed(0x1f4e8c);
const YELLOW = fixed(0xd9b52c);
const SKIN = fixed(0xc99a78);
const OAR = fixed(0xc9a774);

/** The kinds in one batch of small boats (instance mask: which one is drawn). */
export const SMALL = { pedal: 1, swan: 2, rowing: 4, shell: 8, venice: 16, police: 32 } as const;

/** A hull from above: straight sides, round stern, pointed bow; wider at the deck than at the water. */
function hull(
  b: GeoBuilder,
  L: number,
  B: number,
  y0: number,
  y1: number,
  c: Fixed,
  deck: Fixed,
  bow = 0.24,
) {
  const h = L / 2;
  const w = B / 2;
  const ring = (k: number): [number, number][] => [
    [-h * (0.98 + 0.02 * k), -w * 0.72 * k],
    [-h * 0.93, -w * k],
    [h * (1 - 2 * bow), -w * k],
    [h * (1 - bow * 0.9), -w * 0.72 * k],
    [h * (0.9 + 0.1 * k), 0],
    [h * (1 - bow * 0.9), w * 0.72 * k],
    [h * (1 - 2 * bow), w * k],
    [-h * 0.93, w * k],
    [-h * (0.98 + 0.02 * k), w * 0.72 * k],
  ];
  const lo = ring(0.82);
  const hi = ring(1);
  const mid = [0, (y0 + y1) / 2, 0] as const;
  b.set(1, c);
  for (let i = 0; i < lo.length; i++) {
    const j = (i + 1) % lo.length;
    const [p, q, r, s] = [lo[i]!, lo[j]!, hi[j]!, hi[i]!];
    b.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [r[0], y1, r[1]], [s[0], y1, s[1]], mid);
  }
  b.set(1, deck);
  for (let i = 1; i + 1 < hi.length; i++)
    b.tri(
      [hi[0]![0], y1, hi[0]![1]],
      [hi[i]![0], y1, hi[i]![1]],
      [hi[i + 1]![0], y1, hi[i + 1]![1]],
      [0, y0 - 5, 0],
    );
}

/** A row of windows along both sides of a cabin. */
function windows(
  b: GeoBuilder,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  w: number,
  pitch: number,
): void {
  const n = Math.max(1, Math.round((x1 - x0) / pitch));
  const d = (x1 - x0) / n;
  for (let i = 0; i < n; i++)
    for (const s of [-1, 1]) {
      const z = s * (w + 0.03);
      const [a, c] = [x0 + i * d + d * 0.12, x0 + (i + 1) * d - d * 0.12];
      b.quad([a, y0, z], [c, y0, z], [c, y1, z], [a, y1, z], [0, y0, 0]);
    }
}

/** Handrails of thin bars. */
function rail(b: GeoBuilder, x0: number, x1: number, y: number, w: number): void {
  for (const s of [-1, 1]) {
    b.box(x0, x1, y + 0.95, y + 1.02, s * w - 0.03, s * w + 0.03);
    const n = Math.max(2, Math.round((x1 - x0) / 3));
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      b.box(x - 0.03, x + 0.03, y, y + 0.95, s * w - 0.03, s * w + 0.03);
    }
  }
}

function person(b: GeoBuilder, x: number, z: number, y: number, c: Fixed): void {
  b.set(1, c);
  b.box(x - 0.13, x + 0.13, y, y + 0.55, z - 0.2, z + 0.2);
  b.box(x + 0.05, x + 0.5, y - 0.02, y + 0.13, z - 0.16, z + 0.16);
  b.set(1, SKIN);
  b.box(x - 0.1, x + 0.1, y + 0.6, y + 0.84, z - 0.1, z + 0.1);
}

/** 74 m long, almost all glass. */
export function glassBoat(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  hull(b, 60, 8, -0.4, 1.1, WHITE, CREAM);
  b.set(1, fixed(0xf4f2ec));
  b.box(-25, 19, 3.35, 3.6, -3.5, 3.5);
  b.set(1, GLASS);
  b.prism([[-24.5, 1.1], [20.5, 1.1], [18.5, 3.35], [-24.5, 3.35]], -3.35, 3.35); // prettier-ignore
  b.set(1, CABIN);
  windows(b, -24, 18, 1.35, 3.15, 3.35, 2.6);
  b.set(1, WHITE);
  for (let x = -24; x <= 18; x += 5.25) b.box(x - 0.1, x + 0.1, 1.1, 3.4, -3.42, 3.42);
  b.box(8, 12, 3.6, 5.1, -1.4, 1.4);
  b.set(1, GLASS);
  b.box(8.2, 12.1, 4.1, 4.9, -1.45, 1.45);
  b.set(1, WHITE);
  rail(b, -24, 6, 3.6, 3.3);
  return b.build(60, 4.5, 8);
}

/** A flat motor boat with a long cabin and an open deck at the back. */
export function motorBoat(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  hull(b, 38, 5.6, -0.4, 1.0, WHITE, DECK);
  b.set(1, null);
  for (const s of [-1, 1]) b.box(-17, 10, 0.55, 0.85, s * 2.8 - 0.03, s * 2.8 + 0.03);
  b.set(1, WHITE);
  b.box(-6, 11, 1.0, 3.0, -2.2, 2.2);
  b.box(11, 13.5, 1.0, 3.4, -1.5, 1.5);
  b.set(1, CABIN);
  windows(b, -5.7, 10.7, 1.6, 2.6, 2.2, 1.9);
  b.set(1, GLASS);
  b.box(12.4, 13.56, 2.2, 3.1, -1.4, 1.4);
  b.set(1, WHITE);
  b.box(-17, 11.4, 3.0, 3.16, -2.5, 2.5); // the roof goes on over the open deck
  for (let x = -16.5; x < -6; x += 3.4)
    for (const z of [-2.3, 2.3]) b.box(x, x + 0.1, 1, 3, z - 0.05, z + 0.05);
  rail(b, -17, -6, 1.0, 2.5);
  b.set(1, WOOD);
  for (let x = -15.5; x < -7; x += 2.4)
    for (const z of [-1.3, 1.3]) b.box(x, x + 1.1, 1.65, 1.72, z - 0.55, z + 0.55);
  return b.build(38, 3.5, 5.6);
}

/** A paddle steamer: white upper works, funnel, red wheel boxes. */
export function steamer(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  hull(b, 58, 6, -0.4, 1.2, WHITE, DECK, 0.18);
  b.set(1, RED);
  for (const s of [-1, 1]) {
    b.box(-28, 24, -0.1, 0.12, s * 2.7 - 0.12, s * 2.7 + 0.12);
    // half-round boxes over the wheels
    const arc = Array.from({ length: 9 }, (_, i): [number, number] => {
      const a = (Math.PI * i) / 8;
      return [-1 + 3.4 * Math.cos(a), 0.6 + 2.6 * Math.sin(a)];
    });
    b.prism(arc, s > 0 ? 3 : -4.7, s > 0 ? 4.7 : -3);
  }
  b.set(1, WHITE);
  b.box(-22, 16, 1.2, 3.3, -2.4, 2.4);
  b.box(-24, 19, 3.3, 3.45, -2.9, 2.9);
  b.set(1, CABIN);
  windows(b, -21.5, 15.5, 1.8, 2.8, 2.4, 1.7);
  b.set(1, WHITE);
  rail(b, -23.5, 18.5, 3.45, 2.8);
  b.box(6, 9, 3.45, 5.5, -1.4, 1.4); // the bridge
  b.set(1, GLASS);
  b.box(6.4, 9.05, 4.4, 5.2, -1.45, 1.45);
  b.set(1, BLACK);
  const n = 10;
  for (let i = 0; i < n; i++) {
    const [p, q] = [(2 * Math.PI * i) / n, (2 * Math.PI * (i + 1)) / n];
    const at = (a: number, y: number) => [-1 + 0.62 * Math.cos(a), y, 0.62 * Math.sin(a)] as const;
    b.quad(at(p, 3.4), at(q, 3.4), at(q, 8.2), at(p, 8.2), [-1, 5, 0]);
  }
  b.set(1, RED);
  b.box(-1.65, -0.35, 7.1, 7.6, -0.65, 0.65);
  b.set(1, null);
  b.box(-22, -4, 5.6, 5.68, -2.8, 2.8); // the awning at the back
  b.set(1, WHITE);
  for (let x = -21.8; x <= -4; x += 4.4)
    for (const z of [-2.7, 2.7]) b.box(x, x + 0.08, 3.45, 5.6, z - 0.04, z + 0.04);
  return b.build(58, 4.5, 9.4);
}

/** A cargo barge: an open hold with gravel, the wheelhouse at the back. */
export function barge(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  hull(b, 72, 9.6, -0.5, 1.3, BLACK, RUST, 0.12);
  b.set(1, RUST);
  for (const s of [-1, 1]) b.box(-24, 28, 1.3, 2.1, s * 3.9 - 0.1, s * 3.9 + 0.1);
  b.box(-24.1, -23.9, 1.3, 2.1, -3.9, 3.9);
  b.box(27.9, 28.1, 1.3, 2.1, -3.9, 3.9);
  b.set(1, GRAVEL);
  for (const [x, l, h] of [[-15, 9, 1.5], [0, 10, 1.9], [15, 11, 1.6]] as const) b.taper(x - l, x + l, 1.2, 1.4 + h, -3.7, 3.7, 0.35, 0.12); // prettier-ignore
  b.set(1, WHITE);
  b.box(-33, -27, 1.3, 3.4, -2.8, 2.8);
  b.box(-31.5, -28.2, 3.4, 5.2, -1.6, 1.6);
  b.set(1, GLASS);
  b.box(-31.4, -28.15, 4.1, 4.9, -1.65, 1.65);
  b.set(1, CABIN);
  windows(b, -32.6, -27.4, 2.1, 2.9, 2.8, 1.7);
  return b.build(72, 4, 9.6);
}

/** The ferry and the electric boats: a low open boat under a flat roof. */
export function openBoat(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  hull(b, 11, 3.6, -0.3, 0.7, WHITE, DECK);
  b.set(1, null);
  for (const s of [-1, 1]) b.box(-4.8, 2.6, 0.4, 0.58, s * 1.8 - 0.02, s * 1.8 + 0.02);
  b.set(1, WHITE);
  b.box(-4.9, 3, 2.5, 2.62, -1.7, 1.7);
  for (const x of [-4.7, -1, 2.7])
    for (const z of [-1.55, 1.55]) b.box(x, x + 0.08, 0.7, 2.5, z - 0.04, z + 0.04);
  b.set(1, GLASS);
  b.box(2.7, 2.78, 1.3, 2.4, -1.5, 1.5);
  b.set(1, WOOD);
  for (const z of [-1.2, 1.2]) b.box(-4.4, 1.6, 0.95, 1.08, z - 0.3, z + 0.3);
  const coats = [0x2b3a55, 0x7a2f2f, 0x3f5a46, 0xb59a6a, 0x55504a].map(fixed);
  for (let i = 0; i < 5; i++) person(b, -3.8 + i * 1.15, i % 2 ? 1.2 : -1.2, 1.08, coats[i]!);
  return b.build(11, 2.6, 3.6);
}

/** Hotel boats and the theatre boat: rows of cabins on a flat hull. */
export function hotelBoat(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  hull(b, 90, 12, -0.6, 1.4, BLACK, DECK, 0.1);
  b.set(1, null);
  b.box(-40, 36, 1.4, 6.6, -5, 5);
  b.set(1, WHITE);
  for (const y of [1.4, 4.0, 6.6]) b.box(-41, 37, y, y + 0.18, -5.7, 5.7);
  b.box(18, 26, 6.7, 8.4, -2.5, 2.5);
  b.set(1, CABIN);
  windows(b, -39, 35, 2.2, 3.4, 5, 3.2);
  windows(b, -39, 35, 4.8, 6.0, 5, 3.2);
  b.set(1, WHITE);
  rail(b, -40, 17, 6.78, 5.5);
  return b.build(90, 7, 12);
}

/** Pedal boats, swans, rowing boats, eights, the small canal boats and the police, one shown per instance. */
export function smallBoats(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const blue = fixed(0x35506e);
  const grey = fixed(0x55524c);
  // pedal boat: two floats, seats
  b.set(1, null, SMALL.pedal);
  for (const s of [-1, 1]) b.taper(-1.5, 1.5, -0.15, 0.32, s * 0.6 - 0.24, s * 0.6 + 0.24, 1.0, 1.0);
  b.box(-1.0, 1.0, 0.3, 0.42, -0.8, 0.8);
  b.box(-0.75, -0.6, 0.4, 1.0, -0.7, 0.7);
  person(b, -0.4, -0.36, 0.44, blue);
  person(b, -0.4, 0.36, 0.44, RED);
  // the swan
  b.set(1, WHITE, SMALL.swan);
  b.taper(-1.6, 1.4, -0.15, 0.55, -0.8, 0.8, 1.05, 1.05);
  b.taper(-1.6, -0.7, 0.5, 1.2, -0.75, 0.75, 0.5, 0.8);
  b.beam([1.2, 0.5, 0], [1.45, 1.55, 0], 0.26);
  b.beam([1.42, 1.6, 0], [1.2, 1.95, 0], 0.24);
  b.box(1.05, 1.5, 1.82, 2.08, -0.14, 0.14);
  b.set(1, fixed(0xe07a28));
  b.box(1.48, 1.78, 1.84, 1.95, -0.07, 0.07);
  person(b, -0.2, -0.36, 0.56, grey);
  person(b, -0.2, 0.36, 0.56, blue);
  // rowing boat
  b.set(1, WOOD, SMALL.rowing);
  hull(b, 4, 1.4, -0.12, 0.38, null, WOOD, 0.3);
  b.set(1, OAR);
  for (const s of [-1, 1]) b.beam([-0.2, 0.55, s * 0.4], [-0.75, 0.05, s * 2.0], 0.06);
  person(b, 0.1, 0, 0.42, WHITE);
  person(b, -1.2, 0, 0.42, RED);
  // an eight: a needle with eight rowers and the cox
  b.set(1, WHITE, SMALL.shell);
  hull(b, 17.5, 0.62, -0.08, 0.22, CREAM, CREAM, 0.42);
  for (let i = 0; i < 8; i++) {
    const x = -4.6 + i * 1.35;
    b.set(1, OAR);
    b.beam([x, 0.42, 0], [x - 0.5, 0.04, (i % 2 ? 1 : -1) * 3.1], 0.05);
    person(b, x, 0, 0.24, BLUE);
  }
  person(b, -6.4, 0, 0.24, RED);
  // the small canal boats: dark varnish under a canopy
  b.set(1, WOOD, SMALL.venice);
  hull(b, 6.5, 2.1, -0.2, 0.6, WOOD, DECK, 0.3);
  b.set(1, null);
  b.prism([[-2.6, 1.95], [1.4, 1.95], [1.2, 2.12], [-2.4, 2.12]], -1.0, 1.0); // prettier-ignore
  b.set(1, WOOD);
  for (const x of [-2.4, 1.2]) for (const z of [-0.9, 0.9]) b.box(x, x + 0.06, 0.6, 1.95, z - 0.03, z + 0.03);
  for (let i = 0; i < 4; i++) person(b, -1.9 + i * 0.85, i % 2 ? 0.55 : -0.55, 0.85, i % 2 ? grey : blue);
  person(b, 2.0, 0, 0.9, WHITE);
  // the river police
  b.set(1, WHITE, SMALL.police);
  hull(b, 7, 2.5, -0.25, 0.85, WHITE, grey, 0.32);
  b.set(1, BLUE);
  for (const s of [-1, 1]) b.box(-2.9, 1.2, 0.42, 0.6, s * 1.23 - 0.02, s * 1.23 + 0.02);
  b.set(1, YELLOW);
  for (const s of [-1, 1]) b.box(-2.9, 1.2, 0.3, 0.42, s * 1.22 - 0.02, s * 1.22 + 0.02);
  b.set(1, WHITE);
  b.box(-1.2, 1.2, 0.85, 2.0, -0.85, 0.85);
  b.set(1, GLASS);
  b.box(-1.0, 1.24, 1.3, 1.85, -0.88, 0.88);
  b.set(1, BLUE);
  b.box(-0.2, 0.1, 2.0, 2.16, -0.6, 0.6);
  return b.build(1, 1, 1);
}
