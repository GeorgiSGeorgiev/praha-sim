// Sky (three's physical Sky shader on High, a cheap gradient otherwise), sun + hemisphere light, fog,
// and the sun's two shadow cascades (render/shadows.ts), which follow the view target.
import * as THREE from 'three';
import { shared } from './materials';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { SunState } from '../core/sun';
import { GradientSky } from './gradient-sky';
import { exposureAt } from './light';
import { SunShadows } from './shadows';

const SKY_SCALE = 40000;

export class Environment {
  readonly sky: Sky | GradientSky;
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.5);
  // blue sky light and a warm ground bounce: shaded faces turn cool against the warm sun
  readonly hemi = new THREE.HemisphereLight(0xe2e6ee, 0xa08f74, 0.6);
  /** Unshadowed fill from the sky opposite the sun: shaded faces keep their form and colour. */
  readonly fill = new THREE.DirectionalLight(0xe6e4e6, 0.4);
  readonly fog: THREE.Fog;
  private readonly sunDir = new THREE.Vector3(0, 1, 0);
  readonly shadows: SunShadows | null = null;
  /** Tone-mapping exposure for the present sun (the app hands it to the renderer). */
  exposure = 1;
  private readonly fogDay = new THREE.Color(0xc4d3e2);
  private readonly fogNight = new THREE.Color(0x10162a);

  constructor(scene: THREE.Scene, shadowMapSize: number, shadowExtent: number, physicalSky: boolean) {
    if (physicalSky) {
      const sky = new Sky();
      sky.scale.setScalar(SKY_SCALE);
      const u = sky.material.uniforms;
      u.turbidity!.value = 4;
      u.rayleigh!.value = 1.2;
      u.mieCoefficient!.value = 0.004;
      u.mieDirectionalG!.value = 0.8;
      this.sky = sky;
    } else {
      this.sky = new GradientSky(SKY_SCALE / 2);
    }
    this.fog = new THREE.Fog(this.fogDay.getHex(), 2500, 14000);
    scene.fog = this.fog;
    scene.add(this.sky, this.sun, this.sun.target, this.hemi, this.fill, this.fill.target);
    if (shadowMapSize > 0) this.shadows = new SunShadows(scene, this.sun, shadowMapSize, shadowExtent);
  }

  get shadowRenders(): number {
    return this.shadows?.renders ?? 0;
  }

  setSun(st: SunState): void {
    this.sunDir.set(st.dir[0], st.dir[1], st.dir[2]).normalize();
    this.shadows?.setSunDir(this.sunDir);
    const day = THREE.MathUtils.clamp((st.altitudeDeg + 6) / 18, 0, 1); // fades through civil twilight
    shared.uNight.value = 1 - day;
    const low = THREE.MathUtils.clamp(st.altitudeDeg / 25, 0, 1);
    this.exposure = exposureAt(st.altitudeDeg);
    if (this.sky instanceof GradientSky) {
      this.sky.material.uniforms.uGain!.value = 1 / this.exposure;
      this.fog.color.copy(this.sky.setSun(this.sunDir, day, low));
    } else {
      this.sky.material.uniforms.sunPosition!.value.copy(this.sunDir);
    }
    // A low sun is a weaker beam (long path through the air) and the sky carries more of the light,
    // so shaded faces are not black (in Prague's winter the noon sun stays below ~17°); the beam
    // still dominates enough for shadows to read.
    const rise = THREE.MathUtils.clamp(st.altitudeDeg / 6, 0, 1);
    const high = THREE.MathUtils.clamp(st.altitudeDeg / 45, 0, 1);
    this.sun.intensity = (2.2 + 1.0 * high) * rise;
    // warm sunlight, golden when low (a clear-sky daylight look under neutral tone mapping)
    this.sun.color.setRGB(1, 0.8 + 0.14 * low, 0.62 + 0.22 * low);
    this.hemi.intensity = 0.2 + (0.95 - 0.3 * high) * day;
    this.fill.intensity = 0.3 * day;
    this.fill.position.set(-this.sunDir.x, 0.6, -this.sunDir.z);
    if (!(this.sky instanceof GradientSky)) this.fog.color.lerpColors(this.fogNight, this.fogDay, day);
  }

  /** Keep the sky dome and the shadow cascades around the view target. */
  follow(target: THREE.Vector3): void {
    this.sky.position.set(target.x, 0, target.z);
    this.shadows?.follow(target);
  }

  invalidateShadows(): void {
    this.shadows?.invalidate();
  }
}
