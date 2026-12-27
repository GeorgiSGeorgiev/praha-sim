// Near models of the M5 working vehicles, low-poly, plain colours, no logos and no text:
// - a 3.5 t box truck (van cab, box body);
// - the rigid truck (7.5 t, 12–18 t) with optional bodies: a cargo box, a refuse compactor, a gritter
//   hopper with a plough blade, a recovery flatbed; amber beacons for the municipal ones;
// - an articulated lorry: a cab-over tractor and a 13.6 m curtain-sider trailer (two agents, the
//   trailer's kingpin on the tractor's fifth wheel, sim/kinds.ts);
// - a compact street sweeper;
// - police and ambulance parts added to the car and van models (bands, a light bar);
// - fire service trucks (M6): lockers with roller shutters, roof gear or a turntable ladder.
// The rigid body is authored at one reference size; each kind stretches it to its own (KIND_LOOK).
import type * as THREE from 'three';
import { fixed, GeoBuilder, lamp } from './geo-builder';
import { BLADE_M, FIFTH_WHEEL_M, GRITTER_LORRY_M, TRAILER_AXLE_M, type KindLook } from '../../sim/kinds';
import { DARK, GLASS, GREY, lamps, sides, wheels } from './vehicle-shapes';

/** Rigid truck bodies (bits of the rigid batch). */
export const OPT_CARGO = 1;
export const OPT_COMPACTOR = 2;
export const OPT_GRITTER = 4;
export const OPT_BLADE = 8;
export const OPT_FLATBED = 16;
export const OPT_BEACON = 32;
export const OPT_WASHER = 64;
/** Fire service batch: the turntable ladder (the ladder truck; the pumper-tanker has a water tank roof). */
export const OPT_LADDER = 1;
export const OPT_TANK = 2;
/** Car and van batches: police bands and light bar (car), ambulance stripe and light bar (van). */
export const OPT_POLICE = 128;
export const OPT_AMBULANCE = 128;

const BOX = fixed(0xd8d8d2);
const AMBER = lamp(0xf0a020);
const BLUE = lamp(0x2f62e0);
const BLADE = fixed(0xe0a21c);
const CURTAIN = fixed(0xcfd2d0);

/** Two beacons on a roof at height y, centred at x. */
function beacons(b: GeoBuilder, x: number, y: number, W: number, c = AMBER, opt = OPT_BEACON): void {
  b.set(1, c, opt);
  b.box(x - 0.12, x + 0.12, y, y + 0.16, W / 2 - 0.55, W / 2 - 0.25);
  b.box(x - 0.12, x + 0.12, y, y + 0.16, -W / 2 + 0.25, -W / 2 + 0.55);
  b.optional = 0;
}

/** A forward-control truck cab at the front of a body of half length h. */
function cab(b: GeoBuilder, h: number, W: number, top: number): void {
  b.set(1);
  b.prism(
    [
      [h, 0.6],
      [h, top - 0.5],
      [h - 0.25, top],
      [h - 1.8, top],
      [h - 1.8, 0.6],
    ],
    -W / 2,
    W / 2,
  );
  b.set(1, GLASS);
  b.box(h - 0.04, h + 0.02, 1.55, top - 0.55, -W / 2 + 0.15, W / 2 - 0.15);
  b.box(h - 1.2, h - 0.35, 1.6, top - 0.6, -W / 2 - 0.01, W / 2 + 0.01);
}

