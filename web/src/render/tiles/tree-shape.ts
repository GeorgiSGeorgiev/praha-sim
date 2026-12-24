// The near tree model: a trunk, a lobed crown with soft shading for the leaf months and for conifers,
// and limbs with twigs for broadleaf trees in winter. One geometry holds all of it; the material
// (tree-look.ts) collapses the parts a tree does not show. Parts are told apart by the vertex colour's
// red and green: trunk and limbs brown, crown green, twigs a marker with green 0.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash as hash01 } from '../fx/crowd-util';

export const TRUNK: [number, number, number] = [0.25, 0.18, 0.12];
export const CROWN: [number, number, number] = [0.2, 0.33, 0.13];
/** Limbs and twigs: drawn on bare broadleaf trees only. */
export const TWIG: [number, number, number] = [0.21, 0.0, 0.16];

type Part = [THREE.BufferGeometry, [number, number, number]];

/** Concatenate parts, each painted with one vertex colour unless it has its own; vertices a part shares stay shared. */
export function mergeParts(parts: Part[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  for (const [g, rgb] of parts) {
    const base = pos.length / 3;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const c = g.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      if (c) col.push(c.getX(i), c.getY(i), c.getZ(i));
      else col.push(...rgb);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) index.push(base + i);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(index);
  return out;
}

const CENTRE = new THREE.Vector3(0, 0.63, 0);

/** Clumps of foliage on a crown, evenly over the ball. */
const CLUMPS = 46;
const clumps: THREE.Vector3[] = [];
for (let i = 0; i < CLUMPS; i++) {
  const y = 1 - (2 * (i + 0.5)) / CLUMPS;
  const a = i * 2.39996 + hash01(i, 3) * 0.7;
  const r = Math.sqrt(1 - y * y);
  clumps.push(
    new THREE.Vector3(Math.cos(a) * r, y + 0.1 * (hash01(i, 5) - 0.5), Math.sin(a) * r).normalize(),
  );
}

/** The point of a crown in direction `d`: how far out (share), how deep in a crevice (0–1), its clump. */
function clumpAt(d: THREE.Vector3): { out: number; open: number; at: THREE.Vector3 } {
  let near = -1;
  let at = clumps[0]!;
  for (const c of clumps) {
    const v = c.dot(d);
    if (v > near) [near, at] = [v, c];
  }
  const q = Math.min(1, Math.acos(Math.min(1, near)) / 0.42);
  return { out: 1 + 0.13 * (0.6 - q * q), open: 1 - q * q, at };
}

/** Widest a little below the middle, as broadleaf crowns are (unit tree). */
function crownPoint(d: THREE.Vector3, r: number, to: THREE.Vector3): THREE.Vector3 {
  const w = 0.37 * r * (1 - 0.16 * d.y);
  return to.set(d.x * w, CENTRE.y + d.y * 0.36 * r, d.z * w);
}

/**
 * A crown of 20 (n + 1)² faces pushed out into clumps; normals between those of the ball and of the clump,
 * so it shades as one soft body with puffs on it. The lobes that make each tree its own are in the shader
 * (tree-look.ts CROWN_GLSL). Red carries how open to the light a point is.
 */
function crown(n: number): THREE.BufferGeometry {
  const g0 = new THREE.IcosahedronGeometry(1, n);
  g0.deleteAttribute('uv');
  g0.deleteAttribute('normal');
  const g = mergeVertices(g0, 1e-3);
  const p = g.getAttribute('position');
  const nrm = new Float32Array(p.count * 3);
  const col = new Float32Array(p.count * 3);
  const d = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const c = clumpAt(d);
    crownPoint(d, c.out, q);
    p.setXYZ(i, q.x, q.y, q.z);
    q.copy(d).sub(c.at).multiplyScalar(1.5).add(d).normalize();
    nrm.set([q.x, q.y, q.z], i * 3);
    col.set([0.74 + 0.32 * c.open, CROWN[1], CROWN[2]], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Sprays of leaves standing off the crown: they give it a leafy outline (one triangle each). */
function sprays(n: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const d = new THREE.Vector3();
  const [at, u, v] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    d.set(Math.cos(a) * r, y, Math.sin(a) * r);
    crownPoint(d, clumpAt(d).out * (0.985 + 0.03 * hash01(i, 21)), at);
    // a leafy tip pointing out and aside, broad at its foot
    u.set(hash01(i, 22) - 0.5, hash01(i, 23) - 0.62, hash01(i, 24) - 0.5).normalize();
    v.copy(d).multiplyScalar(0.75).add(u).normalize();
    u.cross(d).normalize();
    const s = 0.03 + 0.022 * hash01(i, 25);
    for (const [k, m] of [
      [-0.62, -0.35],
      [0.62, -0.35],
      [0, 1],
    ] as const)
      // prettier-ignore
      pos.push(at.x + (u.x * k + v.x * m) * s, at.y + (u.y * k + v.y * m) * s, at.z + (u.z * k + v.z * m) * s);
    const l = 0.84 + 0.36 * hash01(i, 26);
    for (let k = 0; k < 3; k++) {
      nrm.push(d.x, d.y, d.z);
      col.push(l, CROWN[1], CROWN[2]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** An open three-sided cone from `a` to `b` (6 triangles). */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r1, r0, dir.length(), 3, 1, true);
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()),
  );
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

const LIMBS = 7;
const TWIGS = 9; // per limb

function branches(): Part[] {
  const out: Part[] = [];
  const twigs: number[] = [];
  const norms: number[] = [];
  const side = new THREE.Vector3();
  for (let i = 0; i < LIMBS; i++) {
    const a = (i / LIMBS) * Math.PI * 2 * 2.6;
    const from = new THREE.Vector3(0, 0.3 + (0.22 * i) / LIMBS, 0);
    const lean = i === LIMBS - 1 ? 0.05 : 0.25 + 0.08 * hash01(i, 1);
    const to = new THREE.Vector3(Math.cos(a) * lean, 0.62 + 0.28 * (i / LIMBS), Math.sin(a) * lean);
    out.push([limb(from, to, 0.024, 0.008), TWIG]);
    for (let k = 0; k < TWIGS; k++) {
      const t = 0.35 + (0.65 * k) / (TWIGS - 1);
      const s = from.clone().lerp(to, t);
      const b = a + (hash01(i, k + 10) - 0.5) * 3.4;
      const len = 0.13 + 0.09 * hash01(i, k + 30);
      const e = new THREE.Vector3(Math.cos(b) * 0.75, 0.35 + 0.9 * hash01(i, k + 50), Math.sin(b) * 0.75);
      e.normalize().multiplyScalar(len).add(s);
      // keep the twig ends inside the crown the tree has in summer
      const o = e.clone().sub(CENTRE);
      if (o.length() > 0.36) e.copy(CENTRE).add(o.setLength(0.36));
      side.set(-Math.sin(b), 0, Math.cos(b)).multiplyScalar(0.0065);
      for (const v of [s.clone().sub(side), s.clone().add(side), e]) {
        twigs.push(v.x, v.y, v.z);
        norms.push(Math.cos(b) * 0.7, 0.7, Math.sin(b) * 0.7);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(twigs, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  out.push([g, TWIG]);
  return out;
}

/** A model and how many of its indices are trunk and crown; limbs and twigs follow them. */
interface Model {
  g: THREE.BufferGeometry;
  leafy: number;
}
const models: { near?: Model; fine?: Model } = {};
let bare = false;

/** Limbs and twigs are drawn in winter only: the rest of the year that part of the model is left out. */
export function setBareTrees(b: boolean): void {
  bare = b;
  for (const m of Object.values(models)) m.g.setDrawRange(0, bare ? Infinity : m.leafy);
}

function model(sides: number, parts: Part[]): Model {
  const trunk = new THREE.CylinderGeometry(0.02, 0.034, 0.44, sides, 1, true).translate(0, 0.22, 0);
  const all: Part[] = [[trunk, TRUNK], ...parts];
  const leafy = all.reduce((n, [g]) => n + (g.index?.count ?? g.getAttribute('position').count), 0);
  return { g: mergeParts([...all, ...branches()]), leafy };
}

/** Unit-height tree near the camera (190 triangles, 295 in winter). */
export function treeGeometry(): THREE.BufferGeometry {
  if (!models.near) {
    models.near = model(5, [[crown(2), CROWN]]);
    setBareTrees(bare);
  }
  return models.near.g;
}

/** The tree right before the camera (user 2026-12-24: more detail): about 1,300 triangles. */
export function fineTreeGeometry(): THREE.BufferGeometry {
  if (!models.fine) {
    models.fine = model(8, [[crown(5), CROWN], [sprays(560), CROWN]]); // prettier-ignore
    setBareTrees(bare);
  }
  return models.fine.g;
}
