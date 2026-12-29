// Draws the benches, litter bins and street lamps (furniture.json, pipeline pack/furniture.py; user 2026-12-27/28):
// one instanced mesh a kind, filled with what stands near the camera as it moves, each thing dissolving over the last
// part of its distance. At night the glass of the lamps shines where the power is on, and from afar every lamp is a
// point of light.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { STREET_LIGHT_GLSL } from '../light';
import { MAX_OUTAGES, shared, SNOW_GLSL } from '../materials';
import { PLAY_KINDS, playShape } from './play-shapes';
import { benchShape, binShape, LAMP_HEAD, lampShape } from './furniture-shapes';

export interface FurnitureFile {
  version: number;
  fields: Record<string, string[]>;
  /** x, z, y, a (it looks that way), kind, length, 1 our own. */
  benches: number[][];
  /** x, z, y, 1 our own. */
  bins: number[][];
  /** x, z, y, a (its arm hangs that way), kind, 1 our own, 1 on a bridge. */
  lamps: number[][];
  /** x, z, y, a, kind (play-shapes.ts), width, 1 our own; not in older data. */
  play?: number[][];
}

/** Seen to (m), dissolving over the last FADE of it. */
const SEEN_M = { bench: 260, bin: 200, lamp: 620, play: 420 } as const;
const FADE = 0.35;
const CELL = 100;
/** Filled anew when the camera has moved this far (m). */
const MOVED_M = 15;
const SPARK_M = 6000;

interface Kind {
  mesh: THREE.InstancedMesh;
  /** x, y, z, a, stretch per thing, by cell. */
  cells: Map<number, number[]>;
  seen: number;
}

const key = (i: number, j: number): number => (i + 4096) * 8192 + j + 4096;

export class Furniture {
  readonly group = new THREE.Group();
  private readonly kinds: Kind[] = [];
  private readonly at = new THREE.Vector3(1e9, 0, 0);
  private readonly sparks: THREE.Points;

  constructor(f: FurnitureFile) {
    const m = f.benches;
    for (let k = 0; k < 4; k++)
      this.add(benchShape(k), SEEN_M.bench, m.filter((r) => r[4] === k).map((r) => [r[0]!, r[2]!, r[1]!, r[3]!, r[5]! / 1.8])); // prettier-ignore
    this.add(binShape(), SEEN_M.bin, f.bins.map((r) => [r[0]!, r[2]!, r[1]!, (r[0]! * 7) % 6, 1])); // prettier-ignore
    for (let k = 0; k < 3; k++)
      this.add(lampShape(k), SEEN_M.lamp, f.lamps.filter((r) => r[4] === k).map((r) => [r[0]!, r[2]!, r[1]!, r[3]!, 1])); // prettier-ignore
    const play = f.play ?? [];
    for (let k = 0; k < PLAY_KINDS.length; k++)
      this.add(playShape(k), SEEN_M.play, play.filter((r) => r[4] === k).map((r) => [r[0]!, r[2]!, r[1]!, r[3]!, r[5]!])); // prettier-ignore
    this.sparks = lampSparks(f.lamps);
    this.group.add(this.sparks);
  }

  private add(shape: THREE.BufferGeometry, seen: number, rows: number[][]): void {
    if (!rows.length) return shape.dispose();
    const cells = new Map<number, number[]>();
    for (const r of rows) {
      const k = key(Math.floor(r[0]! / CELL), Math.floor(r[2]! / CELL));
      const c = cells.get(k);
      if (c) c.push(...r);
      else cells.set(k, [...r]);
    }
    // (as many as can be near at once: the fullest square of the reach)
    const n = Math.ceil(seen / CELL);
    let most = 0;
    for (const k of cells.keys()) {
      let sum = 0;
      for (let i = -n; i <= n; i++)
        for (let j = -n; j <= n; j++) sum += (cells.get(k + i * 8192 + j)?.length ?? 0) / 5;
      most = Math.max(most, sum);
    }
    const mesh = new THREE.InstancedMesh(shape, furnitureMaterial(seen), most);
    mesh.customDepthMaterial = furnitureDepth(seen);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'furniture';
    this.group.add(mesh);
    this.kinds.push({ mesh, cells, seen });
  }

  update(eye: THREE.Vector3): void {
    this.sparks.visible = shared.uNight.value > 0.02;
    setEye(eye);
    if (eye.distanceToSquared(this.at) < MOVED_M * MOVED_M) return;
    this.at.copy(eye);
    for (const k of this.kinds) fill(k, eye);
  }

  /** How many of each kind are drawn (tests, tools). */
  get drawn(): number[] {
    return this.kinds.map((k) => k.mesh.count);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const k of this.kinds) {
      k.mesh.geometry.dispose();
      (k.mesh.material as THREE.Material).dispose();
      k.mesh.customDepthMaterial?.dispose();
      k.mesh.dispose();
    }
    this.sparks.geometry.dispose();
    (this.sparks.material as THREE.Material).dispose();
  }
}

const EYE = { value: new THREE.Vector3() };
export const setEye = (eye: THREE.Vector3): void => void EYE.value.copy(eye);

