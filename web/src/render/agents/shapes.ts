// Far (box) vehicle shapes (1 × 1 × 1, base at y = 0, length along +x), scaled per instance by the kind's
// size. Vertex colours darken glass and wheels; the instance colour tints the body.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBuilder } from './geo-builder';
import { CREAM, DARK, GLASS, GREY, LIGHT, METRO, TAIL } from './vehicle-shapes';
import { KIND } from '../../sim/kinds';

function box(x0: number, x1: number, y0: number, y1: number, w: number, shade: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, w).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  const c = new Float32Array(g.getAttribute('position').count * 3).fill(shade);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/**
 * Car: a body, a glass cabin set back from the bonnet, dark wheel band, and head and tail lamps, which tell one
 * driving from one parked (their light: batch.ts).
 */
export function carBoxShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(0.18).box(-0.5, 0.5, 0, 0.18, -0.46, 0.46); // wheels / sills
  b.set(1).box(-0.5, 0.5, 0.18, 0.6, -0.5, 0.5);
  b.set(0.32).box(-0.32, 0.22, 0.6, 1, -0.45, 0.45); // cabin glass
  for (const s of [1, -1]) {
    b.set(1, s > 0 ? LIGHT : TAIL);
    for (const z of [-0.36, 0.36]) b.box(0.5 * s - 0.004, 0.5 * s + 0.004, 0.4, 0.5, z - 0.09, z + 0.09);
  }
  return b.build(1, 1, 1);
}

/** Bus, tram, train, van: a long box with a window band under the roof. */
export function boxShape(): THREE.BufferGeometry {
  return mergeGeometries([
    box(-0.5, 0.5, 0.0, 0.12, 0.96, 0.18),
    box(-0.5, 0.5, 0.12, 0.55, 1, 1),
    box(-0.49, 0.49, 0.55, 0.86, 0.98, 0.3),
    box(-0.5, 0.5, 0.86, 1, 1, 1),
  ])!;
}

/** Livery bits of the far transit box (the instance mask picks the bands). */
export const LIV_LOW_PAINT = 1;
export const LIV_UP_CREAM = 2;
export const LIV_UP_PAINT = 4;
export const LIV_METRO = 8;

/**
 * Far transit box (trams, buses, metro cars, trains, the funicular) in the same bands as the near
 * models, so a vehicle keeps its look when the detailed model hands over: running gear, the lower body
 * (paint, or metro grey with the line stripe), the glass band, the upper body (cream, paint or metro
 * grey) and a grey roof. Before 2026-12-03 the far box was the paint colour all over: a red tram turned
 * cream and grey when zooming in (user item 5).
 */
export function transitBoxShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, DARK, 0);
  b.box(-0.47, 0.47, 0, 0.09, -0.42, 0.42);
  b.set(1, null, LIV_LOW_PAINT);
  b.box(-0.5, 0.5, 0.09, 0.36, -0.5, 0.5);
  b.set(1, METRO, LIV_METRO);
  b.box(-0.5, 0.5, 0.09, 0.28, -0.5, 0.5);
  b.box(-0.5, 0.5, 0.36, 0.94, -0.49, 0.49);
  b.set(1, null, LIV_METRO);
  b.box(-0.5, 0.5, 0.28, 0.36, -0.5, 0.5);
  b.set(1, GLASS, 0);
  b.box(-0.49, 0.49, 0.36, 0.7, -0.5, 0.5);
  b.set(1, CREAM, LIV_UP_CREAM);
  b.box(-0.5, 0.5, 0.7, 0.87, -0.5, 0.5);
  b.set(1, null, LIV_UP_PAINT);
  b.box(-0.5, 0.5, 0.7, 0.87, -0.5, 0.5);
  b.set(1, GREY, LIV_UP_CREAM | LIV_UP_PAINT);
  b.box(-0.45, 0.45, 0.87, 0.93, -0.36, 0.36);
  b.optional = 0;
  return b.build(1, 1, 1);
}

/** Per kind (0–255): the livery bits of its far transit box, 0 for kinds drawn as plain far boxes. */
export function transitLiveries(): Float32Array {
  const out = new Float32Array(256);
  const red = LIV_LOW_PAINT | LIV_UP_CREAM; // PID red and cream: buses, trams, the funicular
  for (const k of [
    KIND.bus,
    KIND.trolleybus,
    KIND.funicular,
    KIND.tram,
    KIND.tramHead,
    KIND.tramTail,
    KIND.tramT3,
    KIND.tram52Head,
    KIND.tram52,
    KIND.tram52Tail,
    KIND.tram14Head,
    KIND.tram14,
    KIND.tram14Tail,
    KIND.tramT6,
  ])
    out[k] = red;
  for (const k of [KIND.train, KIND.trainHead, KIND.trainTail]) out[k] = LIV_LOW_PAINT | LIV_UP_PAINT;
  out[KIND.metro] = LIV_METRO;
  for (let k = KIND.metroA; k < KIND.metroA + 9; k++) out[k] = LIV_METRO;
  return out;
}
