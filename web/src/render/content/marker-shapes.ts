// Marker shapes. `pin` (curiosities): a slim pole with an octahedron head. `panel` (street art): a
// small board on two legs showing abstract colour blocks seeded per piece, a stylised placeholder
// that never reproduces the artwork (ARCHITECTURE §7.18); the board turns to face the camera.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type MarkerShape = 'pin' | 'panel';

export interface ShapeSpec {
  geometry(): THREE.BufferGeometry;
  /** Centre of the pickable head above the base (m, before distance scaling) and its radius. */
  headY: number;
  headR: number;
  /** Turn each instance to face the camera (around the vertical axis). */
  faceCamera: boolean;
  /** Fragment code run after the instance colour is applied (may use vUv, vSeed). */
  pattern: string;
}

const POLE_H = 4;
const HEAD_R = 1.1;
const PANEL_W = 4;
const PANEL_H = 2.8;
const PANEL_Y = 2.5; // bottom edge of the board (user 2026-12-02: smaller, less distracting)

function pin(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.22, 0.22, POLE_H, 6, 1, true).translate(0, POLE_H / 2, 0);
  const head = new THREE.OctahedronGeometry(HEAD_R, 0).translate(0, POLE_H + HEAD_R, 0);
  const parts = [pole.toNonIndexed(), head.index ? head.toNonIndexed() : head.clone()];
  for (const p of parts) p.deleteAttribute('uv');
  const g = mergeGeometries(parts)!;
  pole.dispose();
  head.dispose();
  return g;
}

function panel(): THREE.BufferGeometry {
  // the board (with uvs for the pattern) and two legs (uv −1: plain colour)
  const board = new THREE.PlaneGeometry(PANEL_W, PANEL_H)
    .translate(0, PANEL_Y + PANEL_H / 2, 0)
    .toNonIndexed();
  const legs = [-1, 1].map((s) => {
    const leg = new THREE.BoxGeometry(0.25, PANEL_Y + 0.5, 0.25).translate(
      s * (PANEL_W / 2 - 0.6),
      (PANEL_Y + 0.5) / 2,
      0,
    );
    const g = leg.toNonIndexed();
    leg.dispose();
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, -1, -1);
    return g;
  });
  const g = mergeGeometries([board, ...legs])!;
  board.dispose();
  for (const l of legs) l.dispose();
  return g;
}

// 4 × 3 blocks; each takes one of five shades of the instance colour, from a hash of the piece's
// seed and the block, so every placeholder differs and none shows anything figurative
const PANEL_PATTERN = /* glsl */ `
if (vUv.x >= 0.0) {
  vec2 cell = floor(vUv * vec2(4.0, 3.0));
  float h = fract(sin(dot(cell + floor(vSeed * 1024.0 + 0.5) / 60.0, vec2(12.9898, 78.233))) * 43758.5453);
  float k = floor(h * 5.0);
  vec3 dark = diffuseColor.rgb * 0.35;
  vec3 light = mix(diffuseColor.rgb, vec3(1.0), 0.55);
  diffuseColor.rgb = k < 1.0 ? dark : k < 2.0 ? light : k < 3.0 ? diffuseColor.rgb.gbr : k < 4.0 ? vec3(0.95) : diffuseColor.rgb;
  vec2 f = fract(vUv * vec2(4.0, 3.0));
  if (min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) < 0.04) diffuseColor.rgb = vec3(0.12);
}
`;

export const SHAPES: Record<MarkerShape, ShapeSpec> = {
  pin: { geometry: pin, headY: POLE_H + HEAD_R, headR: HEAD_R, faceCamera: false, pattern: '' },
  panel: {
    geometry: panel,
    headY: PANEL_Y + PANEL_H / 2,
    headR: PANEL_W / 2,
    faceCamera: true,
    pattern: PANEL_PATTERN,
  },
};

/** A stable seed in [0, 1) from a record id (FNV-1a). */
export function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}
