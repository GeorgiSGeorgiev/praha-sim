// What stands in the parks besides benches (furniture.json `play`, pipeline pack/playthings.py), each at the origin,
// looking along +x: drinking fountains, playground things, boards, and a metre of a wooden pier (1 m wide along z,
// stretched to its width). Plain, typical shapes; sizes are estimates.
import * as THREE from 'three';
import { box, merged, paint } from '../fx/works-shapes';

const IRON = 0x23272a;
const STEEL = 0x8d949a;
const WOOD = 0x8f6a45;
const WOOD_B = 0x9c7750;
const GREY_WOOD = 0x9a8a74;
const RED = 0xb5402c;
const BLUE = 0x2f6a94;
const YELLOW = 0xd9a62e;
const SAND = 0xd8c08c;

const clean = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  for (const g of parts) g.deleteAttribute('uv');
  return merged(parts);
};

/** A round bar from a to b. */
function bar(
  a: readonly number[],
  b: readonly number[],
  r: number,
  hex: number,
  n = 6,
): THREE.BufferGeometry {
  const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const d = q.clone().sub(p);
  const g = new THREE.CylinderGeometry(r, r, d.length(), n);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return paint(g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), hex);
}

function fountain(): THREE.BufferGeometry[] {
  return [
    bar([0, -0.2, 0], [0, 0.82, 0], 0.09, 0x3d5a50, 10),
    paint(new THREE.CylinderGeometry(0.2, 0.12, 0.12, 12).translate(0, 0.86, 0), 0x3d5a50),
    paint(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 12).translate(0, 0.925, 0), STEEL),
    bar([-0.1, 0.9, 0], [-0.1, 1.04, 0], 0.018, STEEL),
    bar([-0.1, 1.04, 0], [0, 1.02, 0], 0.016, STEEL),
    box(-0.3, 0.42, -0.2, 0.025, -0.32, 0.32, 0x77736a),
  ];
}

/** A tower with a roof, a ladder on one side and a slide on the other. */
function slide(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const x of [-1.2, -0.2])
    for (const z of [-0.5, 0.5]) out.push(bar([x, -0.2, z], [x, 2.55, z], 0.05, WOOD));
  out.push(box(-1.25, -0.15, 1.3, 1.36, -0.55, 0.55, WOOD_B));
  for (const z of [-0.5, 0.5]) out.push(box(-1.2, -0.2, 1.75, 2.0, z - 0.02, z + 0.02, BLUE));
  for (const s of [-1, 1])
    out.push(
      paint(new THREE.BoxGeometry(1.25, 0.04, 0.78).rotateX(s * 0.72).translate(-0.7, 2.75, s * 0.29), RED),
    );
  for (const z of [-0.3, 0.3]) out.push(bar([-1.75, -0.1, z], [-1.22, 1.6, z], 0.03, WOOD));
  for (let k = 1; k < 6; k++)
    out.push(bar([-1.75 + k * 0.088, k * 0.28, -0.3], [-1.75 + k * 0.088, k * 0.28, 0.3], 0.02, STEEL));
  const a = Math.atan2(1.12, 1.75);
  out.push(paint(new THREE.BoxGeometry(2.08, 0.03, 0.46).rotateZ(-a).translate(0.72, 0.78, 0), STEEL));
  for (const z of [-0.25, 0.25])
    out.push(paint(new THREE.BoxGeometry(2.08, 0.16, 0.03).rotateZ(-a).translate(0.72, 0.85, z), YELLOW));
  return out;
}

function swing(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [bar([0, 2.25, -1.6], [0, 2.25, 1.6], 0.055, WOOD, 8)];
  for (const z of [-1.6, 1.6])
    for (const x of [-0.75, 0.75]) out.push(bar([x, -0.2, z * 1.06], [0, 2.25, z], 0.05, WOOD, 8));
  for (const z of [-0.7, 0.7]) {
    for (const d of [-0.2, 0.2]) out.push(bar([0, 2.22, z + d], [0, 0.5, z + d], 0.012, STEEL, 4));
    out.push(box(-0.1, 0.1, 0.46, 0.5, z - 0.23, z + 0.23, IRON));
  }
  return out;
}

