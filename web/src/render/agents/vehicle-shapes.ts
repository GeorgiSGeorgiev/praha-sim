// Near models of the vehicles you meet in Prague, low-poly and without any logos:
// - private cars shaped like the common Czech family liftback, vans, box trucks, taxis with a roof sign;
// - PID buses and trolleybuses: red lower body, cream upper band, a glass band, amber destination sign;
// - trams like the Škoda 15T sections (red and cream, cab ends, pantograph on the middle section);
//   the Tatra T3 and the Škoda 52T are in tram-shapes.ts;
// - metro cars (light grey with a stripe in the line's colour) and double-deck suburban trains;
// - the Petřín funicular car and a river ferry.
// The instance colour paints the body (car paint, PID red, the metro line colour, ČD blue); fixed
// colours give glass, tyres, lights and liveries. Sections choose their cab end by the optional bits.
import * as THREE from 'three';
import { fixed, GeoBuilder, lamp } from './geo-builder';
import type { KindLook } from '../../sim/kinds';

export const OPT_CAB_FRONT = 1;
export const OPT_CAB_REAR = 2;
export const OPT_PANTO = 4;
export const OPT_TAXI = 8;
export const OPT_POLES = 16;
/** A rail section's plain (coupled) end: the body runs on to a short bellows (no cab there). */
export const OPT_BODY_FRONT = 32;
export const OPT_BODY_REAR = 64;

export const GLASS = fixed(0x1c2630);
const TYRE = fixed(0x141414);
export const DARK = fixed(0x2a2c2f);
export const GREY = fixed(0x8c9094);
const LIGHT = lamp(0xf4efe0); // head lamps and tail lamps glow at night (batch.ts)
const TAIL = lamp(0xc4160f);
export const CREAM = fixed(0xe9e2cf);
const LED = lamp(0xf2a019);
const SIGN = fixed(0xf6c719);
export const METRO = fixed(0xc9cdd1);
const WHITE = fixed(0xf1f1ee);

/** The two side faces of a box (z = ±hw), wound outward: for parts whose other faces are hidden. */
function sides(b: GeoBuilder, x0: number, x1: number, y0: number, y1: number, hw: number): void {
  const c: [number, number, number] = [(x0 + x1) / 2, (y0 + y1) / 2, 0];
  for (const z of [-hw, hw]) b.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], c);
}

function wheels(b: GeoBuilder, xs: number[], r: number, w: number): void {
  b.set(1, TYRE);
  for (const x of xs) {
    b.wheel(x, r, r, w / 2 - 0.28, w / 2 + 0.01);
    b.wheel(x, r, r, -w / 2 - 0.01, -w / 2 + 0.28);
  }
}

/** Head and tail lights at both ends of a body of length L at height y. */
function lamps(b: GeoBuilder, L: number, w: number, y: number, inset = 0.25): void {
  for (const s of [1, -1]) {
    b.set(1, s > 0 ? LIGHT : TAIL);
    const x = (s * L) / 2;
    b.box(x - 0.03, x + 0.03, y, y + 0.12, w / 2 - inset - 0.3, w / 2 - inset);
    b.box(x - 0.03, x + 0.03, y, y + 0.12, -w / 2 + inset, -w / 2 + inset + 0.3);
  }
}

export function carShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  b.set(1);
  b.prism(
    [
      [h, 0.3],
      [h, 0.62],
      [h - 0.3, 0.8],
      [h - 1.35, 0.88],
      [-h + 0.45, 0.92],
      [-h, 0.82],
      [-h, 0.3],
    ],
    -W / 2,
    W / 2,
  );
  b.set(1, GLASS);
  b.prism(
    [
      [h - 1.35, 0.88],
      [h - 2.15, 1.33],
      [-h + 1.05, 1.36],
      [-h + 0.5, 0.92],
    ],
    -W / 2 + 0.1,
    W / 2 - 0.1,
  );
  b.set(1);
  b.box(h - 2.2, -h + 1.1, 1.33, 1.42, -W / 2 + 0.16, W / 2 - 0.16); // roof
  b.set(1, DARK);
  b.box(h - 0.06, h + 0.04, 0.28, 0.44, -W / 2 + 0.02, W / 2 - 0.02); // bumpers
  b.box(-h - 0.04, -h + 0.06, 0.28, 0.44, -W / 2 + 0.02, W / 2 - 0.02);
  lamps(b, L, W, 0.58, 0.12);
  wheels(b, [h - 0.88, -h + 0.95], 0.31, W);
  b.set(1, SIGN, OPT_TAXI);
  b.box(-0.45, -0.1, 1.42, 1.58, -0.22, 0.22);
  b.optional = 0;
  return b.build(L, l.height, W);
}

