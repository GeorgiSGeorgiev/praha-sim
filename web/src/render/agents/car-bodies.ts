// All cars, from one builder (M9 part 10): everyday ones and the rare guests have the same parts, the same number of
// faces and the same lamps and windows; only the lines differ. A body is a row of stations from the nose to the tail with
// a rounded cross-section, a glass house narrower at the roof, and pillars. Shapes are of the kind of car, not copies of a
// make: no badges, no names.
import * as THREE from 'three';
import { KIND, KIND_LOOK, type KindLook } from '../../sim/kinds';
import { fixed, GeoBuilder, type Fixed } from './geo-builder';
import { DARK, GLASS, lamps, OPT_TAXI, wheels, type Extra } from './vehicle-shapes';

const SIGN = fixed(0xf6c719);
const HUB = fixed(0x9ea3a8);
const SPOKES = fixed(0xc9cdd0);
const SEAT = fixed(0x6b4a33);
const CLOTH = fixed(0x23262b);
const SKIN = [fixed(0xe0b393), fixed(0xc68f6b)];
const SHIRT = [fixed(0x3a5f8a), fixed(0xb8493c)];
const HAIR = [fixed(0x3a2a1e), fixed(0x8a5a34)];

interface Body {
  /** Bonnet, waist and boot from the nose on: metres behind it, height. */
  deck: readonly (readonly [number, number])[];
  /** Foot and head of the windscreen, end of the roof, foot of the rear window: metres behind the nose, height. */
  house: readonly [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]]; // prettier-ignore
  /** Lower edge, wheel radius, axles (m behind the nose, m before the tail). */
  sill: number;
  r: number;
  axles: readonly [number, number];
  lamp: number;
  /** Narrower at the roof by this on each side (m). */
  lean?: number;
  /** A second colour on the stations between these two. */
  tone?: { from: number; to: number; color: Fixed };
  spokes?: boolean;
  wing?: number;
  /** No roof of its own: people inside are seen, and a soft top is drawn apart (softTopShape). */
  open?: boolean;
}