/** Ropes and bars in a half dome. */
function climb(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const at = (i: number, j: number): number[] => {
    const [e, a] = [(j * Math.PI) / 6.6, ((i + (j & 1) / 2) * Math.PI) / 4];
    return [1.5 * Math.cos(e) * Math.cos(a), 1.75 * Math.sin(e), 1.5 * Math.cos(e) * Math.sin(a)];
  };
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 8; i++) {
      const c = j === 2 ? RED : j ? YELLOW : BLUE;
      out.push(bar(at(i, j), at(i, j + 1), 0.028, c, 5));
      out.push(bar(at(i, j), at(j & 1 ? i + 1 : i - 1, j + 1), 0.028, c, 5));
      if (j) out.push(bar(at(i, j), at(i + 1, j), 0.028, c, 5));
    }
  for (let i = 0; i < 8; i++) out.push(bar(at(i, 3), at(i + 1, 3), 0.028, RED, 5));
  return out;
}

function sandpit(): THREE.BufferGeometry[] {
  const out = [box(-1.3, 1.3, -0.1, 0.12, -1.3, 1.3, SAND)];
  for (const s of [-1, 1]) {
    out.push(box(-1.45, 1.45, -0.2, 0.26, s * 1.37 - 0.08, s * 1.37 + 0.08, WOOD));
    out.push(box(s * 1.37 - 0.08, s * 1.37 + 0.08, -0.2, 0.26, -1.3, 1.3, WOOD_B));
  }
  out.push(paint(new THREE.ConeGeometry(0.28, 0.24, 9).translate(0.4, 0.22, -0.35), 0xcdb37e));
  return out;
}

function rocker(): THREE.BufferGeometry[] {
  return [
    bar([0, -0.1, 0], [0, 0.36, 0], 0.075, IRON, 8),
    box(-0.42, 0.42, 0.36, 0.72, -0.05, 0.05, YELLOW),
    box(0.28, 0.5, 0.62, 0.95, -0.06, 0.06, YELLOW),
    box(-0.24, 0.06, 0.72, 0.76, -0.14, 0.14, RED),
    bar([0.24, 0.84, -0.2], [0.24, 0.84, 0.2], 0.018, IRON),
  ];
}

/** Two posts, a small roof and a sheet with a plan nobody can read. */
function board(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const z of [-0.5, 0.5]) out.push(box(-0.05, 0.05, -0.25, 1.95, z - 0.05, z + 0.05, WOOD));
  out.push(box(-0.025, 0.025, 0.9, 1.75, -0.45, 0.45, 0x4a5a48));
  out.push(box(0.025, 0.032, 0.96, 1.69, -0.39, 0.39, 0xd9d6c4));
  out.push(box(0.032, 0.036, 1.12, 1.62, -0.34, 0.08, 0x9db58a));
  out.push(box(0.036, 0.039, 1.28, 1.42, -0.24, -0.02, 0x7fa0b4));
  for (const s of [-1, 1])
    out.push(
      paint(new THREE.BoxGeometry(0.26, 0.035, 1.3).rotateZ(-s * 0.5).translate(s * 0.11, 2.0, 0), WOOD_B),
    );
  return out;
}

/** A metre of deck: seven planks across, a beam and a post on either side. */
function pier(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 7; k++) {
    const x = -0.5 + (k + 0.5) / 7;
    out.push(box(x - 0.066, x + 0.066, -0.05, 0, -0.5, 0.5, k % 3 === 1 ? 0x8d7d68 : GREY_WOOD));
  }
  for (const z of [-0.42, 0.42]) {
    out.push(box(-0.5, 0.5, -0.24, -0.05, z - 0.03, z + 0.03, 0x6f6354));
    out.push(box(-0.05, 0.05, -1.6, -0.05, z - 0.03, z + 0.03, 0x5d5346));
  }
  return out;
}

/** By kind (pack/playthings.py). */
export const PLAY_KINDS = [fountain, slide, swing, climb, sandpit, rocker, board, pier] as const;

export const playShape = (kind: number): THREE.BufferGeometry => clean(PLAY_KINDS[kind]!());
