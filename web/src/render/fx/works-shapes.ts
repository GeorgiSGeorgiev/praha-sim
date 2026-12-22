// Shapes of a street repair (works-layer.ts): striped barrier boards, a small digger in four moving parts,
// a tandem roller and a heap of soil. Merged boxes with a colour per vertex, in metres; plain machines, no
// makes or logos.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Part = THREE.BufferGeometry;

export function paint(g: Part, hex: number): Part {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** A box from x0..x1, y0..y1, z0..z1. */
export function box(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  hex: number,
): Part {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return paint(g, hex);
}

function drum(x: number, y: number, r: number, w: number, hex: number): Part {
  const g = new THREE.CylinderGeometry(r, r, w, 16);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, 0);
  return paint(g, hex);
}

export function merged(parts: Part[]): Part {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

const RED = 0xc02a20;
const WHITE = 0xe8e8e2;
const YELLOW = 0xe0a81c;
const DARK = 0x24262a;
const GLASS = 0x2c3a46;

/** A barrier board across z, 1.8 m wide, red and white, on two feet, with an amber lamp. */
export const BOARD_M = 1.8;
export function boardShape(): Part {
  const parts: Part[] = [];
  const n = 6;
  const w = BOARD_M - 0.1;
  for (const y of [0.45, 0.85])
    for (let k = 0; k < n; k++) {
      const z = -w / 2 + (k * w) / n;
      parts.push(box(-0.02, 0.02, y, y + 0.22, z, z + w / n, k & 1 ? WHITE : RED));
    }
  for (const s of [-1, 1]) {
    const z = s * (w / 2 - 0.15);
    parts.push(box(-0.025, 0.025, 0, 1.1, z - 0.025, z + 0.025, 0x8a8d90));
    parts.push(box(-0.35, 0.35, 0, 0.08, z - 0.08, z + 0.08, DARK));
  }
  parts.push(box(-0.05, 0.05, 1.1, 1.26, -0.07, 0.07, 0xffb020));
  return merged(parts);
}

/** The digger's tracks (its boom looks along +x). */
export function tracksShape(): Part {
  return merged([
    box(-1.05, 1.05, 0, 0.5, -0.9, -0.55, DARK),
    box(-1.05, 1.05, 0, 0.5, 0.55, 0.9, DARK),
    box(-0.6, 0.6, 0.3, 0.6, -0.55, 0.55, 0x55585c),
    box(1.1, 1.22, 0.08, 0.4, -0.9, 0.9, YELLOW),
  ]);
}

/** Its house, turning on the tracks: engine, cab with windows. */
export function houseShape(): Part {
  return merged([
    box(-1.15, 0.6, 0.6, 1.25, -0.85, 0.85, YELLOW),
    box(-0.45, 0.65, 1.25, 2.35, -0.8, 0.05, GLASS),
    box(-0.5, 0.7, 2.35, 2.45, -0.85, 0.1, YELLOW),
    box(-0.5, -0.4, 1.25, 2.35, -0.82, 0.07, YELLOW),
    box(0.5, 0.95, 0.75, 1.2, 0.1, 0.4, DARK),
  ]);
}

/** Boom, stick: along +x from their pivot; the bucket hangs from its own. */
export const BOOM_M = 2.5;
export const STICK_M = 1.5;
export function boomShape(): Part {
  return merged([
    box(-0.1, BOOM_M + 0.1, -0.13, 0.17, -0.12, 0.12, YELLOW),
    box(0.4, 1.7, 0.2, 0.3, -0.05, 0.05, 0x9a9da0),
  ]);
}
export function stickShape(): Part {
  return merged([box(-0.25, STICK_M + 0.05, -0.1, 0.1, -0.1, 0.1, YELLOW)]);
}
export function bucketShape(): Part {
  return merged([
    box(-0.05, 0.6, -0.08, 0.02, -0.3, 0.3, DARK),
    box(-0.05, 0.05, -0.08, 0.42, -0.3, 0.3, DARK),
    box(0, 0.5, -0.08, 0.36, -0.32, -0.28, DARK),
    box(0, 0.5, -0.08, 0.36, 0.28, 0.32, DARK),
  ]);
}

/** A small tandem roller along x. */
export function rollerShape(): Part {
  return merged([
    drum(-0.85, 0.42, 0.42, 1.2, 0x7d8084),
    drum(0.85, 0.42, 0.42, 1.2, 0x7d8084),
    box(-1.2, 1.2, 0.62, 1.1, -0.55, 0.55, 0xd8681e),
    box(-0.35, 0.15, 1.1, 1.45, -0.3, 0.3, DARK),
    box(0.35, 0.5, 1.1, 1.55, -0.12, 0.12, DARK),
    box(-0.75, -0.68, 1.1, 2.1, -0.4, 0.4, DARK),
  ]);
}

/** A heap of dug-out soil, 1 m high on a radius of 1 (scaled by the layer). */
export function heapShape(): Part {
  const g = new THREE.ConeGeometry(1, 1, 11, 3);
  g.translate(0, 0.5, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const k = 1 + 0.16 * Math.sin(5.1 * x + 3.7 * z + 7.3 * p.getY(i));
    p.setXYZ(i, x * k, Math.pow(Math.max(p.getY(i), 0), 1.25), z * k);
  }
  g.computeVertexNormals();
  return paint(g, 0x6e4f33);
}
