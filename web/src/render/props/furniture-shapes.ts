// Benches, litter bins and street lamps (furniture.json, pipeline pack/furniture.py), each at the origin: typical ones
// of Prague, drawn plainly, with no maker's mark. A bench looks along +x and is 1.8 m long (along z); a lamp's arm
// hangs over +x. Sizes are estimates. People sit on them at SEAT_Y (sim/peds/seats.ts).
import * as THREE from 'three';
import { box, merged, paint } from '../fx/works-shapes';

const IRON = 0x23272a;
const WOOD = 0x7d5a3a;
const WOOD_B = 0x8a6643;
const STONE = 0x9a968c;
const STEEL = 0x70767b;
const GREY = 0x555c60;
const GREEN = 0x2f4536;
/** The glass of a lamp: its colour marks it as what shines at night (furniture.ts). */
export const LIGHT = 0xfff1d0;

export const SEAT_Y = 0.45;
const H = 0.9; // half the length

function tube(
  x: number,
  z: number,
  y0: number,
  y1: number,
  r0: number,
  r1: number,
  hex: number,
  n = 8,
): THREE.BufferGeometry {
  return paint(new THREE.CylinderGeometry(r1, r0, y1 - y0, n).translate(x, (y0 + y1) / 2, z), hex);
}
/** A plank along z, turned back by `a` (a backrest leans). */
function plank(x: number, y: number, w: number, t: number, a: number, hex: number): THREE.BufferGeometry {
  return paint(new THREE.BoxGeometry(w, t, 2 * H).rotateZ(a).translate(x, y, 0), hex);
}
const clean = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  for (const g of parts) g.deleteAttribute('uv');
  return merged(parts);
};

/** By kind: 0 wood with a back and iron sides, 1 wood without a back, 2 a block of stone, 3 steel and slats. */
export function benchShape(kind: number): THREE.BufferGeometry {
  if (kind === 2)
    return clean([
      box(-0.23, 0.23, SEAT_Y - 0.13, SEAT_Y, -H, H, STONE),
      box(-0.18, 0.18, -0.25, SEAT_Y - 0.13, -H + 0.12, -H + 0.42, 0x8b877e),
      box(-0.18, 0.18, -0.25, SEAT_Y - 0.13, H - 0.42, H - 0.12, 0x8b877e),
    ]);
  const frame = kind === 3 ? STEEL : IRON;
  const back = kind !== 1;
  const parts: THREE.BufferGeometry[] = [];
  const x0 = back ? -0.2 : -0.22;
  for (let k = 0; k < 4; k++) parts.push(plank(x0 + 0.055 + k * 0.115, SEAT_Y - 0.018, 0.1, 0.036, 0, k & 1 ? WOOD_B : WOOD)); // prettier-ignore
  if (back) for (let k = 0; k < 3; k++) parts.push(plank(-0.245 - k * 0.028, 0.58 + k * 0.125, 0.034, 0.105, 0.22, k & 1 ? WOOD : WOOD_B)); // prettier-ignore
  for (const z of [-H + 0.14, H - 0.14]) {
    const [a, b] = [z - 0.025, z + 0.025];
    parts.push(box(-0.21, 0.23, SEAT_Y - 0.085, SEAT_Y - 0.036, a, b, frame));
    parts.push(box(0.17, 0.22, -0.25, SEAT_Y - 0.085, a, b, frame));
    parts.push(box(-0.23, -0.18, -0.25, SEAT_Y - 0.036, a, b, frame));
    if (back) parts.push(paint(new THREE.BoxGeometry(0.045, 0.5, 0.05).rotateZ(0.22).translate(-0.285, 0.67, z), frame)); // prettier-ignore
    if (kind === 0) {
      parts.push(box(-0.2, 0.2, 0.64, 0.675, a, b, frame));
      parts.push(box(0.165, 0.2, SEAT_Y - 0.04, 0.64, a, b, frame));
    }
  }
  return clean(parts);
}

export function binShape(): THREE.BufferGeometry {
  return clean([
    tube(0, 0, -0.25, 0.1, 0.05, 0.05, IRON),
    tube(0, 0, 0.08, 0.82, 0.19, 0.22, GREEN, 12),
    tube(0, 0, 0.82, 0.86, 0.235, 0.235, IRON, 12),
    tube(0, 0, 0.8, 0.865, 0.16, 0.16, 0x0d0e0f, 12),
  ]);
}

/** By kind: 0 a mast with an arm over the road, 1 the old town's lantern, 2 a park's lamp. */
export const LAMP_HEAD = [[1.35, 7.85], [0, 3.95], [0, 4.1]] as const; // prettier-ignore
export function lampShape(kind: number): THREE.BufferGeometry {
  if (kind === 0)
    return clean([
      tube(0, 0, -0.3, 0.9, 0.095, 0.085, GREY),
      tube(0, 0, 0.9, 7.85, 0.07, 0.045, GREY),
      paint(new THREE.BoxGeometry(1.15, 0.05, 0.05).rotateZ(0.06).translate(0.55, 7.87, 0), GREY),
      box(1.0, 1.7, 7.88, 7.97, -0.13, 0.13, GREY),
      box(1.06, 1.62, 7.855, 7.88, -0.1, 0.1, LIGHT),
    ]);
  if (kind === 1) {
    const parts = [
      tube(0, 0, -0.3, 0.35, 0.15, 0.13, IRON),
      tube(0, 0, 0.35, 0.95, 0.085, 0.07, IRON),
      tube(0, 0, 0.95, 1.02, 0.1, 0.1, IRON),
      tube(0, 0, 1.02, 3.55, 0.055, 0.04, IRON),
      box(-0.03, 0.03, 3.1, 3.14, -0.32, 0.32, IRON),
      tube(0, 0, 3.55, 3.64, 0.06, 0.15, IRON, 6),
      tube(0, 0, 3.64, 4.14, 0.13, 0.2, LIGHT, 6),
      tube(0, 0, 4.14, 4.36, 0.25, 0.07, IRON, 6),
      tube(0, 0, 4.36, 4.48, 0.03, 0.012, IRON, 6),
    ];
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + Math.PI / 6;
      const bar = new THREE.BoxGeometry(0.02, 0.52, 0.02).rotateZ(-0.14).translate(0.172, 3.89, 0).rotateY(a);
      parts.push(paint(bar, IRON));
    }
    return clean(parts);
  }
  return clean([
    tube(0, 0, -0.3, 0.6, 0.075, 0.07, GREY),
    tube(0, 0, 0.6, 3.95, 0.05, 0.04, GREY),
    tube(0, 0, 3.95, 4.28, 0.12, 0.17, LIGHT, 10),
    tube(0, 0, 4.28, 4.36, 0.3, 0.26, GREY, 12),
  ]);
}
