// The small things of parks, woods and shores near the camera (sow.ts: where; shapes.ts: what): squares are sown a few
// at a time as the camera comes near, and one instanced draw per kind shows them. They grow out of the ground with
// nearness, so nothing pops in; reeds and undergrowth follow the year.
import * as THREE from 'three';
import { uTreeEye, uTreeWind } from '../trees/tree-look';
import { uLeafDay } from '../weather-look';
import { natureShapes } from './shapes';
import { REACH_M, ROW, sow, THING, THINGS, type Ground } from './sow';

const SQUARE = 24; // m
const FINE_M = REACH_M[THING.tuft] + SQUARE;
const WIDE_M = REACH_M[THING.sapling] + SQUARE;
const SOWN_AT_ONCE = 3; // squares a frame
const MOVE_M = 5;
const CAPACITY = [2600, 900, 900, 500, 700, 7000, 7000, 1400, 200];

/** Living green in the ground's year: dies back in late autumn, comes in April (day of the year). */
const MATERIAL_VERTEX_DECL = /* glsl */ `
attribute float aPart;
attribute float aReach;
uniform vec3 uTreeEye;
uniform vec2 uTreeWind;
varying float vDead;
varying float vGone;
uniform float uLeafDay;
uniform float uLively;
`;
const MATERIAL_VERTEX = /* glsl */ `
#include <begin_vertex>
{
  vec3 at = instanceMatrix[3].xyz;
  float d = distance(at, uTreeEye);
  float grow = 1.0 - smoothstep(aReach * 0.72, aReach * 0.98, d);
  float seed = fract(sin(dot(at.xz, vec2(12.9898, 78.233))) * 43758.5453);
  float day = uLeafDay + (seed - 0.5) * 24.0;
  float alive = smoothstep(96.0, 128.0, day) * (1.0 - smoothstep(292.0, 325.0, day));
  vDead = aPart > 0.5 && aPart < 1.5 ? 1.0 - alive : 0.0;
  // flowers are there from mid May to July
  vGone = aPart > 1.5 ? 1.0 - smoothstep(130.0, 142.0, day) * (1.0 - smoothstep(196.0, 215.0, day)) : 0.0;
  transformed *= grow * (1.0 - vGone);
  float up = max(transformed.y, 0.0);
  float sway = (aPart > 0.5 ? 1.0 : 0.0) * uTreeWind.x * up * (1.0 + 0.6 * sin(uTreeWind.y * 2.6 + seed * 6.3 + at.x * 0.4));
  transformed.xz += vec2(sway, sway * 0.4);
}
`;

/** 1: butterflies are about (a warm dry day). */
const uLively = { value: 0 };

const BUTTERFLY_VERTEX = /* glsl */ `
#include <begin_vertex>
{
  vec3 at = instanceMatrix[3].xyz;
  float seed = fract(sin(dot(at.xz, vec2(12.9898, 78.233))) * 43758.5453);
  float t = uTreeWind.y * 0.9 + seed * 60.0;
  float grow = (1.0 - smoothstep(aReach * 0.72, aReach * 0.98, distance(at, uTreeEye))) * smoothstep(seed * 0.8, seed * 0.8 + 0.2, uLively);
  float flap = 0.25 + 1.0 * abs(sin(uTreeWind.y * 9.0 + seed * 40.0));
  transformed.y += abs(transformed.z) * flap;
  transformed.z *= cos(flap);
  // its way: loops of a few metres, up and down in small jumps
  float way = t * 0.35;
  vec2 go = vec2(cos(way) + 0.5 * sin(2.3 * way), sin(way * 1.3) + 0.4 * cos(1.7 * way));
  float h = way * 1.1 + seed * 6.0;
  transformed.xz = mat2(cos(h), sin(h), -sin(h), cos(h)) * transformed.xz;
  transformed *= grow;
  transformed += vec3(go.x * 2.2, 0.5 + 0.35 * sin(t * 1.7) + 0.12 * sin(t * 6.1), go.y * 2.2);
  vDead = 0.0;
  vGone = seed;
}
`;

