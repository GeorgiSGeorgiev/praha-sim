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

/** Concatenate parts, each painted with one vertex colour; vertices a part shares stay shared. */
export function mergeParts(parts: Part[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  for (const [g, rgb] of parts) {
    const base = pos.length / 3;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(...rgb);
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

/** A crown of 80 faces pushed out into lobes, with normals that shade it as one soft body. */
function crown(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const d = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const lobes = Math.sin(d.x * 4.1 + 0.6) * Math.sin(d.y * 3.7 + 1.9) * Math.sin(d.z * 4.4 + 2.7);
    const r = 1 + 0.2 * lobes;
    p.setXYZ(i, d.x * 0.37 * r, 0.63 + d.y * 0.36 * r, d.z * 0.37 * r);
    n.setXYZ(i, d.x, d.y, d.z);
  }
  g.deleteAttribute('uv');
  return mergeVertices(g); // 42 vertices instead of 240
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

let near: THREE.BufferGeometry | null = null;
/** Indices of the trunk and the crown; limbs and twigs follow them. */
let leafy = 0;
let bare = false;

/** Limbs and twigs are drawn in winter only: the rest of the year half of the model is left out. */
export function setBareTrees(b: boolean): void {
  bare = b;
  near?.setDrawRange(0, bare ? Infinity : leafy);
}

/** Unit-height tree near the camera (90 triangles, 195 in winter). */
export function treeGeometry(): THREE.BufferGeometry {
  if (near) return near;
  const trunk = new THREE.CylinderGeometry(0.022, 0.034, 0.42, 5, 1, true).translate(0, 0.21, 0);
  const top = crown();
  leafy = trunk.index!.count + top.index!.count;
  near = mergeParts([[trunk, TRUNK], [top, CROWN], ...branches()]);
  setBareTrees(bare);
  return near;
}