export const BODIES: Readonly<Record<number, Body>> = {
  // the family liftback one sees most
  [KIND.car]: {
    deck: [[0, 0.6], [0.3, 0.8], [1.35, 0.9], [4.05, 0.95], [4.5, 0.84]],
    house: [[1.3, 0.89], [2.1, 1.38], [3.25, 1.4], [4.15, 0.94]],
    sill: 0.26, r: 0.31, axles: [0.88, 0.95], lamp: 0.58,
  },
  [KIND.carSmall]: {
    deck: [[0, 0.64], [0.24, 0.84], [0.95, 0.96], [3.45, 1.0], [3.75, 0.86]],
    house: [[0.9, 0.95], [1.62, 1.43], [3.05, 1.45], [3.62, 0.99]],
    sill: 0.27, r: 0.29, axles: [0.72, 0.6], lamp: 0.66,
  },
  [KIND.suv]: {
    deck: [[0, 0.78], [0.2, 0.98], [1.25, 1.1], [4.3, 1.14], [4.6, 1.0]],
    house: [[1.2, 1.09], [1.95, 1.61], [3.85, 1.61], [4.42, 1.13]],
    sill: 0.36, r: 0.36, axles: [0.9, 0.92], lamp: 0.78,
  },
  [KIND.estate]: {
    deck: [[0, 0.6], [0.3, 0.8], [1.4, 0.9], [4.45, 0.96], [4.7, 0.84]],
    house: [[1.35, 0.89], [2.15, 1.4], [4.1, 1.42], [4.6, 0.95]],
    sill: 0.26, r: 0.31, axles: [0.9, 1.0], lamp: 0.58,
  },
  [KIND.saloon]: {
    deck: [[0, 0.6], [0.3, 0.8], [1.5, 0.92], [4.1, 0.99], [4.8, 0.9]],
    house: [[1.45, 0.91], [2.3, 1.38], [3.3, 1.39], [4.1, 0.98]],
    sill: 0.25, r: 0.32, axles: [0.86, 1.05], lamp: 0.6,
  },
  // the rare guests
  [KIND.sportRed]: {
    deck: [[0, 0.42], [0.45, 0.6], [1.25, 0.77], [3.7, 0.88], [4.55, 0.78]],
    house: [[1.25, 0.76], [2.2, 1.14], [2.75, 1.15], [4.0, 0.86]],
    sill: 0.17, r: 0.34, axles: [0.98, 0.92], lamp: 0.5, lean: 0.28,
  },
  [KIND.hyper]: {
    deck: [[0, 0.5], [0.35, 0.68], [1.15, 0.81], [3.6, 0.92], [4.46, 0.7]],
    house: [[1.0, 0.78], [1.95, 1.16], [2.55, 1.17], [3.85, 0.88]],
    sill: 0.17, r: 0.36, axles: [0.92, 0.84], lamp: 0.58, lean: 0.3,
    tone: { from: 2, to: 3, color: fixed(0x101418) },
  },
  [KIND.sportSaloon]: {
    deck: [[0, 0.52], [0.28, 0.76], [1.5, 0.88], [3.95, 0.95], [4.6, 0.9]],
    house: [[1.45, 0.87], [2.2, 1.33], [3.15, 1.34], [3.95, 0.95]],
    sill: 0.2, r: 0.33, axles: [0.8, 0.98], lamp: 0.58, wing: 1.12,
  },
  [KIND.classicBritish]: {
    deck: [[0, 0.42], [0.5, 0.62], [2.05, 0.78], [3.5, 0.8], [4.45, 0.52]],
    house: [[2.0, 0.77], [2.45, 1.17], [2.95, 1.18], [4.05, 0.68]],
    sill: 0.2, r: 0.33, axles: [0.95, 1.1], lamp: 0.52, lean: 0.24, spokes: true,
  },
  [KIND.classicItalian]: {
    deck: [[0, 0.38], [0.25, 0.52], [1.0, 0.7], [2.9, 0.88], [3.71, 0.84]],
    house: [[0.9, 0.67], [1.6, 1.07], [2.15, 1.08], [2.75, 0.86]],
    sill: 0.18, r: 0.31, axles: [0.72, 0.8], lamp: 0.44, lean: 0.24,
  },
  [KIND.roadster]: {
    deck: [[0, 0.48], [0.3, 0.66], [1.4, 0.8], [3.3, 0.84], [3.97, 0.7]],
    house: [[1.35, 0.79], [1.72, 1.13], [2.6, 1.17], [3.1, 0.84]],
    sill: 0.2, r: 0.29, axles: [0.74, 0.86], lamp: 0.55, open: true,
  },
  // for film shoots only: long bonnet, short boot, low roof; and one hardly longer than a man
  [KIND.muscle]: {
    deck: [[0, 0.68], [0.12, 0.88], [1.75, 0.94], [4.25, 0.98], [5.2, 0.84]],
    house: [[1.72, 0.93], [2.45, 1.31], [3.2, 1.32], [4.15, 0.97]],
    sill: 0.24, r: 0.35, axles: [0.98, 1.2], lamp: 0.66, lean: 0.24, spokes: true,
  },
  [KIND.muscleOpen]: {
    deck: [[0, 0.68], [0.12, 0.88], [1.75, 0.94], [4.25, 0.98], [5.2, 0.84]],
    house: [[1.72, 0.93], [2.45, 1.31], [3.2, 1.32], [4.15, 0.97]],
    sill: 0.24, r: 0.35, axles: [0.98, 1.2], lamp: 0.66, lean: 0.24, spokes: true, open: true,
  },
  [KIND.coupe]: {
    deck: [[0, 0.5], [0.22, 0.72], [1.6, 0.9], [4.2, 0.98], [4.75, 0.86]],
    house: [[1.55, 0.89], [2.5, 1.33], [3.15, 1.34], [4.35, 0.96]],
    sill: 0.2, r: 0.36, axles: [0.86, 1.02], lamp: 0.62, lean: 0.24,
  },
  [KIND.mini]: {
    deck: [[0, 0.58], [0.1, 0.78], [0.75, 0.86], [2.85, 0.88], [3.05, 0.74]],
    house: [[0.72, 0.85], [1.12, 1.29], [2.35, 1.31], [2.82, 0.87]],
    sill: 0.22, r: 0.25, axles: [0.48, 0.5], lamp: 0.6, lean: 0.1,
  },
}; // prettier-ignore

type P = readonly [number, number, number];

