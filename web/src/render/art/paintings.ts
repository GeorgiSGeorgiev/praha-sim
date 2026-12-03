// Paintings hung on walls with the editor (edits/decor.ts): one instanced quad each, picture from the
// generated library (painting-gen.ts), its outline (rectangle, oval, arch, round, octagon) and frame
// drawn in the shader. They dissolve out with distance (dithered), so they never pop.
import * as THREE from 'three';
import type { Painting } from '../../edits/decor';
import type { EditStore } from '../../edits/store';
import { ATLAS, paintLibrary } from './painting-gen';

const OFF_WALL_M = 0.07;
const FADE_FROM_M = 320;
const FADE_TO_M = 480;

const FRAG_ART = /* glsl */ `
{
  vec2 p = vLoc * 2.0 - 1.0;
  float A = max(vArt.w, 0.05);
  vec2 q = vec2(p.x * A, p.y); // half-height units: the shape is round in metres
  float s = vArt.y;
  float d;
  if (s < 0.5) d = max(abs(q.x) - A, abs(q.y) - 1.0);
  else if (s < 1.5) d = length(p) - 1.0;
  else if (s < 2.5) {
    float r = min(A, 1.0);
    float cy = 1.0 - r;
    d = q.y > cy ? length(vec2(q.x / A * r, q.y - cy)) - r : max(abs(q.x) - A, abs(q.y) - 1.0);
  } else if (s < 3.5) d = length(q) - min(A, 1.0);
  else d = max(max(abs(q.x) - A, abs(q.y) - 1.0), (abs(q.x) + abs(q.y)) - (A + 1.0) * 0.72);
  if (d > 0.0) discard;
  float fade = smoothstep(${FADE_FROM_M.toFixed(1)}, ${FADE_TO_M.toFixed(1)}, length(vViewPosition));
  if (fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00583)) * 52.9829) < fade) discard;
  float fw = vArt.z > 0.5 ? 0.09 : 0.0;
  if (d > -fw) {
    vec3 fc = vArt.z < 1.5 ? vec3(0.42, 0.3, 0.08) : vArt.z < 2.5 ? vec3(0.09, 0.045, 0.02) : vec3(0.36, 0.34, 0.31);
    float t = (d + fw) / fw; // 0 inner edge, 1 outer edge: a bevel
    diffuseColor.rgb = fc * (0.75 + 0.6 * (1.0 - abs(t * 2.0 - 1.0)));
  } else {
    vec2 img = A > 1.0 ? 0.5 + 0.5 * vec2(p.x, p.y / A) : 0.5 + 0.5 * vec2(p.x * A, p.y);
    img = clamp(img, 0.01, 0.99);
    float i = vArt.x;
    float col = mod(i, ${ATLAS.toFixed(1)});
    float row = floor(i / ${ATLAS.toFixed(1)});
    vec2 uv = vec2((col + img.x) / ${ATLAS.toFixed(1)}, (${(ATLAS - 1).toFixed(1)} - row + img.y) / ${ATLAS.toFixed(1)});
    diffuseColor.rgb = texture2D(map, uv).rgb;
  }
}
`;

export class PaintingLayer {
  readonly mesh: THREE.InstancedMesh;
  /** The generated library (thumbnails for the editor). */
  readonly canvas: HTMLCanvasElement;
  private art: THREE.InstancedBufferAttribute;
  private cap: number;

  constructor(cap = 64) {
    this.cap = cap;
    this.canvas = document.createElement('canvas');
    paintLibrary(this.canvas);
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = 4;
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec4 aArt;\nvarying vec4 vArt;\nvarying vec2 vLoc;',
        )
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvArt = aArt;\nvLoc = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vArt;\nvarying vec2 vLoc;')
        .replace('#include <map_fragment>', FRAG_ART);
    };
    mat.customProgramCacheKey = () => 'painting';
    const geo = new THREE.PlaneGeometry(1, 1);
    this.art = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    geo.setAttribute('aArt', this.art);
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'paintings';
  }

  /** Show these paintings (replaces the current ones). */
  set(list: readonly Painting[]): void {
    if (list.length > this.cap) {
      this.cap = Math.max(list.length, this.cap * 2);
      const m = new THREE.InstancedMesh(this.mesh.geometry, this.mesh.material, this.cap);
      // grow in place: copy the new buffers into the existing mesh object
      this.mesh.instanceMatrix = m.instanceMatrix;
      const a = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4);
      this.mesh.geometry.setAttribute('aArt', a);
      this.art = a;
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    list.forEach((p, i) => {
      const nx = Math.cos(p.a);
      const nz = Math.sin(p.a);
      // the plane faces +z; turn it to face (nx, nz)
      q.setFromAxisAngle(up, Math.atan2(nx, nz));
      pos.set(p.x + nx * OFF_WALL_M, p.y, p.z + nz * OFF_WALL_M);
      scale.set(p.w, p.h, 1);
      m.compose(pos, q, scale);
      this.mesh.setMatrixAt(i, m);
      this.art.setXYZW(i, p.img, p.shape, p.fr, p.w / p.h);
    });
    this.mesh.count = list.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.art.needsUpdate = true;
  }

  /** Data URL of picture i (editor thumbnails). */
  thumb(i: number, px = 48): string {
    const c = document.createElement('canvas');
    c.width = c.height = px;
    const s = this.canvas.width / ATLAS;
    c.getContext('2d')!.drawImage(
      this.canvas,
      (i % ATLAS) * s,
      Math.floor(i / ATLAS) * s,
      s,
      s,
      0,
      0,
      px,
      px,
    );
    return c.toDataURL();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    const mat = this.mesh.material as THREE.MeshLambertMaterial;
    mat.map?.dispose();
    mat.dispose();
  }
}

/** The paintings of the edits (published, or the editor's draft), kept in step with them. */
export function attachPaintings(scene: THREE.Scene, edits: Promise<EditStore>): PaintingLayer {
  const layer = new PaintingLayer();
  scene.add(layer.mesh);
  void edits.then((s) => {
    layer.set(s.edits.art);
    s.onChange((e) => layer.set(e.art));
  });
  return layer;
}
