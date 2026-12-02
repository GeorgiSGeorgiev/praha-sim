// Agents on screen: one instanced box mesh for every vehicle and person near the camera, and one
// point-sprite cloud for the far ones. Each instance carries a dither range (blend.ts), so models and
// sprites cross-fade with the same id, and spawns, despawns and the draw-distance edge dissolve
// through the shared screen-door noise (render/fade.ts) instead of popping.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { FLAG_UNDERGROUND } from '../../sim/protocol';
import { kindLook, KIND_LOOK } from '../../sim/kinds';
import { distancePresence, modelShare } from './blend';
import type { SimClient } from './sim-client';

const RANGE_DECL = /* glsl */ `
varying vec2 vRange;
bool rangeDiscard() {
  if (vRange.x <= 0.0 && vRange.y >= 0.999) return false;
  float n = ${FADE_NOISE_GLSL};
  return n < vRange.x || n >= vRange.y;
}
`;

export interface AgentLayerOptions {
  /** Agents dissolve out towards this camera distance (m). */
  draw: number;
  /** Models nearer than this, sprites beyond (m). */
  modelDist: number;
}

export class AgentLayer {
  readonly mesh: THREE.InstancedMesh;
  readonly points: THREE.Points;
  private readonly range: THREE.InstancedBufferAttribute;
  private readonly pPos: THREE.BufferAttribute;
  private readonly pCol: THREE.BufferAttribute;
  private readonly pRange: THREE.BufferAttribute;
  private readonly pSize: THREE.BufferAttribute;
  private readonly pAttrs: THREE.BufferAttribute[];
  private readonly uScale = { value: 1 };
  private readonly colors: Float32Array;
  /** Agents drawn this frame (models + sprites), for stats. */
  drawn = 0;
  xray = false;

  constructor(
    capacity: number,
    private readonly opts: AgentLayerOptions,
  ) {
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.range = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    this.range.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRange', this.range);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aRange;\nvarying vec2 vRange;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRange = aRange;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${RANGE_DECL}`)
        .replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\nif (rangeDiscard()) discard;',
        );
    };
    mat.customProgramCacheKey = () => 'agent-model';
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.name = 'agents';

    const pg = new THREE.BufferGeometry();
    this.pPos = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.pCol = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.pRange = new THREE.BufferAttribute(new Float32Array(capacity * 2), 2).setUsage(
      THREE.DynamicDrawUsage,
    );
    this.pSize = new THREE.BufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    pg.setAttribute('position', this.pPos);
    pg.setAttribute('color', this.pCol);
    pg.setAttribute('aRange', this.pRange);
    pg.setAttribute('aSize', this.pSize);
    this.pAttrs = [this.pPos, this.pCol, this.pRange, this.pSize];
    pg.setDrawRange(0, 0);
    const pm = new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale },
      vertexShader: /* glsl */ `
        uniform float uScale;
        attribute vec3 color;
        attribute vec2 aRange;
        attribute float aSize;
        varying vec3 vColor;
        varying vec2 vRange;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(aSize * uScale / -mv.z, 1.5);
          vColor = color;
          vRange = aRange;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        ${RANGE_DECL}
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          if (dot(c, c) > 0.25 || rangeDiscard()) discard;
          gl_FragColor = vec4(vColor, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(pg, pm);
    this.points.frustumCulled = false;
    this.points.name = 'agent-sprites';

    // linear colours per kind (instance colours are linear)
    this.colors = new Float32Array(256 * 3);
    const c = new THREE.Color();
    for (const [k, l] of Object.entries(KIND_LOOK)) {
      c.setHex(l.color);
      this.colors.set([c.r, c.g, c.b], Number(k) * 3);
    }
  }

  /** Fill the instances from the client's interpolated slots (allocation-free). */
  update(sim: SimClient, camera: THREE.PerspectiveCamera, viewportHeight: number): void {
    this.uScale.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const col = this.mesh.instanceColor!.array as Float32Array;
    const rng = this.range.array as Float32Array;
    const pp = this.pPos.array as Float32Array;
    const pc = this.pCol.array as Float32Array;
    const pr = this.pRange.array as Float32Array;
    const ps = this.pSize.array as Float32Array;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    const { draw, modelDist } = this.opts;
    let nm = 0;
    let np = 0;
    for (let s = 0; s < sim.n; s++) {
      if (!sim.id[s]) continue;
      if (sim.flags[s]! & FLAG_UNDERGROUND && !this.xray) continue;
      const o = s * 4;
      const x = sim.pos[o]!;
      const y = sim.pos[o + 1]!;
      const z = sim.pos[o + 2]!;
      const d = Math.hypot(x - cx, y - cy, z - cz);
      if (d >= draw) continue;
      const f = sim.presence[s]! * distancePresence(d, draw);
      if (f <= 0.001) continue;
      const k = sim.kind[s]!;
      const look = kindLook(k);
      const share = modelShare(d, modelDist);
      const fm = f * share;
      if (fm > 0.001) {
        const h = sim.pos[o + 3]!;
        const ch = Math.cos(h);
        const sh = Math.sin(h);
        const e = nm * 16;
        // columns: heading × length, up × height, side × width, translation
        m[e] = ch * look.length;
        m[e + 1] = 0;
        m[e + 2] = sh * look.length;
        m[e + 3] = 0;
        m[e + 4] = 0;
        m[e + 5] = look.height;
        m[e + 6] = 0;
        m[e + 7] = 0;
        m[e + 8] = -sh * look.width;
        m[e + 9] = 0;
        m[e + 10] = ch * look.width;
        m[e + 11] = 0;
        m[e + 12] = x;
        m[e + 13] = y + look.lift;
        m[e + 14] = z;
        m[e + 15] = 1;
        col[nm * 3] = this.colors[k * 3]!;
        col[nm * 3 + 1] = this.colors[k * 3 + 1]!;
        col[nm * 3 + 2] = this.colors[k * 3 + 2]!;
        rng[nm * 2] = 0;
        rng[nm * 2 + 1] = fm >= 0.999 ? 1 : fm;
        nm++;
      }
      if (f - fm > 0.001) {
        pp[np * 3] = x;
        pp[np * 3 + 1] = y + look.lift + look.height * 0.6;
        pp[np * 3 + 2] = z;
        pc[np * 3] = this.colors[k * 3]!;
        pc[np * 3 + 1] = this.colors[k * 3 + 1]!;
        pc[np * 3 + 2] = this.colors[k * 3 + 2]!;
        pr[np * 2] = fm;
        pr[np * 2 + 1] = f >= 0.999 ? 1 : f;
        ps[np] = look.sprite;
        np++;
      }
    }
    this.mesh.count = nm;
    this.mesh.visible = nm > 0;
    if (nm) {
      this.mesh.instanceMatrix.addUpdateRange(0, nm * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.addUpdateRange(0, nm * 3);
      this.mesh.instanceColor!.needsUpdate = true;
      this.range.addUpdateRange(0, nm * 2);
      this.range.needsUpdate = true;
    }
    this.points.geometry.setDrawRange(0, np);
    this.points.visible = np > 0;
    if (np) {
      for (let i = 0; i < this.pAttrs.length; i++) {
        const a = this.pAttrs[i]!;
        a.addUpdateRange(0, np * a.itemSize);
        a.needsUpdate = true;
      }
    }
    this.drawn = nm + np;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