/** The skin of the body: rounded by three heights on each side. */
function skin(b: GeoBuilder, s: Body, h: number, hw: number): void {
  const D = s.deck;
  const n = D.length;
  const ring = (i: number): P[] => {
    const [d, y] = D[i]!;
    const x = h - d;
    // the ends are a little narrower than the middle
    const w = hw - (i === 0 || i === n - 1 ? 0.13 : 0);
    const mid = s.sill + (y - s.sill) * 0.55;
    return [
      [x, s.sill, w - 0.06],
      [x, mid, w],
      [x, y, w - 0.12],
      [x, y, -w + 0.12],
      [x, mid, -w],
      [x, s.sill, -w + 0.06],
    ];
  };
  const c: P = [0, 0.55, 0];
  for (let i = 0; i + 1 < n; i++) {
    const [p, q] = [ring(i), ring(i + 1)];
    const t = s.tone && i + 1 >= s.tone.from && i + 1 <= s.tone.to ? s.tone.color : null;
    for (let k = 0; k < 5; k++) {
      // (the second colour is on the flanks, the top stays)
      b.set(1, k === 2 ? null : t);
      b.quad(p[k]!, q[k]!, q[k + 1]!, p[k + 1]!, c);
    }
  }
  b.set(1);
  for (const i of [0, n - 1]) {
    const p = ring(i);
    b.quad(p[0]!, p[1]!, p[4]!, p[5]!, c);
    b.quad(p[1]!, p[2]!, p[3]!, p[4]!, c);
  }
}

