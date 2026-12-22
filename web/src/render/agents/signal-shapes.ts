// Signal heads on their poles (sim/lights.ts): the head faces +x (the vehicles or people it signals).
// The lit lamp is an optional part chosen by the instance mask, one mask per aspect kind:
// - road traffic: red, amber, green (top to bottom);
// - trams (Prague's white-bar signals): a horizontal bar for stop, a vertical bar for go;
// - pedestrians: red over green.
import type * as THREE from 'three';
import type { KindLook } from '../../sim/kinds';
import { fixed, GeoBuilder } from './geo-builder';

export const SIG_RED = 1;
export const SIG_AMBER = 2;
export const SIG_GREEN = 4;
export const SIG_STOP = 1;
export const SIG_GO = 2;

const POLE = fixed(0x3a3d40);
const HEAD = fixed(0x15171a);
const UNLIT = fixed(0x2b2b2b);
const RED = fixed(0xff2a1a);
const AMBER = fixed(0xffb21a);
const GREEN = fixed(0x2aff6a);
const WHITE = fixed(0xfff8e8);

function pole(b: GeoBuilder, top: number): void {
  b.set(1, POLE, 0);
  b.box(-0.06, 0.06, 0, top, -0.06, 0.06);
}

/** A lamp on the head's face at height y: dark glass always, the lit colour when its bit is set. */
function lamp(b: GeoBuilder, y: number, r: number, color: ReturnType<typeof fixed>, bit: number): void {
  b.set(1, UNLIT, 0);
  b.box(0.12, 0.14, y - r, y + r, -r, r);
  b.set(1, color, bit);
  b.box(0.13, 0.16, y - r, y + r, -r, r);
}

export function carSignalShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  pole(b, 2.5);
  b.set(1, HEAD, 0);
  b.box(-0.12, 0.12, 2.45, 3.45, -0.17, 0.17);
  lamp(b, 3.22, 0.11, RED, SIG_RED);
  lamp(b, 2.95, 0.11, AMBER, SIG_AMBER);
  lamp(b, 2.68, 0.11, GREEN, SIG_GREEN);
  return b.build(l.length, l.height, l.width);
}

export function tramSignalShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  pole(b, 3.1);
  b.set(1, HEAD, 0);
  b.box(-0.12, 0.12, 3.05, 3.75, -0.3, 0.3);
  b.set(1, WHITE, SIG_STOP);
  b.box(0.13, 0.16, 3.36, 3.44, -0.22, 0.22); // stop: a horizontal bar
  b.set(1, WHITE, SIG_GO);
  b.box(0.13, 0.16, 3.14, 3.66, -0.04, 0.04); // go: a vertical bar
  return b.build(l.length, l.height, l.width);
}

export function pedSignalShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  pole(b, 2.0);
  b.set(1, HEAD, 0);
  b.box(-0.1, 0.1, 1.95, 2.75, -0.14, 0.14);
  lamp(b, 2.55, 0.1, RED, SIG_RED);
  lamp(b, 2.17, 0.1, GREEN, SIG_GO);
  return b.build(l.length, l.height, l.width);
}

/** The part of the arrow head's mask that shows its body: on the left or the right of the main head. */
export const SIG_LEFT = 8;
export const SIG_RIGHT = 16;
/** Lamps of the right one: the bits of the left one shifted by this. */
export const SIG_RIGHT_SHIFT = 5;

/** An arrow pointing to the driver's left (side 1, +z) or right (-1) in the lit colour. */
function arrowLamp(
  b: GeoBuilder,
  z0: number,
  y: number,
  side: number,
  color: ReturnType<typeof fixed>,
  bit: number,
): void {
  b.set(1, color, bit);
  const bar = (z: number, w: number, h: number): void => {
    const a = z0 + side * z;
    const c = z0 + side * (z + w);
    b.box(0.13, 0.16, y - h, y + h, Math.min(a, c), Math.max(a, c));
  };
  bar(-0.11, 0.12, 0.028);
  bar(0.01, 0.034, 0.1);
  bar(0.044, 0.034, 0.064);
  bar(0.078, 0.034, 0.028);
}

/** A three-lamp head with arrows beside the main one, on the same pole. */
export function arrowSignalShape(l: KindLook): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const side of [1, -1]) {
    const z = side * 0.37;
    const shift = side > 0 ? 0 : SIG_RIGHT_SHIFT;
    b.set(1, HEAD, side > 0 ? SIG_LEFT : SIG_RIGHT);
    b.box(-0.12, 0.12, 2.45, 3.45, z - 0.17, z + 0.17);
    b.box(-0.04, 0.04, 2.9, 3.0, Math.min(0, z), Math.max(0, z));
    arrowLamp(b, z, 3.22, side, RED, SIG_RED << shift);
    arrowLamp(b, z, 2.95, side, AMBER, SIG_AMBER << shift);
    arrowLamp(b, z, 2.68, side, GREEN, SIG_GREEN << shift);
  }
  return b.build(l.length, l.height, l.width);
}