function material(kind: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: kind === THING.stone ? THREE.FrontSide : THREE.DoubleSide,
  });
  const flies = kind === THING.butterfly;
  const falls = kind === THING.under || kind === THING.sapling || kind === THING.lily;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTreeEye = uTreeEye;
    s.uniforms.uTreeWind = uTreeWind;
    s.uniforms.uLeafDay = uLeafDay;
    s.uniforms.uLively = uLively;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${MATERIAL_VERTEX_DECL.replace('attribute float aReach;', `const float aReach = ${REACH_M[kind]!.toFixed(1)};`)}`,
      )
      .replace('#include <begin_vertex>', flies ? BUTTERFLY_VERTEX : MATERIAL_VERTEX);
    s.fragmentShader = s.fragmentShader
      // a leaf's back is lit like its face
      .replace(
        '#include <normal_fragment_begin>',
        'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      )
      .replace('#include <common>', '#include <common>\nvarying float vDead;\nvarying float vGone;')
      .replace(
        '#include <color_fragment>',
        // what dies back turns to straw, what sheds its leaves goes leaf by leaf
        `#include <color_fragment>\n${falls ? 'if (vDead > 0.02 && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) < vDead * 0.92) discard;' : ''}
${kind === THING.tuft ? 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.75) * vec3(0.95, 0.86, 0.95);' : ''}
${flies ? 'diffuseColor.rgb *= vGone < 0.45 ? vec3(0.95, 0.95, 0.9) : vGone < 0.7 ? vec3(0.95, 0.85, 0.2) : vGone < 0.88 ? vec3(0.85, 0.32, 0.08) : vec3(0.25, 0.45, 0.95);' : ''}
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.28, 0.15) * (0.5 + 2.2 * diffuseColor.g), vDead);`,
      );
  };
  m.customProgramCacheKey = () => `praha-nature-v4-${kind}`;
  return m;
}

interface Square {
  x: number;
  z: number;
  fine: boolean;
  rows: Float32Array | null;
  /** The ground it was sown on: sown anew when finer ground comes. */
  lod: number;
}

/** What the layer needs of the tiles. */
export interface NatureTiles extends Ground {
  /** LOD of the tile at a point, -1: none. */
  lodAt(x: number, z: number): number;
  shoreRows(): Iterable<Float32Array>;
  /** Length of all of them together. */
  shoreLength(): number;
}

/** Metres from a point to the square with this corner. */
function away(sx: number, sz: number, x: number, z: number): number {
  return Math.hypot(Math.max(sx - x, 0, x - sx - SQUARE), Math.max(sz - z, 0, z - sz - SQUARE));
}

export class NatureLayer {
  readonly root = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  private readonly squares = new Map<number, Square>();
  /** The highest thing of each kind: from above its reach the kind is not drawn at all. */
  private readonly top = CAPACITY.map(() => 0);
  private readonly at = new THREE.Vector2(1e9, 1e9);
  private dirty = true;
  private shoreCount = -1;
  private readonly m = new THREE.Matrix4();

  constructor(
    scene: THREE.Scene,
    private readonly tiles: NatureTiles,
    private share = 1,
  ) {
    this.root.name = 'nature';
    this.meshes = natureShapes().map((g, k) => {
      const mesh = new THREE.InstancedMesh(g, material(k), CAPACITY[k]!);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.name = `nature ${k}`;
      this.root.add(mesh);
      return mesh;
    });
    scene.add(this.root);
  }

  /** Part of the undergrowth and tufts that is drawn (by the graphics tier). */
  setShare(v: number): void {
    if (v !== this.share) this.dirty = true;
    this.share = v;
  }

  update(camera: THREE.Camera, sky: { temp: number; rain: number; day: number; wind: number }): void {
    const day = uLeafDay.value;
    const warm = Math.min(1, Math.max(0, (sky.temp - 14) / 5));
    const out = day > 100 && day < 285 && sky.rain < 0.05 && sky.wind < 7 && sky.day > 0.1 && sky.day < 0.92;
    uLively.value += ((out ? warm : 0) - uLively.value) * 0.02;
    const { x, y, z } = camera.position;
    const over = y - this.tiles.heightAt(x, z);
    const show = Number.isFinite(over) && over < REACH_M[THING.reed];
    this.root.visible = show;
    if (!show) return;
    const moved = Math.hypot(this.at.x - x, this.at.y - z) > MOVE_M;
    if (moved) this.at.set(x, z);
    let left = SOWN_AT_ONCE;
    const ci = Math.floor(x / SQUARE);
    const cj = Math.floor(z / SQUARE);
    for (let layer = 0; layer < 2; layer++) {
      const fine = layer === 0;
      const far = fine ? FINE_M : WIDE_M;
      if (over > far) continue;
      const r = Math.ceil(far / SQUARE);
      // from the camera outwards
      for (let q = 0; q <= r && left > 0; q++)
        for (let j = -q; j <= q && left > 0; j++)
          for (let i = -q; i <= q && left > 0; i += Math.abs(j) === q ? 1 : 2 * q || 1) {
            const sx = (ci + i) * SQUARE;
            const sz = (cj + j) * SQUARE;
            if (away(sx, sz, x, z) > far + 3 * SQUARE) continue; // (`fill` would drop it again)
            const key = ((ci + i + 32768) * 65536 + cj + j + 32768) * 2 + layer;
            const lod = this.tiles.lodAt(sx + SQUARE / 2, sz + SQUARE / 2);
            const s = this.squares.get(key);
            if (lod < 0 || s?.lod === lod) continue;
            this.squares.set(key, { x: sx, z: sz, fine, lod, rows: sow(this.tiles, sx, sz, SQUARE, fine) });
            this.dirty = true;
            left--;
          }
    }
    const shore = this.tiles.shoreLength();
    if (shore !== this.shoreCount) this.dirty = true;
    this.shoreCount = shore;
    if (moved || this.dirty) this.fill(x, z);
    for (let k = 0; k < this.meshes.length; k++) {
      const mesh = this.meshes[k]!;
      mesh.visible = mesh.count > 0 && y - this.top[k]! < REACH_M[k]!;
    }
  }

  private fill(x: number, z: number): void {
    this.dirty = false;
    for (const mesh of this.meshes) mesh.count = 0;
    this.top.fill(-1e9);
    for (const [key, s] of this.squares) {
      const far = s.fine ? FINE_M : WIDE_M;
      const d = away(s.x, s.z, x, z);
      if (d > far + 3 * SQUARE) this.squares.delete(key);
      else if (s.rows && d < far) this.put(s.rows, x, z, true);
    }
    for (const rows of this.tiles.shoreRows()) this.put(rows, x, z, false);
    for (const mesh of this.meshes) {
      if (!mesh.count) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private put(rows: Float32Array, x: number, z: number, thin: boolean): void {
    for (let i = 0; i < rows.length; i += ROW) {
      const kind = rows[i + 5]!;
      const reach = REACH_M[kind]! + MOVE_M;
      const dx = rows[i]! - x;
      const dz = rows[i + 2]! - z;
      if (dx * dx + dz * dz > reach * reach) continue;
      if (thin && this.share < 1 && ((i / ROW) * 0.618034) % 1 > this.share) continue;
      const mesh = this.meshes[kind]!;
      if (mesh.count >= CAPACITY[kind]!) continue;
      const s = rows[i + 4]!;
      const wide = kind === THING.tuft ? 0.35 + 0.8 * s : s; // short grass spreads
      const c = Math.cos(rows[i + 3]!) * wide;
      const n = Math.sin(rows[i + 3]!) * wide;
      this.m.set(c, 0, n, rows[i]!, 0, s, 0, rows[i + 1]!, -n, 0, c, rows[i + 2]!, 0, 0, 0, 1);
      if (rows[i + 1]! > this.top[kind]!) this.top[kind] = rows[i + 1]!;
      mesh.setMatrixAt(mesh.count++, this.m);
    }
  }

  stats(): { squares: number; drawn: number[] } {
    return { squares: this.squares.size, drawn: this.meshes.map((m) => m.count) };
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    this.root.removeFromParent();
  }
}
if (THINGS !== CAPACITY.length) throw new Error('nature: a kind without room');