/** The glass house: a glass body narrower at the top, the roof over it, and three pillars a side. */
function house(b: GeoBuilder, s: Body, h: number, hw: number, roof: Fixed, open: boolean): void {
  const [w0, w1] = [hw - 0.13, hw - 0.13 - (s.lean ?? 0.16)];
  const [a, r0, r1, e] = s.house.map(([d, y]) => [h - d, y] as const) as [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  const c: P = [(r0[0] + r1[0]) / 2, (a[1] + r0[1]) / 2, 0];
  const at = (p: readonly [number, number], w: number): P => [p[0], p[1], w];
  b.set(1, GLASS);
  b.quad(at(a, -w0), at(a, w0), at(r0, w1), at(r0, -w1), c);
  if (open) {
    // (seen from the seats and from behind too)
    b.quad(at(a, -w0), at(a, w0), at(r0, w1), at(r0, -w1), [h + 1, 2, 0]);
    return;
  }
  b.quad(at(e, -w0), at(e, w0), at(r1, w1), at(r1, -w1), c);
  for (const z of [1, -1]) b.quad(at(a, z * w0), at(r0, z * w1), at(r1, z * w1), at(e, z * w0), c);
  b.set(1, roof);
  const t = 0.05;
  b.quad([r0[0], r0[1] + 0.01, -w1], [r0[0], r0[1] + 0.01, w1], [r1[0] + t, r1[1] + t, w1 - 0.05], [r1[0] + t, r1[1] + t, -w1 + 0.05], c); // prettier-ignore
  b.quad([r1[0] + t, r1[1] + t, w1 - 0.05], [r1[0] + t, r1[1] + t, -w1 + 0.05], at(r1, -w1), at(r1, w1), c);
  // the edge of the roof, down to the glass on all sides
  b.quad(at(r0, -w1), at(r0, w1), [r0[0], r0[1] + 0.01, w1], [r0[0], r0[1] + 0.01, -w1], c);
  for (const z of [1, -1]) b.quad(at(r0, z * w1), [r0[0], r0[1] + 0.01, z * w1], [r1[0] + t, r1[1] + t, z * (w1 - 0.05)], at(r1, z * w1), c); // prettier-ignore
  // pillars lie on the glass
  const g = 0.022;
  const bar = (x0: number, x1: number, lo: number, hi: number, u0: number, u1: number): void => {
    // (from the waist at x0 to the roof at x1, `u0`, `u1` wide)
    for (const z of [1, -1]) {
      b.quad([x0, lo, z * (w0 + g)], [x0 - u0, lo, z * (w0 + g)], [x1 - u1, hi, z * (w1 + g)], [x1, hi, z * (w1 + g)], c); // prettier-ignore
      b.quad([x1 - u1, hi, z * (w1 + g)], [x1, hi, z * (w1 + g)], [x1, hi, z * (w1 - 0.05)], [x1 - u1, hi, z * (w1 - 0.05)], [x1, 0, 0]); // prettier-ignore
    }
  };
  bar(a[0], r0[0], a[1], r0[1], 0.13, 0.07);
  const m = (r0[0] + r1[0]) / 2;
  bar(m + 0.03, m + 0.03, (a[1] + e[1]) / 2, (r0[1] + r1[1]) / 2, 0.09, 0.07);
  bar(e[0] + 0.24, r1[0] + 0.16, e[1], r1[1], 0.24, 0.16);
  // the first and the last one reach round the corner of the glass
  for (const [lo, hi, s] of [[a, r0, -1], [e, r1, 1]] as const)
    for (const z of [1, -1]) b.quad(at(lo, z * w0), at(lo, z * (w0 + g)), at(hi, z * (w1 + g)), at(hi, z * w1), [lo[0] + s, lo[1] - 1, 0]); // prettier-ignore
}

/** Two people as one sees them from outside: shoulders and heads. */
function people(b: GeoBuilder, x: number, y: number): void {
  for (const [i, z] of [-0.36, 0.36].entries()) {
    b.set(1, SHIRT[i]!);
    b.taper(x - 0.13, x + 0.13, y, y + 0.4, z - 0.22, z + 0.22, 0.75);
    b.set(1, SKIN[i]!);
    b.taper(x - 0.09, x + 0.11, y + 0.42, y + 0.62, z - 0.08, z + 0.08, 0.9);
    b.set(1, HAIR[i]!);
    b.taper(x - 0.12, x + 0.06, y + 0.52, y + 0.67, z - 0.1, z + 0.1, 0.8);
  }
}

export function carBody(
  kind: number,
  extra?: Extra,
  look: KindLook = KIND_LOOK[kind]!,
): THREE.BufferGeometry {
  const s = BODIES[kind]!;
  const b = new GeoBuilder();
  const { length: L, width: W } = look;
  const h = L / 2;
  const hw = W / 2;
  skin(b, s, h, hw);
  house(b, s, h, hw, null, s.open === true);
  if (s.open) {
    // the cockpit: seats and who sits in them
    const [f, e] = [h - s.house[0][0] - 0.25, h - s.house[3][0]];
    b.set(1, SEAT);
    b.box(h - 2.62, h - 2.46, 0.8, 0.99, -hw + 0.26, hw - 0.26);
    b.set(1, CLOTH);
    const y = s.deck[2]![1] + 0.03;
    b.quad(
      [f, y, -hw + 0.2],
      [f, y, hw - 0.2],
      [e, y + 0.03, hw - 0.2],
      [e, y + 0.03, -hw + 0.2],
      [0, 0.4, 0],
    );
    // (under the roof when it is shut)
    people(b, h - 2.24, 0.47);
  }
  b.set(1, DARK);
  const [n, t] = [s.sill + 0.02, s.sill + 0.16];
  b.box(h - 0.08, h + 0.01, n, t, -hw + 0.14, hw - 0.14); // bumpers
  b.box(-h - 0.01, -h + 0.08, n, t, -hw + 0.14, hw - 0.14);
  // mirrors
  const mx = h - s.house[0][0] - 0.22;
  const my = s.house[0][1] + 0.03;
  for (const z of [1, -1])
    for (const s of [1, -1]) b.quad([mx, my, z * (hw - 0.1)], [mx, my, z * (hw + 0.02)], [mx, my + 0.13, z * (hw + 0.02)], [mx, my + 0.13, z * (hw - 0.1)], [mx + s, my, 0]); // prettier-ignore
  // (on the flat of the nose and of the tail, however low they are)
  const tail = s.deck[s.deck.length - 1]![1];
  lamps(b, L, W, Math.min(s.lamp, s.deck[0]![1] - 0.14), 0.26, Math.min(s.lamp, tail - 0.14));
  const xs = [h - s.axles[0], -h + s.axles[1]];
  wheels(b, xs, s.r, W);
  b.set(1, s.spokes ? SPOKES : HUB);
  for (const x of xs)
    for (const z of [1, -1]) {
      const k = s.r * 0.58;
      const o = z * (hw + 0.022);
      b.quad([x - k, s.r, o], [x, s.r - k, o], [x + k, s.r, o], [x, s.r + k, o], [x, s.r, 0]);
    }
  if (s.wing) {
    b.set(1);
    b.box(-h + 0.05, -h + 0.32, s.wing, s.wing + 0.035, -hw + 0.18, hw - 0.18);
    for (const z of [1, -1]) b.box(-h + 0.12, -h + 0.24, 0.9, s.wing, z * 0.5 - 0.02, z * 0.5 + 0.02);
  }
  if (kind === KIND.car) {
    b.set(1, SIGN, OPT_TAXI);
    b.box(-0.45, -0.1, 1.42, 1.58, -0.22, 0.22);
  }
  b.optional = 0;
  extra?.(b, L, W);
  return b.build(L, look.height, W);
}

/** The soft top of the open two-seater, drawn over it while it is closed (agent-layer.ts). */
export function softTopShape(): THREE.BufferGeometry {
  const look = KIND_LOOK[KIND.roadster]!;
  const b = new GeoBuilder();
  house(b, { ...BODIES[KIND.roadster]!, open: false }, look.length / 2, look.width / 2, CLOTH, false);
  return b.build(look.length, look.height, look.width);
}
