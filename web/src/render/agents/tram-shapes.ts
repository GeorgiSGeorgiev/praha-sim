// The other Prague tram types (data/curated/tram_fleet.yaml), low-poly and without logos, in the
// same red and cream as the 15T (the instance colour paints the red):
// - Tatra T3: one 14 m high-floor car with a rounded cab front and a rounded rear end with its own
//   window, cream from the waist up, a pantograph mid-roof; it runs alone or as a coupled pair;
// - Škoda 52T ForCity Plus: five short low-floor sections with tall glazing, a white upper body and a
//   roof fairing; the cab sections are the head and the tail;
// - Tatra T6A5: one angular high-floor car, a white line above the red, a dark grey window band;
// - Škoda 14T: five short sections, red up to over the windows, silver above and at both ends.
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

/**
 * A service tram for towing (transit/recovery.ts): one short car in works yellow with a dark stripe, a cab
 * at each end, amber beacons, and a tow bar with its hook at the rear. A plain vehicle, no real one's copy.
 */
export function recoveryTramShape(l: KindLook): THREE.BufferGeometry {
  return railShape(
    l,
    [
      [0.4, 0.75, fixed(0x24262a)],
      [0.75, 2.75, null],
    ],
    [[1.6, 2.4]],
    GREY,
    1.2,
    true,
    (b) => {
      const h = l.length / 2;
      const w = l.width / 2;
      b.set(1, fixed(0xffa318), 0);
      for (const x of [-h + 1.6, h - 1.6]) b.box(x - 0.12, x + 0.12, 2.97, 3.2, w - 0.6, w - 0.35);
      for (const x of [-h + 1.6, h - 1.6]) b.box(x - 0.12, x + 0.12, 2.97, 3.2, -w + 0.35, -w + 0.6);
      // tow bar and hook
      b.set(1, fixed(0x3a3d42), 0);
      b.box(-h - 1.15, -h + 0.4, 0.55, 0.7, -0.09, 0.09);
      b.box(-h - 1.25, -h - 1.05, 0.45, 0.85, -0.16, 0.16);
      // striped ends (red and white, as on works vehicles)
      for (const s of [-1, 1])
        for (let k = 0; k < 6; k++) {
          b.set(1, fixed(k & 1 ? 0xf0f0ea : 0xc22a20), 0);
          const z = -w + 0.2 + (k * (2 * w - 0.4)) / 6;
          b.box(s * (h + 0.03) - 0.02, s * (h + 0.03) + 0.02, 0.8, 1.0, z, z + (2 * w - 0.4) / 6);
        }
    },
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

/** Tatra T6A5 car: red, a white line, the dark window band. */
export function t6Shape(l: KindLook): THREE.BufferGeometry {
  const white = fixed(0xf0f0ec);
  return railShape(
    l,
    [
      [0.4, 1.1, null],
      [1.1, 1.3, white],
      [1.3, 2.85, fixed(0x4a4f54)],
    ],
    [[1.42, 2.55]],
    GREY,
    0.8,
    true,
  );
}

/** Škoda 14T section: red with the windows in it, silver above; silver cabs. */
export function tram14Shape(l: KindLook): THREE.BufferGeometry {
  const silver = fixed(0xb9bdc1);
  return railShape(
    l,
    [
      [0.28, 2.6, null],
      [2.6, 3.15, silver],
    ],
    [[1.05, 2.4]],
    GREY,
    1.5,
    true,
    undefined,
    silver,
  );
}
