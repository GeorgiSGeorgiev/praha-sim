// Cheap sky for the Low and Medium tiers: a vertical gradient plus a sun glow, colours set on the CPU
// from the sun altitude. The physical Sky shader costs ~3 ms per frame on integrated GPUs.
import * as THREE from 'three';

const ZENITH_DAY = new THREE.Color(0x4f86c6);
const HORIZON_DAY = new THREE.Color(0xc9d9ea);
const ZENITH_NIGHT = new THREE.Color(0x050914);
const HORIZON_NIGHT = new THREE.Color(0x141c33);
const HORIZON_DUSK = new THREE.Color(0xe7a57a);

export class GradientSky extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  constructor(radius: number) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: ZENITH_DAY.clone() },
        uHorizon: { value: HORIZON_DAY.clone() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uGain: { value: 1 }, // undoes the exposure: the sky keeps its colour, and the fog's
        uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
      },
      vertexShader: `varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}`,
      fragmentShader: `uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uGain;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uZenith, pow(h, 0.55));
  float s = max(dot(d, uSunDir), 0.0);
  c += uSunColor * (pow(s, 600.0) * 4.0 + pow(s, 12.0) * 0.25);
  gl_FragColor = vec4(c * uGain, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    super(new THREE.SphereGeometry(radius, 24, 12), mat);
    this.frustumCulled = false;
    this.renderOrder = -1;
  }

  /** day: 0 night .. 1 full day; low: 0 at the horizon .. 1 high sun. Returns the horizon colour. */
  setSun(dir: THREE.Vector3, day: number, low: number): THREE.Color {
    const u = this.material.uniforms;
    u.uSunDir!.value.copy(dir);
    const horizon = u.uHorizon!.value as THREE.Color;
    horizon.lerpColors(HORIZON_NIGHT, HORIZON_DAY, day).lerp(HORIZON_DUSK, (1 - low) * day * 0.55);
    (u.uZenith!.value as THREE.Color).lerpColors(ZENITH_NIGHT, ZENITH_DAY, day);
    (u.uSunColor!.value as THREE.Color).setRGB(1, 0.75 + 0.25 * low, 0.55 + 0.4 * low).multiplyScalar(day);
    return horizon;
  }
}
