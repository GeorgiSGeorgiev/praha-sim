// The other two Prague tram types (data/curated/tram_fleet.yaml), low-poly and without logos, in the
// same red and cream as the 15T (the instance colour paints the red):
// - Tatra T3: one 14 m high-floor car with a rounded cab front and a rounded rear end with its own
//   window, cream from the waist up, a pantograph mid-roof; it runs alone or as a coupled pair;
// - Škoda 52T ForCity Plus: five short low-floor sections with tall glazing, a white upper body and a
//   roof fairing; the cab sections are the head and the tail.
import * as THREE from 'three';
import { fixed } from './geo-builder';
import { CREAM, GREY, railShape } from './vehicle-shapes';
import type { KindLook } from '../../sim/kinds';

/** 52T upper body: the modern cream-white (tram_fleet.yaml livery.upper, estimate). */
const WHITE_52T = fixed(0xf2ebdd);

/** Tatra T3 car (both ends rounded: cab glass at the front, the rear window at the back). */
export function t3Shape(l: KindLook): THREE.BufferGeometry {
  return railShape(
    l,
    [
      [0.4, 1.15, null],
      [1.15, 2.75, CREAM],
    ],
    [[1.3, 2.3]],
    GREY,
    1.6,
    true,
  );
}

/** Škoda 52T section: red skirt, tall windows, white upper body (short cab noses: 6.3 m sections). */
export function tram52Shape(l: KindLook): THREE.BufferGeometry {
  return railShape(
    l,
    [
      [0.25, 0.9, null],
      [0.9, 3.2, WHITE_52T],
    ],
    [[1.0, 2.65]],
    GREY,
    0.9,
    true,
  );
}