function fill(k: Kind, eye: THREE.Vector3): void {
  const reach = k.seen + MOVED_M;
  const M = k.mesh.instanceMatrix.array as Float32Array;
  let n = 0;
  const [i0, i1] = [Math.floor((eye.x - reach) / CELL), Math.floor((eye.x + reach) / CELL)];
  const [j0, j1] = [Math.floor((eye.z - reach) / CELL), Math.floor((eye.z + reach) / CELL)];
  for (let i = i0; i <= i1; i++)
    for (let j = j0; j <= j1; j++) {
      const c = k.cells.get(key(i, j));
      if (!c) continue;
      for (let q = 0; q < c.length; q += 5) {
        const [dx, dy, dz] = [c[q]! - eye.x, c[q + 1]! - eye.y, c[q + 2]! - eye.z];
        if (dx * dx + dy * dy + dz * dz > reach * reach || n >= k.mesh.instanceMatrix.count) continue;
        const [co, si, long] = [Math.cos(c[q + 3]!), Math.sin(c[q + 3]!), c[q + 4]!];
        const o = n++ * 16;
        // (x along the heading, z to its right, as the simulation counts angles)
        M[o] = co;
        M[o + 1] = 0;
        M[o + 2] = si;
        M[o + 3] = 0;
        M[o + 4] = 0;
        M[o + 5] = 1;
        M[o + 6] = 0;
        M[o + 7] = 0;
        M[o + 8] = -si * long;
        M[o + 9] = 0;
        M[o + 10] = co * long;
        M[o + 11] = 0;
        M[o + 12] = c[q]!;
        M[o + 13] = c[q + 1]!;
        M[o + 14] = c[q + 2]!;
        M[o + 15] = 1;
      }
    }
  k.mesh.count = n;
  k.mesh.visible = n > 0;
  k.mesh.instanceMatrix.clearUpdateRanges();
  k.mesh.instanceMatrix.addUpdateRange(0, n * 16);
  k.mesh.instanceMatrix.needsUpdate = true;
}

const ROOT = 'vec3 stand = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;';
const shown = (seen: number, eye: string): string =>
  `1.0 - smoothstep(${(seen * (1 - FADE)).toFixed(1)}, ${seen.toFixed(1)}, distance(stand, ${eye}))`;

/** Of things that dissolve `seen` metres away: snow on their tops, the light of the street (also staircases.ts). */
export function furnitureMaterial(seen: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.defines = { MAX_OUTAGES };
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = shared.uNight;
    s.uniforms.uOutage = shared.uOutage;
    s.uniforms.uSnow = shared.uSnow;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uNight;
uniform vec4 uOutage[MAX_OUTAGES];
varying float vShown;
varying float vGlass;
varying float vUpF;
varying vec2 vFoot;
${STREET_LIGHT_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${ROOT}
vShown = ${shown(seen, 'cameraPosition')};
vGlass = color.r > 0.95 ? uNight * lampPower(stand.xz) : 0.0;
vUpF = normal.y;
vFoot = vec2(position.y, uNight * lampPower(stand.xz));
if (vShown <= 0.0) transformed = vec3(0.0);`); // prettier-ignore
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uSnow;
varying float vShown;
varying float vGlass;
varying float vUpF;
varying vec2 vFoot;
${SNOW_GLSL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (vShown < 0.999 && ${FADE_NOISE_GLSL} >= vShown) discard;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (uSnow > 0.0) diffuseColor.rgb = snowCover(diffuseColor.rgb, vUpF, uSnow);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1.0, 0.74, 0.42) * vGlass * 1.6;
// (in the light of the street, as the walls are)
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.70, 0.40) * 0.5 * exp(-max(vFoot.x, 0.0) / 6.5) * vFoot.y;`); // prettier-ignore
  };
  m.customProgramCacheKey = () => `praha-furniture-v1-${seen}`;
  return m;
}

/** Its shadow draws in with the thing itself. */
export function furnitureDepth(seen: number): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    s.uniforms.uEyeF = EYE;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uEyeF;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${ROOT}
transformed *= ${shown(seen, 'uEyeF')};`); // prettier-ignore
  };
  m.customProgramCacheKey = () => `praha-furniture-depth-v1-${seen}`;
  return m;
}

/** From afar a lamp is a point of light: all of them in one draw, coming up as its lantern dissolves. */
function lampSparks(lamps: number[][]): THREE.Points {
  const p = new Float32Array(lamps.length * 3);
  lamps.forEach((r, i) => {
    const [out, up] = LAMP_HEAD[r[4]!]!;
    p.set([r[0]! + Math.cos(r[3]!) * out, r[2]! + up, r[1]! + Math.sin(r[3]!) * out], i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    defines: { MAX_OUTAGES },
    uniforms: { uNight: shared.uNight, uOutage: shared.uOutage },
    vertexShader: /* glsl */ `
uniform float uNight;
uniform vec4 uOutage[MAX_OUTAGES];
varying float vOn;
#include <common>
#include <logdepthbuf_pars_vertex>
${STREET_LIGHT_GLSL}
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float d = length(mvPosition.xyz);
  // (towards the eye by a hand: the glare lies before its own lamp)
  mvPosition.xyz *= 1.0 - min(0.4 / d, 0.5);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  gl_PointSize = clamp(900.0 / d, 2.0, 26.0);
  vOn = uNight * lampPower(position.xz) * smoothstep(12.0, 60.0, d) * (1.0 - smoothstep(${(SPARK_M * 0.5).toFixed(1)}, ${SPARK_M.toFixed(1)}, d)) * clamp(900.0 / d / 2.0, 0.25, 1.0);
  if (vOn < 0.004) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying float vOn;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  float a = max(1.0 - 2.0 * length(gl_PointCoord - 0.5), 0.0);
  gl_FragColor = vec4(vec3(1.0, 0.72, 0.40) * a * a * 0.75 * vOn, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const points = new THREE.Points(g, m);
  points.name = 'lamp-sparks';
  points.frustumCulled = false;
  return points;
}
