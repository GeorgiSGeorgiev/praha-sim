// Rain streaks and snowflakes in the air round the camera: one instanced draw whose pieces fall through a
// box that moves with the view, wrapped at its sides, all in the vertex shader. Pieces are added one by one
// and fade at the box's edges, so showers come and go without a step. Only drawn while something falls.
import * as THREE from 'three';
import type { Air } from '../../core/weather-climate';
import type { TierName } from '../../core/tier';
import { AIR_DECL, airUniform } from '../air';
import { FALL } from '../weather-config';

const VERT = /* glsl */ `
attribute vec4 aSeed; // place in the box, own number
uniform vec3 uCentre;
uniform vec3 uBox;
uniform vec3 uFell; // how far everything has fallen and drifted (m)
uniform vec3 uFall; // velocity direction of the rain
uniform vec4 uShape; // half width, half length, pieces in the air, 1 for snow
uniform float uPixel; // width of a pixel at 1 m
varying vec2 vQ;
varying float vA;
void main() {
  vec3 home = aSeed.xyz * uBox + uFell * (0.8 + 0.4 * aSeed.w);
  if (uShape.w > 0.5) home.xz += 0.6 * vec2(sin(uFell.y * 0.9 + aSeed.w * 40.0), cos(uFell.y * 0.7 + aSeed.w * 70.0));
  vec3 q = mod(home - uCentre, uBox) - 0.5 * uBox;
  vec3 p = q + uCentre;
  vec3 e = abs(q) / (0.5 * uBox);
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  // no piece thinner than a pixel: it gets fainter instead
  float w = max(uShape.x, 0.6 * uPixel * dist);
  vA = (1.0 - smoothstep(0.75, 1.0, max(e.x, max(e.y, e.z)))) * min(1.0, uShape.x / w * 1.6)
    * clamp(uShape.z - float(gl_InstanceID), 0.0, 1.0) * smoothstep(0.8, 3.0, dist);
  vec3 along = uFall;
  vec3 side = normalize(cross(along, toCam) + 1e-5);
  if (uShape.w > 0.5) along = normalize(cross(toCam, side));
  vQ = position.xy;
  p += side * position.x * w + along * position.y * (uShape.w > 0.5 ? w : uShape.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `
${AIR_DECL}
uniform vec4 uShape;
uniform float uAlpha;
varying vec2 vQ;
varying float vA;
void main() {
  float a = uShape.w > 0.5 ? 1.0 - smoothstep(0.35, 1.0, length(vQ)) : (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y);
  a *= vA * uAlpha;
  if (a < 0.004) discard;
  // as bright as the sky, never darker than a street lamp's edge at night
  vec3 c = max(uAir[2].rgb * 1.25, vec3(0.05, 0.05, 0.06));
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

class Fall {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly n: number;

  constructor(
    scene: THREE.Scene,
    count: number,
    private readonly snow: boolean,
  ) {
    this.n = count;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(4 * count);
    for (let i = 0; i < seed.length; i++) seed[i] = (Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
    for (let i = 0; i < seed.length; i++) seed[i] = Math.abs(seed[i]!);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    const k = snow ? FALL.snow : FALL.rain;
    const half = snow ? FALL.snow.size / 2 : FALL.rain.width / 2;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uAir: airUniform,
        uCentre: { value: new THREE.Vector3() },
        uBox: { value: new THREE.Vector3(...FALL.box) },
        uFell: { value: new THREE.Vector3() },
        uFall: { value: new THREE.Vector3(0, -1, 0) },
        uShape: {
          value: new THREE.Vector4(half, snow ? half : FALL.rain.length / 2, 0, snow ? 1 : 0),
        },
        uPixel: { value: 0.001 },
        uAlpha: { value: k.alpha },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = snow ? 'snowfall' : 'rainfall';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** `share` 0 – 1 of the pieces; (wx, wz) wind in m/s. */
  update(share: number, dt: number, wx: number, wz: number, cam: THREE.PerspectiveCamera, px: number): void {
    const pieces = share * this.n;
    this.mesh.visible = pieces > 0.5;
    if (!this.mesh.visible) return;
    this.mesh.geometry.instanceCount = Math.min(this.n, Math.ceil(pieces) + 1);
    const u = this.mesh.material.uniforms;
    const speed = this.snow ? FALL.snow.speed : FALL.rain.speed;
    const drift = this.snow ? 0.5 : 0.35;
    const fell = u.uFell!.value as THREE.Vector3;
    fell.x = (fell.x + wx * drift * dt) % 7000;
    fell.y = (fell.y - speed * dt) % 7000;
    fell.z = (fell.z + wz * drift * dt) % 7000;
    (u.uFall!.value as THREE.Vector3).set(wx * drift, -speed, wz * drift).normalize();
    (u.uShape!.value as THREE.Vector4).z = pieces;
    u.uPixel!.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / px;
    // the box stands in front of the camera, where its pieces are seen
    const c = u.uCentre!.value as THREE.Vector3;
    cam
      .getWorldDirection(c)
      .multiplyScalar(0.38 * FALL.box[0])
      .add(cam.position);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

export class Precipitation {
  private readonly rain: Fall;
  private readonly snow: Fall;

  constructor(scene: THREE.Scene, tier: TierName) {
    this.rain = new Fall(scene, FALL.count[tier], false);
    this.snow = new Fall(scene, FALL.count[tier], true);
  }

  objects(): THREE.Object3D[] {
    return [this.rain.mesh, this.snow.mesh];
  }

  /** `still`: reduced motion, nothing falls (wet streets, snow and the icon still tell the weather). */
  update(a: Air, dt: number, cam: THREE.PerspectiveCamera, px: number, still: boolean): void {
    const wx = a.wind; // from the west, as mostly in Prague
    const wz = 0.25 * a.wind;
    const rain = still || a.rain < 0.05 ? 0 : Math.min(1, Math.sqrt(a.rain / FALL.rain.full));
    this.rain.update(rain, dt, wx, wz, cam, px);
    this.snow.update(still ? 0 : Math.min(1, a.snow * 1.2), dt, wx, wz, cam, px);
  }

  dispose(): void {
    this.rain.dispose();
    this.snow.dispose();
  }
}
