// What stands at the start and finish of a race (race.ts): a gantry over the track with its name and a race
// clock, timing mats, plain coloured boards along the last metres and feather flags. After what such a finish
// looks like (user 2026-12-22, with a picture); no sponsors or logos.
import * as THREE from 'three';
import { FACE, write } from '../lettering';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, merged, paint } from './works-shapes';
import { FENCE_M } from './crowd-shapes';

const BLUE = 0x1d5fae;
const DARK = 0x17191c;
/** Height of the gantry's beam (m): underside, top. */
const BEAM: readonly [number, number] = [4.3, 5.9];

/** The gantry across z (the race runs along x), its legs at ±half; mats on the ground, flags beside it. */
export function gantryShape(half: number): THREE.BufferGeometry {
  const w = half + 0.75;
  const parts = [
    box(-0.55, 0.55, BEAM[0], BEAM[1], -w - 0.6, w + 0.6, BLUE),
    box(-0.4, 0.4, BEAM[1], BEAM[1] + 0.12, -1.5, 1.5, DARK),
    box(-0.3, 0.3, BEAM[1] + 0.12, BEAM[1] + 0.92, -1.3, 1.3, DARK),
    // timing mats: yellow between black edges
    box(-0.95, -0.35, 0, 0.03, -half, half, DARK),
    box(-0.87, -0.43, 0.01, 0.04, -half, half, 0xe8c51f),
    box(0.35, 0.95, 0, 0.03, -half, half, DARK),
    box(0.43, 0.87, 0.01, 0.04, -half, half, 0xe8c51f),
  ];
  for (const s of [-1, 1]) {
    parts.push(box(-0.62, 0.62, 0, BEAM[0] + 0.1, s > 0 ? w : -w - 0.62, s > 0 ? w + 0.62 : -w, BLUE));
    parts.push(box(-0.75, 0.75, 0, 0.25, s > 0 ? w - 0.05 : -w - 0.75, s > 0 ? w + 0.75 : -w + 0.05, DARK));
    [3, 6.5, 10].forEach((x, k) => {
      for (const d of [-1, 1])
        parts.push(...feather(d * x, s * (half + 2.4), [0xf2c21c, 0xe5352b, 0xf2f2ee][k]!));
    });
  }
  return merged(parts);
}

/** A feather flag 3.6 m high: a pole and a narrow curved cloth. */
function feather(x: number, z: number, color: number): THREE.BufferGeometry[] {
  const s = new THREE.Shape();
  s.moveTo(0, 0.7);
  s.lineTo(0, 3.6);
  s.quadraticCurveTo(0.72, 3.5, 0.72, 2.6);
  s.lineTo(0.6, 0.9);
  s.closePath();
  const cloth = new THREE.ShapeGeometry(s, 5);
  cloth.translate(x, 0, z + 0.01);
  // the same seen from behind
  const back = cloth.clone();
  const ix = back.getIndex()!;
  for (let k = 0; k < ix.count; k += 3) {
    const a = ix.getX(k);
    ix.setX(k, ix.getX(k + 1));
    ix.setX(k + 1, a);
  }
  const nz = back.getAttribute('normal');
  for (let k = 0; k < nz.count; k++) nz.setZ(k, -1);
  return [
    paint(cloth, color),
    paint(back, color),
    box(x - 0.03, x + 0.01, 0, 3.62, z - 0.02, z + 0.02, 0xc8ccd0),
    box(x - 0.25, x + 0.25, 0, 0.06, z - 0.25, z + 0.25, DARK),
  ];
}

/** A board fence along x: a plain panel in the instance's colour (white here), a red top edge, two feet. */
export function boardShape(): THREE.BufferGeometry {
  const h = FENCE_M / 2 - 0.02;
  return merged([
    box(-h, h, 0.08, 0.98, -0.03, 0.03, 0xffffff),
    box(-h, h, 0.98, 1.08, -0.045, 0.045, 0xffffff),
    box(-h + 0.2, -h + 0.28, 0, 0.08, -0.28, 0.28, 0xffffff),
    box(h - 0.28, h - 0.2, 0, 0.08, -0.28, 0.28, 0xffffff),
  ]);
}

