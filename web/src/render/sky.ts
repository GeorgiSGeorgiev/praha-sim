// Sky (three's physical Sky shader), sun + hemisphere light, fog, and a shadow camera that follows
// the view target (snapped to shadow texels so shadows don't shimmer while panning).
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { SunState } from '../core/sun';

const SKY_SCALE = 40000;

export class Environment {
  readonly sky = new Sky();
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.5);
  readonly hemi = new THREE.HemisphereLight(0xdde8ff, 0x6b6550, 0.6);
  readonly fog: THREE.Fog;
  private readonly sunDir = new THREE.Vector3(0, 1, 0);
  private readonly extent: number;
  private readonly fogDay = new THREE.Color(0xc4d3e2);
  private readonly fogNight = new THREE.Color(0x10162a);

  constructor(scene: THREE.Scene, shadowMapSize: number, shadowExtent: number) {
    this.sky.scale.setScalar(SKY_SCALE);
    const u = this.sky.material.uniforms;
    u.turbidity!.value = 4;
    u.rayleigh!.value = 1.2;
    u.mieCoefficient!.value = 0.004;
    u.mieDirectionalG!.value = 0.8;
    this.fog = new THREE.Fog(this.fogDay.getHex(), 2500, 14000);
    scene.fog = this.fog;
    scene.add(this.sky, this.sun, this.sun.target, this.hemi);
    this.extent = shadowExtent;
    if (shadowMapSize > 0) {
      this.sun.castShadow = true;
      const s = this.sun.shadow;
      s.mapSize.set(shadowMapSize, shadowMapSize);
      s.camera.left = -shadowExtent;
      s.camera.right = shadowExtent;
      s.camera.top = shadowExtent;
      s.camera.bottom = -shadowExtent;
      s.camera.near = 10;
      s.camera.far = 6000;
      s.bias = -0.0004;
      s.normalBias = 0.6;
    }
  }

  setSun(st: SunState): void {
    this.sunDir.set(st.dir[0], st.dir[1], st.dir[2]).normalize();
    this.sky.material.uniforms.sunPosition!.value.copy(this.sunDir);
    const day = THREE.MathUtils.clamp((st.altitudeDeg + 6) / 18, 0, 1); // fades through civil twilight
    const low = THREE.MathUtils.clamp(st.altitudeDeg / 25, 0, 1);
    this.sun.intensity = 2.6 * THREE.MathUtils.clamp(st.altitudeDeg / 6, 0, 1);
    this.sun.color.setRGB(1, 0.82 + 0.18 * low, 0.66 + 0.34 * low);
    this.hemi.intensity = 0.12 + 0.75 * day;
    this.fog.color.lerpColors(this.fogNight, this.fogDay, day);
  }

  /** Keep the sun's shadow frustum centred on the view target. */
  follow(target: THREE.Vector3): void {
    const d = 2500;
    let cx = target.x;
    let cz = target.z;
    if (this.sun.castShadow) {
      const texel = (2 * this.extent) / this.sun.shadow.mapSize.x;
      cx = Math.round(cx / texel) * texel;
      cz = Math.round(cz / texel) * texel;
    }
    const up = Math.max(this.sunDir.y, 0.08);
    this.sun.position.set(cx + this.sunDir.x * d, target.y + up * d, cz + this.sunDir.z * d);
    this.sun.target.position.set(cx, target.y, cz);
    this.sun.target.updateMatrixWorld();
    this.sky.position.set(target.x, 0, target.z);
  }
}