/** Rigid truck, authored at 8.5 × 2.5 × 3.4 m; the bodies are optional parts. */
export function rigidShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = 8.5;
  const W = 2.5;
  const H = 3.4;
  const h = L / 2;
  const back = h - 1.95; // front of the body
  cab(b, h, W, 2.9);
  b.set(1, DARK); // chassis
  b.box(-h + 0.3, h - 0.2, 0.45, 0.95, -W / 2 + 0.25, W / 2 - 0.25);
  b.set(1, BOX, OPT_CARGO);
  b.box(-h, back, 0.95, H, -W / 2, W / 2);
  b.set(1, null, OPT_COMPACTOR); // refuse body in the instance colour, a dark rear loader
  b.prism(
    [
      [back, 1.0],
      [back, 3.15],
      [back - 0.35, 3.35],
      [-h + 1.25, 3.35],
      [-h + 1.0, 3.05],
      [-h + 1.0, 1.0],
    ],
    -W / 2,
    W / 2,
  );
  b.set(1, GREY, OPT_COMPACTOR);
  b.prism(
    [
      [-h + 1.0, 0.7],
      [-h + 1.0, 3.0],
      [-h + 0.3, 2.7],
      [-h, 1.7],
      [-h, 0.7],
    ],
    -W / 2 + 0.05,
    W / 2 - 0.05,
  );
  b.set(1, GREY, OPT_GRITTER); // salt hopper, a spinner at the back
  b.prism(
    [
      [back, 1.1],
      [back, 2.6],
      [-h + 0.7, 2.6],
      [-h + 0.7, 1.4],
      [-h + 1.2, 1.0],
    ],
    -W / 2 + 0.15,
    W / 2 - 0.15,
  );
  b.set(1, DARK, OPT_GRITTER);
  b.box(-h, -h + 0.5, 0.45, 0.8, -0.45, 0.45);
  b.set(1, BLADE, OPT_BLADE); // plough blade, wider than the truck
  b.prism(
    [
      [h + 0.15, 0.2],
      [h + 0.55, 0.35],
      [h + 0.6, 1.2],
      [h + 0.3, 1.1],
    ],
    -W / 2 - 0.12,
    W / 2 + 0.12,
  );
  b.set(1, null, OPT_WASHER); // water tank, a spray bar under the front bumper
  b.prism(
    [
      [back, 1.0],
      [back, 2.7],
      [back - 0.3, 3.0],
      [-h + 0.4, 3.0],
      [-h + 0.1, 2.7],
      [-h + 0.1, 1.0],
    ],
    -W / 2 + 0.12,
    W / 2 - 0.12,
  );
  b.set(1, GREY, OPT_WASHER);
  b.box(h - 0.15, h + 0.05, 0.3, 0.45, -W / 2, W / 2);
  b.set(1, DARK, OPT_FLATBED); // recovery deck and head board
  b.box(-h, back, 0.95, 1.15, -W / 2, W / 2);
  b.box(back - 0.25, back, 1.15, 2.3, -W / 2 + 0.1, W / 2 - 0.1);
  b.optional = 0;
  beacons(b, h - 1.0, 2.9, W);
  lamps(b, L, W, 0.7, 0.1);
  wheels(b, [h - 1.0, -h + 2.2, -h + 1.0], 0.5, W, 7);
  return b.build(L, H, W);
}

/** 3.5 t box truck: a van cab and a box body. */
export function lightTruckShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  const back = h - 2.0;
  b.set(1);
  b.prism(
    [
      [h, 0.4],
      [h, 1.05],
      [h - 0.3, 1.2],
      [h - 0.95, 2.1],
      [h - 1.2, 2.45],
      [back, 2.45],
      [back, 0.4],
    ],
    -W / 2 + 0.1,
    W / 2 - 0.1,
  );
  b.set(1, GLASS);
  b.prism(
    [
      [h - 0.28, 1.22],
      [h - 0.9, 2.1],
      [h - 0.96, 2.05],
      [h - 0.34, 1.17],
    ],
    -W / 2 + 0.2,
    W / 2 - 0.2,
  );
  b.box(h - 1.85, h - 1.0, 1.3, 2.0, -W / 2 + 0.09, W / 2 - 0.09);
  b.set(1, BOX);
  b.box(-h, back - 0.05, 0.75, l.height, -W / 2, W / 2);
  b.set(1, DARK);
  b.box(-h + 0.2, back, 0.4, 0.75, -W / 2 + 0.2, W / 2 - 0.2);
  b.box(h - 0.05, h + 0.05, 0.35, 0.55, -W / 2 + 0.08, W / 2 - 0.08);
  lamps(b, L, W, 0.85, 0.15);
  wheels(b, [h - 0.85, -h + 1.4], 0.36, W);
  return b.build(L, l.height, W);
}

