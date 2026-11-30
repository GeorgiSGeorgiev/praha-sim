// Sky (three's physical Sky shader on High, a cheap gradient otherwise), sun + hemisphere light, fog,
// and a shadow camera that follows the view target and re-renders only on change.
import * as THREE from 'three';
import { shared } from './materials';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { SunState } from '../core/sun';
import { GradientSky } from './gradient-sky';

const SKY_SCALE = 40000;
const SNAP = 50; // metres: the shadow frustum moves in steps of this size (its extent leaves margin)
const SUN_STEP = 0.004; // radians (~0.23°) of sun movement before the shadow map is re-rendered

export class Environment {
  readonly sky: Sky | GradientSky;
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.5);
  readonly hemi = new THREE.HemisphereLight(0xdde8ff, 0x8a8270, 0.6);
  /** Unshadowed fill from the sky opposite the sun: shaded faces keep their form and colour. */
  readonly fill = new THREE.DirectionalLight(0xc8d8ff, 0.4);
  readonly fog: THREE.Fog;
  private readonly sunDir = new THREE.Vector3(0, 1, 0);
  private readonly shadowSunDir = new THREE.Vector3(0, -1, 0);
  private readonly centre = new THREE.Vector3(NaN, NaN, NaN);
  private dirty = true;
  shadowRenders = 0;
  private readonly extent: number;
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
      s.autoUpdate = false; // the scene is static: re-rendered on demand in follow()
    }
  }

  setSun(st: SunState): void {
    this.sunDir.set(st.dir[0], st.dir[1], st.dir[2]).normalize();
    const day = THREE.MathUtils.clamp((st.altitudeDeg + 6) / 18, 0, 1); // fades through civil twilight
    shared.uNight.value = 1 - day;
    const low = THREE.MathUtils.clamp(st.altitudeDeg / 25, 0, 1);
    if (this.sky instanceof GradientSky) {
      this.fog.color.copy(this.sky.setSun(this.sunDir, day, low));
    } else {
      this.sky.material.uniforms.sunPosition!.value.copy(this.sunDir);
    }
    // A low sun is a weaker beam (long path through the air) and the sky carries more of the light,
    // so shaded faces are not black (in Prague's winter the noon sun stays below ~17°); the beam
    // still dominates enough for shadows to read.
    const rise = THREE.MathUtils.clamp(st.altitudeDeg / 6, 0, 1);
    const high = THREE.MathUtils.clamp(st.altitudeDeg / 45, 0, 1);
    this.sun.intensity = (2.0 + 1.0 * high) * rise;
    this.sun.color.setRGB(1, 0.86 + 0.14 * low, 0.74 + 0.26 * low);
    this.hemi.intensity = 0.12 + (1.0 - 0.3 * high) * day;
    this.fill.intensity = 0.32 * day;
    this.fill.position.set(-this.sunDir.x, 0.6, -this.sunDir.z);
    if (!(this.sky instanceof GradientSky)) this.fog.color.lerpColors(this.fogNight, this.fogDay, day);
  }

  /**
   * Keep the sun's shadow frustum around the view target. The scene is static, so the shadow map
   * is re-rendered only when something changes: the frustum centre jumps to the next SNAP cell, the
   * sun turns by more than SUN_STEP, or `invalidateShadows()` is called (tiles added or swapped).
   */
  follow(target: THREE.Vector3): void {
    this.sky.position.set(target.x, 0, target.z);
    if (!this.sun.castShadow) return;
    const cx = Math.round(target.x / SNAP) * SNAP;
    const cz = Math.round(target.z / SNAP) * SNAP;
    const cy = Math.round(target.y / SNAP) * SNAP;
    const moved = cx !== this.centre.x || cz !== this.centre.z || cy !== this.centre.y;
    const turned = this.sunDir.angleTo(this.shadowSunDir) > SUN_STEP;
    if (moved || turned || this.dirty) {
      this.centre.set(cx, cy, cz);
      this.shadowSunDir.copy(this.sunDir);
      const d = 2500;
      const up = Math.max(this.sunDir.y, 0.08);
      this.sun.position.set(cx + this.sunDir.x * d, cy + up * d, cz + this.sunDir.z * d);
      this.sun.target.position.set(cx, cy, cz);
      this.sun.target.updateMatrixWorld();
      this.sun.shadow.needsUpdate = true;
      this.dirty = false;
      this.shadowRenders++;
    }
  }

  invalidateShadows(): void {
    this.dirty = true;
  }
}
