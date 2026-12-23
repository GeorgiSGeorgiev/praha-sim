// Two-wheelers without their rider (riders.ts draws the rider as a person): a city bicycle and a private
// e-scooter in one batch, a motorcycle and a step-through moped in another. Built in metres around the
// middle of the wheelbase, front on +x; the instance colour is the frame or the fairing.
import type * as THREE from 'three';
import type { KindLook } from '../../sim/kinds';
import { fixed, GeoBuilder, lamp } from './geo-builder';

export const OPT_BICYCLE = 1;
export const OPT_ESCOOTER = 2;
/** The hoop two bicycles lean on. */
export const OPT_HOOP = 4;
export const OPT_MOTORCYCLE = 1;
export const OPT_MOPED = 2;

const TYRE = fixed(0x16171a);
const METAL = fixed(0x9aa0a6);
const DARK = fixed(0x25272b);
const SADDLE = fixed(0x1c1a19);
const FRONT_LAMP = lamp(0xfff2d0);
const REAR_LAMP = lamp(0xd01818);

/** A thin wheel seen through: a ring of `sides` pieces between radii r0 and r, hub and four spokes. */
function openWheel(b: GeoBuilder, x: number, r: number, half: number, sides = 12): void {
  const r0 = r - 0.045;
  const at = (rad: number, i: number, z: number): [number, number, number] => {
    const a = (i / sides) * Math.PI * 2;
    return [x + Math.cos(a) * rad, r + Math.sin(a) * rad, z];
  };
  b.set(1, TYRE);
  for (let i = 0; i < sides; i++) {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    const mid: [number, number, number] = [
      x + (Math.cos(a) * (r + r0)) / 2,
      r + (Math.sin(a) * (r + r0)) / 2,
      0,
    ];
    b.quad(at(r0, i, -half), at(r0, i + 1, -half), at(r, i + 1, -half), at(r, i, -half), mid);
    b.quad(at(r0, i, half), at(r0, i + 1, half), at(r, i + 1, half), at(r, i, half), mid);
    b.quad(at(r, i, -half), at(r, i + 1, -half), at(r, i + 1, half), at(r, i, half), mid);
  }
  b.set(1, METAL);
  b.beam([x - r0, r, 0], [x + r0, r, 0], 0.012);
  b.beam([x, 0.045, 0], [x, 2 * r - 0.045, 0], 0.012);
}

function bicycle(b: GeoBuilder): void {
  b.optional = OPT_BICYCLE;
  const R = 0.34;
  openWheel(b, -0.55, R, 0.02);
  openWheel(b, 0.55, R, 0.02);
  const crank = [-0.08, 0.3, 0] as const;
  const seat = [-0.24, 0.84, 0] as const;
  const head = [0.36, 0.86, 0] as const;
  b.set(1, null);
  b.beam([head[0] + 0.03, 0.72, 0], crank, 0.045);
  b.beam([head[0], 0.8, 0], [-0.21, 0.74, 0], 0.036);
  b.beam(seat, crank, 0.036);
  b.beam([-0.55, R, 0], crank, 0.028);
  b.beam([-0.55, R, 0], [-0.2, 0.7, 0], 0.024);
  b.beam(head, [0.55, R, 0], 0.036);
  b.set(1, DARK);
  b.beam([head[0], 0.84, 0], [head[0] - 0.02, 1.0, 0], 0.03);
  b.beam([0.34, 1.0, -0.27], [0.34, 1.0, 0.27], 0.03);
  b.beam([-0.08, 0.3, -0.09], [-0.08, 0.3, 0.09], 0.05);
  b.set(1, SADDLE);
  b.taper(-0.38, -0.12, 0.84, 0.9, -0.07, 0.07, 1.1);
  b.set(1, FRONT_LAMP);
  b.box(0.41, 0.45, 0.8, 0.86, -0.025, 0.025);
  b.set(1, REAR_LAMP);
  b.box(-0.45, -0.41, 0.74, 0.79, -0.025, 0.025);
}

function escooter(b: GeoBuilder): void {
  b.optional = OPT_ESCOOTER;
  b.set(1, TYRE);
  b.wheel(-0.46, 0.11, 0.11, -0.025, 0.025, 8);
  b.wheel(0.46, 0.11, 0.11, -0.025, 0.025, 8);
  b.set(1, null);
  b.box(-0.42, 0.32, 0.13, 0.18, -0.08, 0.08);
  b.beam([0.44, 0.14, 0], [0.34, 1.1, 0], 0.045);
  b.set(1, DARK);
  b.beam([0.34, 1.08, -0.21], [0.34, 1.08, 0.21], 0.035);
  b.set(1, FRONT_LAMP);
  b.box(0.36, 0.4, 0.98, 1.03, -0.025, 0.025);
  b.set(1, REAR_LAMP);
  b.box(-0.58, -0.55, 0.2, 0.24, -0.03, 0.03);
}