export function vanShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  b.set(1);
  b.prism(
    [
      [h, 0.35],
      [h, 1.05],
      [h - 0.3, 1.2],
      [h - 1.0, 2.1],
      [h - 1.3, 2.4],
      [-h, 2.4],
      [-h, 0.35],
    ],
    -W / 2,
    W / 2,
  );
  b.set(1, GLASS);
  b.prism(
    [
      [h - 0.28, 1.22],
      [h - 0.98, 2.12],
      [h - 1.04, 2.07],
      [h - 0.34, 1.17],
    ],
    -W / 2 + 0.1,
    W / 2 - 0.1,
  );
  b.box(h - 1.9, h - 1.05, 1.3, 1.95, -W / 2 - 0.01, W / 2 + 0.01); // cab side windows
  b.set(1, DARK);
  b.box(h - 0.05, h + 0.05, 0.3, 0.5, -W / 2, W / 2);
  lamps(b, L, W, 0.85, 0.1);
  wheels(b, [h - 0.95, -h + 1.05], 0.34, W);
  return b.build(L, l.height, W);
}

export function truckShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  b.set(1); // cab in the instance colour
  b.prism(
    [
      [h, 0.6],
      [h, 2.4],
      [h - 0.25, 2.9],
      [h - 1.8, 2.9],
      [h - 1.8, 0.6],
    ],
    -W / 2,
    W / 2,
  );
  b.set(1, GLASS);
  b.box(h - 0.04, h + 0.02, 1.55, 2.35, -W / 2 + 0.15, W / 2 - 0.15);
  b.box(h - 1.2, h - 0.35, 1.6, 2.3, -W / 2 - 0.01, W / 2 + 0.01);
  b.set(1, fixed(0xd8d8d2)); // cargo box
  b.box(-h, h - 1.95, 0.95, l.height, -W / 2, W / 2);
  b.set(1, DARK);
  b.box(-h + 0.3, h - 0.2, 0.45, 0.95, -W / 2 + 0.25, W / 2 - 0.25);
  lamps(b, L, W, 0.7, 0.1);
  wheels(b, [h - 1.0, -h + 2.2, -h + 1.0], 0.5, W);
  return b.build(L, l.height, W);
}

/** PID bus (and trolleybus with poles). */
export function busShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  b.set(1); // red lower body
  b.box(-h, h, 0.3, 1.15, -W / 2, W / 2);
  b.set(1, GLASS);
  b.box(-h + 0.02, h - 0.02, 1.15, 2.5, -W / 2 + 0.03, W / 2 - 0.03);
  b.prism(
    [
      [h, 0.7],
      [h + 0.02, 2.5],
      [h - 0.1, 2.5],
      [h - 0.1, 0.7],
    ],
    -W / 2 + 0.08,
    W / 2 - 0.08,
  ); // front windscreen down low
  b.set(1, CREAM);
  b.box(-h, h, 2.5, 2.85, -W / 2, W / 2);
  b.box(-h + 0.02, h - 0.02, 1.15, 2.5, -W / 2 + 0.06, W / 2 - 0.06); // the glass band's inner body
  b.set(1, GREY);
  b.box(-1.2, 2.2, 2.85, 3.08, -W / 2 + 0.35, W / 2 - 0.35); // roof air conditioning
  b.set(1, LED);
  b.box(h - 0.01, h + 0.03, 2.3, 2.47, -0.85, 0.85);
  b.set(1, DARK); // doors on the kerb side (right: +z)
  for (const x of [h - 1.6, 0.2, -h + 2.2]) b.box(x - 0.6, x + 0.6, 0.32, 2.45, W / 2 - 0.02, W / 2 + 0.02);
  lamps(b, L, W, 0.5, 0.15);
  wheels(b, [h - 2.6, -h + 3.2], 0.5, W);
  b.set(1, DARK, OPT_POLES);
  b.beam([-0.5, 3.0, 0.35], [-6.3, 4.9, 0.35], 0.07);
  b.beam([-0.5, 3.0, -0.35], [-6.3, 4.9, -0.35], 0.07);
  b.optional = 0;
  return b.build(L, l.height, W);
}

