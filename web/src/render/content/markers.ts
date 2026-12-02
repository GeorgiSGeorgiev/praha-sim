// Markers for curated places without a building of their own (found curiosities, street-art
// placeholders, later pools and memorials): one instanced mesh per shape (marker-shapes.ts), one
// draw call each, hidden while empty. Every change of visibility is a dither dissolve with the shared
// fade noise (render/fade.ts), never a pop: a new marker dissolves in over FADE_MS, and markers
// dissolve out between FAR_BAND metres. Markers grow with distance so they stay findable from afar,
// and never cast shadows.
import * as THREE from 'three';
import { FADE_NOISE_GLSL, fadeEase } from '../fade';
import { seedOf, SHAPES, type MarkerShape, type ShapeSpec } from './marker-shapes';

const CAPACITY = 256;
const FADE_MS = 1200;
const FAR_BAND: [number, number] = [1600, 2200];
/** Size grows with distance from NEAR_M on (×1 near, at most ×MAX_SCALE). */
const NEAR_M = 220;
const MAX_SCALE = 2.5;
const UP = new THREE.Vector3(0, 1, 0);

export interface MarkerSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  color: string;
}

export class MarkerLayer {
  readonly mesh: THREE.InstancedMesh;
  private readonly spec: ShapeSpec;
  private readonly fade = new Float32Array(CAPACITY);
  private readonly fadeAttr: THREE.InstancedBufferAttribute;
  private readonly seed = new Float32Array(CAPACITY);
  private readonly seedAttr: THREE.InstancedBufferAttribute;
  private readonly starts = new Float64Array(CAPACITY);
  private readonly pos = new Float32Array(CAPACITY * 3);
  private readonly ids: string[] = [];
  private readonly index = new Map<string, number>();
  private animating = false;
  private readonly m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly c = new THREE.Color();
  private readonly lastCam = new THREE.Vector3(Infinity, 0, 0);

  constructor(readonly shape: MarkerShape = 'pin') {
    this.spec = SHAPES[shape];
    const geom = this.spec.geometry();
    const uv = geom.getAttribute('uv');
    // own uv name: the built-in `uv` attribute is only declared when a material uses textures
    if (uv) geom.setAttribute('aUvMk', uv);
    this.fadeAttr = new THREE.InstancedBufferAttribute(this.fade, 1);
    this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('aFade', this.fadeAttr);
    this.seedAttr = new THREE.InstancedBufferAttribute(this.seed, 1);
    geom.setAttribute('aSeed', this.seedAttr);
    const mat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: 0x222222,
      side: shape === 'panel' ? THREE.DoubleSide : THREE.FrontSide,
    });
    const hasUv = uv ? 1 : 0;
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute float aFade;
attribute float aSeed;
varying float vFade;
varying float vSeed;
varying float vDistMk;
varying vec2 vUv;
${hasUv ? 'attribute vec2 aUvMk;' : ''}`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vFade = aFade;
vSeed = aSeed;
vUv = ${hasUv ? 'aUvMk' : 'vec2(-1.0)'};
vDistMk = distance((instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, cameraPosition);`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vFade;\nvarying float vSeed;\nvarying float vDistMk;\nvarying vec2 vUv;',
        )
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
float mkF = vFade * (1.0 - smoothstep(${FAR_BAND[0].toFixed(1)}, ${FAR_BAND[1].toFixed(1)}, vDistMk));
if (${FADE_NOISE_GLSL} >= mkF) discard;`,
        )
        .replace('#include <color_fragment>', `#include <color_fragment>\n${this.spec.pattern}`);
    };
    mat.customProgramCacheKey = () => `praha-marker-v2-${shape}`;
    this.mesh = new THREE.InstancedMesh(geom, mat, CAPACITY);
    this.mesh.name = `content-markers-${shape}`;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false; // instances span the city; the count stays small
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  get size(): number {
    return this.ids.length;
  }

  has(id: string): boolean {
    return this.index.has(id);
  }

  /** Add a marker; `dissolve` false shows it at once (already found on an earlier visit). */
  add(spec: MarkerSpec, now: number, dissolve: boolean): void {
    if (this.index.has(spec.id) || this.ids.length >= CAPACITY) return;
    const i = this.ids.length;
    this.ids.push(spec.id);
    this.index.set(spec.id, i);
    this.pos[i * 3] = spec.x;
    this.pos[i * 3 + 1] = spec.y;
    this.pos[i * 3 + 2] = spec.z;
    this.mesh.setColorAt(i, this.c.set(spec.color));
    this.seed[i] = seedOf(spec.id);
    this.fade[i] = dissolve ? 0 : 1;
    this.starts[i] = dissolve ? now : -Infinity;
    if (dissolve) this.animating = true;
    this.mesh.count = this.ids.length;
    this.mesh.visible = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
    this.seedAttr.needsUpdate = true;
    this.lastCam.set(Infinity, 0, 0); // place the new instance on the next update
  }

  /** Remove every marker (e.g. after the player resets the collection). */
  clear(): void {
    this.ids.length = 0;
    this.index.clear();
    this.mesh.count = 0;
    this.mesh.visible = false; // no draw call while empty
  }

  /** Per frame: advance dissolves; scale (and turn boards) only when the camera moved. */
  update(now: number, camera: THREE.Camera): void {
    if (this.animating) {
      let still = false;
      for (let i = 0; i < this.ids.length; i++) {
        if (this.fade[i]! >= 1) continue;
        this.fade[i] = fadeEase((now - this.starts[i]!) / FADE_MS);
        if (this.fade[i]! < 1) still = true;
      }
      this.fadeAttr.needsUpdate = true;
      this.animating = still;
    }
    const cam = camera.position;
    if (this.lastCam.distanceToSquared(cam) < 1) return;
    this.lastCam.copy(cam);
    for (let i = 0; i < this.ids.length; i++) {
      this.v.fromArray(this.pos, i * 3);
      const k = Math.min(Math.max(this.v.distanceTo(cam) / NEAR_M, 1), MAX_SCALE);
      this.s.setScalar(k);
      if (this.spec.faceCamera) this.q.setFromAxisAngle(UP, Math.atan2(cam.x - this.v.x, cam.z - this.v.z));
      this.m.compose(this.v, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Nearest marker whose head the ray passes through (visible ones only), or null. */
  pickRay(ray: THREE.Ray): { id: string; distance: number } | null {
    let best: { id: string; distance: number } | null = null;
    for (let i = 0; i < this.ids.length; i++) {
      if (this.fade[i]! < 0.5) continue;
      this.mesh.getMatrixAt(i, this.m);
      const k = this.s.setFromMatrixScale(this.m).x;
      this.v.fromArray(this.pos, i * 3);
      this.v.y += this.spec.headY * k;
      const r = (this.spec.headR + 1) * k;
      if (ray.distanceSqToPoint(this.v) > r * r) continue;
      const d = ray.origin.distanceTo(this.v);
      if (!best || d < best.distance) best = { id: this.ids[i]!, distance: d };
    }
    return best;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