/** A steel hoop beside the bicycle, along it. */
function hoop(b: GeoBuilder): void {
  b.optional = OPT_HOOP;
  b.set(1, METAL);
  b.beam([-0.4, 0, 0.25], [-0.4, 0.8, 0.25], 0.045);
  b.beam([0.35, 0, 0.25], [0.35, 0.8, 0.25], 0.045);
  b.beam([-0.42, 0.8, 0.25], [0.37, 0.8, 0.25], 0.045);
}

function motorcycle(b: GeoBuilder): void {
  b.optional = OPT_MOTORCYCLE;
  b.set(1, TYRE);
  b.wheel(-0.7, 0.31, 0.31, -0.075, 0.075, 12);
  b.wheel(0.72, 0.31, 0.31, -0.055, 0.055, 12);
  b.set(1, METAL);
  b.wheel(-0.7, 0.31, 0.17, -0.085, 0.085, 8);
  b.wheel(0.72, 0.31, 0.17, -0.065, 0.065, 8);
  b.beam([0.7, 0.32, -0.08], [0.5, 0.9, -0.08], 0.045);
  b.beam([0.7, 0.32, 0.08], [0.5, 0.9, 0.08], 0.045);
  b.beam([-0.75, 0.38, 0.14], [0.05, 0.3, 0.14], 0.08);
  b.set(1, DARK);
  b.box(-0.25, 0.28, 0.24, 0.62, -0.16, 0.16); // engine
  b.beam([-0.7, 0.31, -0.1], [-0.15, 0.42, -0.1], 0.05);
  b.set(1, null);
  b.taper(-0.05, 0.45, 0.62, 0.88, -0.15, 0.15, 0.75); // tank
  b.prism(
    [
      [-0.98, 0.72],
      [-0.45, 0.6],
      [-0.4, 0.74],
      [-0.9, 0.84],
    ],
    -0.11,
    0.11,
  );
  b.prism(
    [
      [0.45, 0.62],
      [0.68, 0.82],
      [0.58, 1.0],
      [0.42, 0.9],
    ],
    -0.13,
    0.13,
  );
  b.set(1, SADDLE);
  b.box(-0.6, -0.05, 0.74, 0.82, -0.13, 0.13);
  b.set(1, DARK);
  b.beam([0.4, 0.98, -0.34], [0.4, 0.98, 0.34], 0.035);
  b.set(1, FRONT_LAMP);
  b.box(0.67, 0.72, 0.78, 0.9, -0.07, 0.07);
  b.set(1, REAR_LAMP);
  b.box(-1.01, -0.97, 0.74, 0.8, -0.07, 0.07);
}

function moped(b: GeoBuilder): void {
  b.optional = OPT_MOPED;
  b.set(1, TYRE);
  b.wheel(-0.58, 0.24, 0.24, -0.06, 0.06, 10);
  b.wheel(0.62, 0.24, 0.24, -0.05, 0.05, 10);
  b.set(1, METAL);
  b.wheel(-0.58, 0.24, 0.12, -0.07, 0.07, 8);
  b.wheel(0.62, 0.24, 0.12, -0.06, 0.06, 8);
  b.set(1, null);
  b.prism(
    [
      [-0.85, 0.42],
      [-0.2, 0.3],
      [-0.12, 0.7],
      [-0.82, 0.74],
    ],
    -0.17,
    0.17,
  ); // body under the seat
  b.box(-0.22, 0.32, 0.24, 0.32, -0.16, 0.16); // footboard
  b.prism(
    [
      [0.28, 0.26],
      [0.42, 0.26],
      [0.5, 0.95],
      [0.36, 0.98],
    ],
    -0.19,
    0.19,
  ); // leg shield
  b.box(0.42, 0.82, 0.48, 0.54, -0.07, 0.07);
  b.set(1, SADDLE);
  b.box(-0.8, -0.14, 0.74, 0.82, -0.14, 0.14);
  b.set(1, DARK);
  b.beam([0.4, 1.04, -0.32], [0.4, 1.04, 0.32], 0.04);
  b.beam([0.6, 0.26, 0], [0.42, 1.0, 0], 0.05);
  b.set(1, FRONT_LAMP);
  b.box(0.49, 0.53, 0.84, 0.94, -0.06, 0.06);
  b.set(1, REAR_LAMP);
  b.box(-0.88, -0.84, 0.6, 0.67, -0.07, 0.07);
}

export function bikeShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  bicycle(b);
  escooter(b);
  hoop(b);
  return b.build(l.length, l.height, l.width);
}

export function motoShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  motorcycle(b);
  moped(b);
  return b.build(l.length, l.height, l.width);
}