/** Boards: the instance's colour below, a red edge on top. */
export function boardMaterial(): THREE.Material {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vBoardY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoardY = transformed.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBoardY;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nif (vBoardY > 0.975) diffuseColor.rgb = vec3(0.55, 0.02, 0.02);',
      );
  };
  return mat;
}

/** The rails and posts of a crowd-control fence: what is left of it to see from afar. */
export function railShape(): THREE.BufferGeometry {
  const steel = 0xb4b9bd;
  const h = FENCE_M / 2 - 0.03;
  return merged([
    box(-h, h, 1.04, 1.08, -0.02, 0.02, steel),
    box(-h, h, 0.2, 0.24, -0.02, 0.02, steel),
    box(-h, -h + 0.04, 0.1, 1.08, -0.02, 0.02, steel),
    box(h - 0.04, h, 0.1, 1.08, -0.02, 0.02, steel),
  ]);
}

/** Its feet and bars (drawn near the camera only). */
export function barShape(): THREE.BufferGeometry {
  const steel = 0xb4b9bd;
  const h = FENCE_M / 2 - 0.03;
  const parts = [
    box(-h + 0.2, -h + 0.26, 0, 0.12, -0.3, 0.3, steel),
    box(h - 0.26, h - 0.2, 0, 0.12, -0.3, 0.3, steel),
  ];
  for (let k = 1; k < 10; k++) {
    const x = -h + (2 * h * k) / 10;
    parts.push(box(x - 0.012, x + 0.012, 0.22, 1.06, -0.01, 0.01, steel));
  }
  return merged(parts);
}

/** The gantry with its name and clock on both faces. */
export class Gantry {
  readonly mesh: THREE.Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly tex: THREE.CanvasTexture;
  private readonly face: THREE.Material;
  private shown = '';

  constructor(half: number, text: string, mat: THREE.Material) {
    this.mesh = new THREE.Mesh(gantryShape(half), mat);
    this.mesh.name = 'fx-race-gantry';
    this.canvas.width = 512;
    this.canvas.height = 256;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#1d5fae';
    g.fillRect(0, 0, 512, 128);
    write(g, 'race gantry', text, {
      x: 256,
      y: 64,
      w: 512,
      h: 128,
      weight: '700',
      max: 104,
      colour: '#ffffff',
    });
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.face = new THREE.MeshLambertMaterial({ map: this.tex, emissive: 0xffffff, emissiveMap: this.tex });
    (this.face as THREE.MeshLambertMaterial).emissiveIntensity = 0.35;
    const w = Math.min(2 * half, 5.6);
    const parts: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      parts.push(plane(w, w / 4, s * 0.57, (BEAM[0] + BEAM[1]) / 2, s, 0.5, 1));
      parts.push(plane(2.4, 0.6, s * 0.32, BEAM[1] + 0.52, s, 0, 0.5));
    }
    const faces = new THREE.Mesh(mergeGeometries(parts), this.face);
    for (const g of parts) g.dispose();
    faces.name = 'fx-race-faces';
    this.mesh.add(faces);
    this.clock(0);
  }

  /** The race clock shows `s` seconds. */
  clock(s: number): void {
    const p = (v: number): string => String(Math.floor(v)).padStart(2, '0');
    const t = `${Math.floor(s / 3600)}:${p((s / 60) % 60)}:${p(s % 60)}`;
    if (t === this.shown) return;
    this.shown = t;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#0b0c0e';
    g.fillRect(0, 128, 512, 128);
    write(g, 'race clock', t, { x: 256, y: 192, w: 512, h: 128, face: FACE.mono, weight: '700', max: 104, colour: '#ffc21a' }); // prettier-ignore
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    for (const c of this.mesh.children) (c as THREE.Mesh).geometry.dispose();
    this.tex.dispose();
    this.face.dispose();
  }
}

/** A plane across the race at x, facing s (±1 along x), with the rows v0–v1 of the texture. */
function plane(
  w: number,
  h: number,
  x: number,
  y: number,
  s: number,
  v0: number,
  v1: number,
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  for (let k = 0; k < uv.count; k++) uv.setY(k, v0 + (v1 - v0) * uv.getY(k));
  g.rotateY((s * Math.PI) / 2);
  g.translate(x, y, 0);
  return g;
}