/**
 * A rail section (tram, metro car, train car) of length L with a cab at the front (+x, OPT_CAB_FRONT)
 * and/or the rear (−x, OPT_CAB_REAR); bellows at the other ends. Bands: [y0, y1, colour] from the
 * bottom (null colour = the instance colour), and the glass bands.
 */
export function railShape(
  l: KindLook,
  bands: [number, number, ReturnType<typeof fixed>][],
  glass: [number, number][],
  roof: ReturnType<typeof fixed>,
  nose: number,
  panto: boolean,
): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  const top = bands[bands.length - 1]![1];
  // the body between the cab zones (always), the cab zones as optional ends
  for (const [y0, y1, c] of bands) {
    b.set(1, c, 0);
    b.box(-h + nose, h - nose, y0, y1, -W / 2, W / 2);
  }
  b.set(1, GLASS, 0);
  for (const [y0, y1] of glass) b.box(-h + nose + 0.3, h - nose - 0.3, y0, y1, -W / 2 - 0.02, W / 2 + 0.02);
  b.set(1, roof, 0);
  b.box(-h + nose + 0.5, h - nose - 0.5, top, top + 0.22, -W / 2 + 0.35, W / 2 - 0.35);
  for (const end of [1, -1]) {
    const cab = end > 0 ? OPT_CAB_FRONT : OPT_CAB_REAR;
    const x0 = end * (h - nose);
    const x1 = end * h;
    // cab: the body bands with a sloped nose, glass windscreen, lights
    for (const [y0, y1, c] of bands) {
      b.set(1, c, cab);
      const slope = (y1 - bands[0]![0]) / (top - bands[0]![0]);
      const xe = end * (h - nose * 0.45 * slope);
      b.prism(
        [
          [x0, y0],
          [end * h - end * nose * 0.45 * ((y0 - bands[0]![0]) / (top - bands[0]![0])), y0],
          [xe, y1],
          [x0, y1],
        ],
        -W / 2,
        W / 2,
      );
    }
    b.set(1, GLASS, cab);
    const [g0, g1] = glass[glass.length - 1]!;
    const sl = (y: number) => end * (h - nose * 0.45 * ((y - bands[0]![0]) / (top - bands[0]![0])) + 0.03);
    b.prism(
      [
        [sl(g0), g0],
        [sl(g1), g1],
        [sl(g1) - end * 0.12, g1],
        [sl(g0) - end * 0.12, g0],
      ],
      -W / 2 + 0.15,
      W / 2 - 0.15,
    );
    b.set(1, LED, cab);
    b.box(sl(g1) - end * 0.08, sl(g1), g1 + 0.05, g1 + 0.25, -0.6, 0.6);
    b.set(1, end > 0 ? LIGHT : TAIL, cab);
    const ly = bands[0]![0] + 0.5;
    b.box(x1 - 0.04, x1 + 0.03, ly, ly + 0.15, W / 2 - 0.55, W / 2 - 0.25);
    b.box(x1 - 0.04, x1 + 0.03, ly, ly + 0.15, -W / 2 + 0.25, -W / 2 + 0.55);
    // a coupled end without a cab: the body, glass and roof run on to a short dark bellows, so the
    // sections of a tram read as one vehicle (before 2026-12-03 middle sections had no ends at all)
    const body = end > 0 ? OPT_BODY_FRONT : OPT_BODY_REAR;
    const xb = end * (h - 0.15);
    const lo = Math.min(x0, xb);
    const hi = Math.max(x0, xb);
    // side panels only (the bottom and the ends are never seen): 12 vertices a band, not a box's 36
    for (let i = 0; i < bands.length; i++) {
      const [y0, , c] = bands[i]!;
      let j = i;
      while (j + 1 < bands.length && bands[j + 1]![2] === c) j++; // runs of one colour as one panel
      b.set(1, c, body);
      sides(b, lo, hi, y0, bands[j]![1], W / 2);
      i = j;
    }
    b.set(1, roof, body);
    const rw = W / 2 - 0.35;
    const c0: [number, number, number] = [(lo + hi) / 2, top, 0];
    b.quad([lo, top + 0.22, -rw], [hi, top + 0.22, -rw], [hi, top + 0.22, rw], [lo, top + 0.22, rw], c0);
    b.set(1, DARK, body);
    b.box(Math.min(xb, x1), Math.max(xb, x1), bands[0]![0] + 0.1, top - 0.1, -W / 2 + 0.2, W / 2 - 0.2);
  }
  // running gear
  b.set(1, DARK, 0);
  b.box(-h + 1, h - 1, 0, bands[0]![0], -W / 2 + 0.3, W / 2 - 0.3);
  if (panto) {
    b.set(1, DARK, OPT_PANTO);
    const y = top + 0.22;
    b.beam([-0.9, y, 0], [0.2, y + 0.75, 0], 0.06);
    b.beam([0.2, y + 0.75, 0], [-0.4, y + 1.1, 0], 0.06);
    b.box(-0.9, 0.1, y + 1.08, y + 1.14, -0.8, 0.8);
  }
  b.optional = 0;
  return b.build(L, l.height, W);
}

