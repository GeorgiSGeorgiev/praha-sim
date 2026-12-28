// People too far away for a model: one point each, in the outline of a figure as it is seen from the camera's height, in
// the light of the hour like everything else. (They were plain discs in their full colour, day and night: at night they
// shone; user 2026-12-28.)
import * as THREE from 'three';
import { shared } from '../materials';
import { MOVES_GLSL } from '../moves';
import { RANGE_DECL } from './batch';

/** A figure: its height and depth, half as wide as this (m). */
export const HIGH = 1.72;
const DEEP = 0.34;
const HALF_WIDE = 0.24;
/** The square a point is drawn in (m), and at least so many pixels. */
const BOX_M = 1.8;
const LEAST_PX = 3;
/** How much of the sun's light the side one sees takes, on the mean of all sides (as on the models). */
const SUN_SHARE = 0.36;
/** What the lamps of the street give at night (batch.ts has the same for the models). */
export const LAMP_GLOW = 'vec3(1.0, 0.7, 0.4) * 0.3';

export class FarPeople {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at: THREE.BufferAttribute;
  private readonly coat: THREE.BufferAttribute;
  private readonly legs: THREE.BufferAttribute;
  private readonly range: THREE.BufferAttribute;
  private readonly all: THREE.BufferAttribute[];
  n = 0;

  constructor(readonly capacity: number) {
    const g = new THREE.BufferGeometry();
    const add = (name: string, size: number): THREE.BufferAttribute => {
      const a = new THREE.BufferAttribute(new Float32Array(capacity * size), size);
      g.setAttribute(name, a.setUsage(THREE.DynamicDrawUsage));
      return a;
    };
    this.at = add('position', 3);
    this.coat = add('color', 3);
    this.legs = add('aLegs', 3);
    this.range = add('aRange', 2);
    this.all = [this.at, this.coat, this.legs, this.range];
    g.setDrawRange(0, 0);
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]);
    uniforms.uScale = { value: 1 };
    uniforms.uNight = shared.uNight;
    const mat = new THREE.ShaderMaterial({
      uniforms,
      lights: true,
      fog: true,
      vertexShader: /* glsl */ `
        #include <common>
        #include <lights_pars_begin>
        #include <fog_pars_vertex>
        uniform float uScale;
        uniform float uNight;
        attribute vec3 color;
        attribute vec3 aLegs;
        attribute vec2 aRange;
        varying vec3 vCoat;
        varying vec3 vLegs;
        varying vec3 vLight;
        varying vec2 vRange;
        varying vec4 vSize; // the square (m), a pixel (m), upright and flat share of the look
        void main() {
          vec4 mvPosition = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float px = max(${BOX_M.toFixed(2)} * uScale / -mvPosition.z, ${LEAST_PX.toFixed(1)});
          gl_PointSize = px;
          float m = -mvPosition.z / uScale;
          float flat_ = clamp(normalize(cameraPosition - position).y, 0.0, 1.0);
          vSize = vec4(px * m, m, sqrt(1.0 - flat_ * flat_), flat_);
          vec3 light = ambientLightColor;
          #if NUM_HEMI_LIGHTS > 0
            for (int i = 0; i < NUM_HEMI_LIGHTS; i++)
              light += mix(hemisphereLights[i].groundColor, hemisphereLights[i].skyColor, 0.5 + 0.5 * flat_);
          #endif
          #if NUM_DIR_LIGHTS > 0
            for (int i = 0; i < NUM_DIR_LIGHTS; i++) light += directionalLights[i].color * ${SUN_SHARE.toFixed(2)};
          #endif
          vLight = light * RECIPROCAL_PI + uNight * ${LAMP_GLOW};
          vCoat = color;
          vLegs = aLegs;
          vRange = aRange;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        varying vec3 vCoat;
        varying vec3 vLegs;
        varying vec3 vLight;
        varying vec4 vSize;
        ${RANGE_DECL}
        void main() {
          vec2 q = (gl_PointCoord - 0.5) * vSize.x;
          float half_ = max(0.5 * (${HIGH.toFixed(2)} * vSize.z + ${DEEP.toFixed(2)} * vSize.w), 0.75 * vSize.y);
          float wide = max(${HALF_WIDE.toFixed(2)}, 0.75 * vSize.y);
          // an outline round at both ends
          float r = min(wide, half_);
          vec2 e = vec2(q.x * r / wide, max(abs(q.y) - half_ + r, 0.0));
          if (dot(e, e) > r * r || rangeDiscard()) discard;
          // (every border as wide as a pixel: nothing sparkles while one walks)
          float b = 0.5 * vSize.y + 0.02;
          float head = smoothstep(0.13 + b, 0.13 - b, distance(q, vec2(0.0, -vSize.z * 0.7)));
          float down = smoothstep(-b, b, q.y - 0.02) * vSize.z;
          vec3 c = mix(vCoat, vLegs, down);
          c = mix(c, mix(vec3(0.42, 0.27, 0.2), vec3(0.05, 0.035, 0.025), 0.35 + 0.65 * vSize.w), head);
          gl_FragColor = vec4(c * vLight, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
          ${MOVES_GLSL}
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.name = 'agent-sprites';
  }

  /** `scale`: pixels a metre has at one metre. */
  begin(scale: number): void {
    this.n = 0;
    this.points.material.uniforms.uScale!.value = scale;
  }

  /** Somebody standing at (x, y, z), in colour `k` of `coats` and `l` of `legs`, seen where the noise is in [lo, hi). */
  push(
    x: number,
    y: number,
    z: number,
    coats: Float32Array,
    k: number,
    legs: Float32Array,
    l: number,
    lo: number,
    hi: number,
  ): void {
    const i = this.n++;
    const at = this.at.array;
    const a = this.coat.array;
    const b = this.legs.array;
    at[i * 3] = x;
    at[i * 3 + 1] = y + HIGH / 2;
    at[i * 3 + 2] = z;
    for (let j = 0; j < 3; j++) {
      a[i * 3 + j] = coats[k * 3 + j]!;
      b[i * 3 + j] = legs[l * 3 + j]!;
    }
    this.range.array[i * 2] = lo;
    this.range.array[i * 2 + 1] = hi >= 0.999 ? 1 : hi;
  }

  commit(): void {
    const { n } = this;
    this.points.geometry.setDrawRange(0, n);
    this.points.visible = n > 0;
    if (!n) return;
    for (let i = 0; i < this.all.length; i++) {
      const a = this.all[i]!;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