/** Cab-over tractor unit with a fifth wheel. */
export function tractorShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  b.set(1);
  b.prism(
    [
      [h, 0.6],
      [h, 3.0],
      [h - 0.2, 3.55],
      [h - 2.3, 3.55],
      [h - 2.3, 0.6],
    ],
    -W / 2,
    W / 2,
  );
  b.prism(
    [
      [h - 0.6, 3.55],
      [h - 1.5, l.height],
      [h - 2.3, l.height],
      [h - 2.3, 3.55],
    ],
    -W / 2 + 0.1,
    W / 2 - 0.1,
  ); // roof fairing
  b.set(1, GLASS);
  b.box(h - 0.04, h + 0.02, 1.85, 2.95, -W / 2 + 0.12, W / 2 - 0.12);
  b.box(h - 1.1, h - 0.3, 1.9, 2.8, -W / 2 - 0.01, W / 2 + 0.01);
  b.set(1, DARK);
  b.box(-h, h - 2.3, 0.5, 1.0, -W / 2 + 0.35, W / 2 - 0.35); // chassis
  b.box(-FIFTH_WHEEL_M - 0.5, -FIFTH_WHEEL_M + 0.5, 1.0, 1.15, -0.6, 0.6); // fifth wheel
  b.box(h - 0.05, h + 0.05, 0.4, 0.7, -W / 2 + 0.05, W / 2 - 0.05);
  lamps(b, L, W, 0.75, 0.1);
  wheels(b, [h - 1.25, -h + 1.4, -h + 0.45], 0.52, W, 7);
  return b.build(L, l.height, W);
}

/** 13.6 m curtain-sider semi-trailer (body in the instance colour's curtains). */
export function trailerShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width;
  const h = L / 2;
  b.set(1, CURTAIN);
  b.box(-h, h, 1.3, l.height, -W / 2, W / 2);
  b.set(1); // side rails and roof edge in the instance colour
  b.box(-h - 0.01, h + 0.01, 1.15, 1.35, -W / 2 - 0.01, W / 2 + 0.01);
  b.box(-h - 0.01, h + 0.01, l.height - 0.15, l.height + 0.01, -W / 2 - 0.01, W / 2 + 0.01);
  b.set(1, DARK);
  b.box(-h + 0.3, h - 0.5, 0.75, 1.15, -W / 2 + 0.3, W / 2 - 0.3);
  b.box(h - 3.6, h - 3.3, 0.2, 1.15, -W / 2 + 0.35, -W / 2 + 0.55); // landing legs
  b.box(h - 3.6, h - 3.3, 0.2, 1.15, W / 2 - 0.55, W / 2 - 0.35);
  b.set(1, lamp(0xc4160f));
  b.box(-h - 0.03, -h + 0.03, 0.9, 1.05, W / 2 - 0.5, W / 2 - 0.15);
  b.box(-h - 0.03, -h + 0.03, 0.9, 1.05, -W / 2 + 0.15, -W / 2 + 0.5);
  wheels(b, [-h + TRAILER_AXLE_M - 1.3, -h + TRAILER_AXLE_M, -h + TRAILER_AXLE_M + 1.3], 0.5, W, 7);
  return b.build(L, l.height, W);
}

/** Compact street sweeper: a glazed cab, a tall hopper; its brushes are parts of their own (brushes.ts). */
export function sweeperShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = l.length;
  const W = l.width - 0.5; // (the brushes reach 0.25 m beyond on both sides)
  const h = L / 2;
  const top = l.height - 0.2;
  b.set(1);
  b.box(h - 1.7, h - 0.1, 0.45, 1.05, -W / 2, W / 2);
  b.box(h - 1.7, h - 0.2, top - 0.1, top, -W / 2, W / 2);
  b.set(1, GLASS);
  b.box(h - 1.6, h - 0.15, 1.05, top - 0.1, -W / 2 + 0.06, W / 2 - 0.06);
  b.set(1);
  b.prism(
    [
      [h - 1.75, 0.45],
      [h - 1.75, l.height - 0.05],
      [-h + 0.3, l.height - 0.05],
      [-h, l.height - 0.4],
      [-h, 0.45],
    ],
    -W / 2,
    W / 2,
  );
  b.set(1, DARK); // the arms of the brushes, and the housing of the roller (they turn: brushes.ts)
  for (const s of [-1, 1])
    b.beam([h - 0.75, 0.55, s * (W / 2 - 0.15)], [h - 0.32, 0.36, s * (W / 2 - 0.18)], 0.09);
  b.box(-0.65, -0.52, 0.2, 0.55, -W / 2 + 0.15, W / 2 - 0.15);
  b.box(0.05, 0.4, 0.24, 0.55, -W / 2 + 0.2, W / 2 - 0.2);
  beacons(b, h - 0.9, top, W);
  lamps(b, L, W, 0.75, 0.1);
  wheels(b, [h - 1.15, -h + 0.75], 0.3, W, 8);
  return b.build(L, l.height, l.width);
}