/** Škoda 15T-like tram section: red low body, glass band, cream band above. */
export function tramShape(l: KindLook): THREE.BufferGeometry {
  return railShape(
    l,
    [
      [0.3, 1.2, null],
      [1.2, 2.5, CREAM],
      [2.5, 3.0, CREAM],
    ],
    [[1.25, 2.4]],
    GREY,
    1.4,
    true,
  );
}

/** Metro car: light grey body, a stripe in the line colour (instance colour), dark window band. */
export function metroShape(l: KindLook): THREE.BufferGeometry {
  return railShape(
    l,
    [
      [0.5, 1.0, METRO],
      [1.0, 1.25, null],
      [1.25, 3.4, METRO],
    ],
    [[1.45, 2.55]],
    GREY,
    1.3,
    false,
  );
}

/** Double-deck suburban train car: blue body (instance colour), two window rows, a white band. */
export function trainShape(l: KindLook): THREE.BufferGeometry {
  return railShape(
    l,
    [
      [0.45, 2.3, null],
      [2.3, 2.6, WHITE],
      [2.6, 4.3, null],
    ],
    [
      [1.0, 1.85],
      [2.95, 3.85],
    ],
    GREY,
    2.0,
    true,
  );
}

/** The Petřín funicular car: red with a cream upper body and a long glass band. */
export function funicularShape(l: KindLook): THREE.BufferGeometry {
  return railShape(
    l,
    [
      [0.4, 1.3, null],
      [1.3, 3.0, CREAM],
    ],
    [[1.4, 2.6]],
    GREY,
    0.9,
    false,
  );
}

export function ferryShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  b.set(1); // hull
  b.prism(
    [
      [h, 0.9],
      [h - 1.5, 0],
      [-h + 0.5, 0],
      [-h, 0.9],
    ],
    -W / 2,
    W / 2,
  );
  b.set(1, DARK);
  b.box(-h + 0.3, h - 0.6, 0.0, 0.25, -W / 2 - 0.02, W / 2 + 0.02);
  b.set(1, WHITE);
  b.box(-h + 2, h - 3, 0.9, 2.2, -W / 2 + 0.4, W / 2 - 0.4);
  b.set(1, GLASS);
  b.box(-h + 2.2, h - 3.2, 1.3, 1.95, -W / 2 + 0.38, W / 2 - 0.38);
  b.set(1, GREY);
  b.box(-h + 1.8, h - 2.8, 2.2, 2.35, -W / 2 + 0.3, W / 2 - 0.3);
  return b.build(L, l.height, W);
}