/** The rigid lorry as a gritter: its box reaches from the plough blade to the tail, so the lorry sits behind its middle. */
export function gritterShape(l: KindLook): THREE.BufferGeometry {
  const g = rigidShape();
  g.scale(GRITTER_LORRY_M / l.length, 1, 2.55 / l.width);
  g.translate(-BLADE_M / 2 / l.length, 0, 0);
  return g;
}

/** A stripe on both sides of a car, leaning in with the body by `in0` and `in1`, between its rounded ends. */
function band(b: GeoBuilder, h: number, w: number, y0: number, y1: number, in0: number, in1: number): void {
  const [x0, x1] = [-h + 0.5, h - 0.6];
  for (const s of [1, -1]) {
    const [z0, z1] = [s * (w - in0), s * (w - in1)];
    b.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], [0, 0.6, 0]);
  }
}

/** Police parts for the car model: two side bands and a light bar (OPT_POLICE). */
export function policeParts(b: GeoBuilder, L: number, W: number): void {
  const h = L / 2;
  b.set(1, fixed(0x1f3f9a), OPT_POLICE);
  band(b, h, W / 2 + 0.027, 0.625, 0.71, 0.006, 0.041);
  b.set(1, fixed(0xc8dc2a), OPT_POLICE);
  band(b, h, W / 2 + 0.027, 0.71, 0.775, 0.041, 0.068);
  b.set(1, BLUE, OPT_POLICE); // light bar (cars run every vertex: one box)
  b.box(-0.55, -0.25, 1.42, 1.56, -0.6, 0.6);
  b.optional = 0;
}

/** Ambulance parts for the van model: a side stripe and a light bar (OPT_AMBULANCE). */
export function ambulanceParts(b: GeoBuilder, L: number, W: number): void {
  const h = L / 2;
  b.set(1, fixed(0x2f8f3a), OPT_AMBULANCE);
  sides(b, -h + 0.05, h - 0.32, 1.0, 1.2, W / 2 + 0.012); // (up to the slope of the bonnet)
  beacons(b, h - 1.25, 2.4, W, BLUE, OPT_AMBULANCE);
}

/**
 * Fire service truck (M6), authored 8.5 m long and stretched per kind: a forward-control cab, a body
 * of equipment lockers behind grey roller shutters in the instance red, blue beacons; the pumper-tanker
 * (CAS) carries a hose reel and suction hoses on the roof (OPT_TANK), the ladder truck a turntable and
 * the ladder folded forward over the cab (OPT_LADDER).
 */
export function fireShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const L = 8.5;
  const W = 2.5;
  const H = 3.4;
  const h = L / 2;
  const back = h - 1.95;
  cab(b, h, W, 2.9);
  b.set(1, null); // the body in the instance red, down to the chassis
  b.box(-h, back, 0.45, 2.75, -W / 2, W / 2);
  b.set(1, GREY); // roller shutters along each side
  b.box(-h + 0.2, back - 0.15, 1.1, 2.55, -W / 2 - 0.02, -W / 2);
  b.box(-h + 0.2, back - 0.15, 1.1, 2.55, W / 2, W / 2 + 0.02);
  b.set(1, DARK, OPT_TANK); // roof gear: suction hoses along each side, a hose reel at the back
  b.box(-h + 0.4, back - 0.3, 2.75, 2.9, -W / 2 + 0.15, -W / 2 + 0.45);
  b.box(-h + 0.4, back - 0.3, 2.75, 2.9, W / 2 - 0.45, W / 2 - 0.15);
  b.box(-h + 0.3, -h + 1.0, 2.75, 3.15, -0.6, 0.6);
  b.set(1, DARK, 0); // turntable over the rear axles (on a pumper it lies under the hose reel)
  b.box(-h + 0.6, -h + 2.2, 2.75, 2.95, -0.8, 0.8);
  b.set(1, fixed(0xd9d9d4), OPT_LADDER); // the ladder folded forward: two rails, the rungs between
  b.beam([-h + 0.8, 3.15, -0.48], [h + 0.9, 3.15, -0.48], 0.15);
  b.beam([-h + 0.8, 3.15, 0.48], [h + 0.9, 3.15, 0.48], 0.15);
  b.box(-h + 1.0, h + 0.7, 3.08, 3.14, -0.4, 0.4);
  b.optional = 0;
  beacons(b, h - 1.0, 2.9, W, BLUE, 0);
  lamps(b, L, W, 0.7, 0.1);
  wheels(b, [h - 1.0, -h + 2.2, -h + 1.0], 0.5, W, 6);
  return b.build(L, H, W);
}
