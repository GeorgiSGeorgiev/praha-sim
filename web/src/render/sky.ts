// Applies the light of the moment (render/light-state.ts, values in render/light-config.ts) to the scene:
// sun, sky light, the shared air block of the shaders (render/air.ts), exposure, lamps and the sun's
// shadow cascades (render/shadows.ts), which follow the view target.
import * as THREE from 'three';
import type { SunState } from '../core/sun';
import type { TierName } from '../core/tier';
import { AIR, AIR_ROW as R, GRADE_TINT, setAir } from './air';
import { GradientSky } from './gradient-sky';
import {
  EFFECT_NAMES,
  EFFECTS_OFF,
  MORNING,
  NO_SHADOW_SUN,
  SOFT_SHADOW,
  type EffectName,
} from './light-config';
import { dayOfYear, lightAt, lightState, linear } from './light-state';
import { shared } from './materials';
import { skyLook } from './sky-look';
import { SunShadows } from './shadows';
import { weatherLight } from './weather-light';
import type { Air } from '../core/weather-climate';

const SKY_RADIUS = 20000;
/** The edge of the map dissolves into the sky between these distances (m). */
const EDGE: readonly [number, number] = [6000, 14000];
const MIST_RGB = linear(MORNING.mist.colour);

export type Effects = Record<EffectName, boolean>;

/** Effects of a tier, changed by `?fx=-bloom,+soft`. */
export function effectsFor(tier: TierName, param: string | null): Effects {
  const fx = Object.fromEntries(EFFECT_NAMES.map((n) => [n, !EFFECTS_OFF[tier].includes(n)])) as Effects;
  for (const p of (param ?? '').split(',')) {
    const name = p.replace(/^[-+ ]/, '') as EffectName;
    if (EFFECT_NAMES.includes(name)) fx[name] = !p.startsWith('-');
  }
  return fx;
}

export class Environment {
  readonly sky: GradientSky;
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.5);
  /** Light of the sky from above and what the ground throws back from below. */
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 0.6);
  /** Unshadowed fill from the sky opposite the sun: shaded faces keep their form and colour. */
  readonly fill = new THREE.DirectionalLight(0xffffff, 0.4);
  /** Switches the haze on in three's materials; smoke and flames also read its colour and range. */
  readonly fog = new THREE.Fog(0xc4d3e2, 2500, EDGE[1]);
  readonly shadows: SunShadows | null = null;
  readonly light = lightState();
  /** Strength of the bloom at this moment, 0 when it is off (the app runs the pass only above 0). */
  bloom = 0;
  exposure = 1;
  /** The weather over the light, and lightning right now (0 – 1). */
  weather: Air | null = null;
  flash = 0;
  private readonly sunDir = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    shadowMapSize: number,
    shadowExtent: number,
    readonly effects: Effects,
    tier: TierName,
  ) {
    this.sky = new GradientSky(SKY_RADIUS, tier);
    scene.fog = this.fog;
    scene.add(this.sky, this.sun, this.sun.target, this.hemi, this.fill, this.fill.target);
    if (shadowMapSize > 0) this.shadows = new SunShadows(scene, this.sun, shadowMapSize, shadowExtent);
  }

  get shadowRenders(): number {
    return this.shadows?.renders ?? 0;
  }

  /** The light for a sun position and game time; `seconds` moves the ripples on the river. */
  setSun(st: SunState, epochMs: number, seconds = 0): void {
    const L = lightAt(st.altitudeDeg, st.azimuthDeg, dayOfYear(epochMs), this.light);
    if (this.weather) weatherLight(L, this.weather, this.flash);
    const fx = this.effects;
    const d = this.sunDir.set(st.dir[0], st.dir[1], st.dir[2]).normalize();
    this.shadows?.setSunDir(d);
    skyLook(this.sky, L, this.weather, st.altitudeDeg, epochMs, seconds, this.flash);
    this.exposure = L.exposure;
    this.bloom = fx.bloom ? L.bloom : 0;
    shared.uNight.value = L.lamps;

    // without shadows (Low) a low sun would light every wall and street at once: a flat orange filter
    const open = this.shadows
      ? 1
      : THREE.MathUtils.lerp(NO_SHADOW_SUN, 1, THREE.MathUtils.smoothstep(st.altitudeDeg, 2, 24));
    this.sun.intensity = L.sunI * open;
    this.sun.color.setRGB(...L.sun);
    this.hemi.intensity = L.skyI;
    this.hemi.color.setRGB(...L.sky);
    this.hemi.groundColor.setRGB(...L.ground);
    this.fill.intensity = L.fillI;
    this.fill.color.setRGB(...L.sky);
    this.fill.position.set(-d.x, 0.6, -d.z);
    this.fog.color.setRGB(...L.horizon);

    // sky colours are given as seen on screen: take the exposure out again
    const e = 1 / L.exposure;
    const grade = fx.grade ? L.grade : 0;
    const [hi, lo] = [GRADE_TINT.highlights, GRADE_TINT.shadows];
    const up = Math.max(d.y, 0) * L.sunI * open;
    setAir(R.sun, d.x, d.y, d.z, seconds % 3600);
    setAir(R.zenith, L.zenith[0] * e, L.zenith[1] * e, L.zenith[2] * e, fx.soft ? L.soft : 0);
    setAir(R.horizon, L.horizon[0] * e, L.horizon[1] * e, L.horizon[2] * e, fx.haze ? 1 / L.air : 0);
    setAir(
      R.glow,
      (L.glow[0] - L.horizon[0]) * e,
      (L.glow[1] - L.horizon[1]) * e,
      (L.glow[2] - L.horizon[2]) * e,
      this.shadows ? SOFT_SHADOW.from / this.shadows.depthRange : 0,
    );
    const k = L.halo * e;
    setAir(R.halo, L.sun[0] * k, L.sun[1] * k, L.sun[2] * k, 0);
    // the mist is as bright as the sky that lights it
    const m = Math.min(1, 0.25 + 0.75 * L.horizon[1]) * e;
    setAir(R.mist, MIST_RGB[0] * m, MIST_RGB[1] * m, MIST_RGB[2] * m, fx.haze ? L.mist : 0);
    setAir(R.range, EDGE[0], EDGE[1], fx.glints && L.sunI > 0 && st.altitudeDeg < 40 ? 1 : 0, 0);
    setAir(R.grade, hi[0] * grade, hi[1] * grade, hi[2] * grade, L.saturation - 1);
    setAir(R.shade, lo[0] * grade, lo[1] * grade, lo[2] * grade, L.contrast);
    // glints fade as the sun climbs: by day windows and rails mirror the sky, not a low sun
    const low = 1 - THREE.MathUtils.smoothstep(st.altitudeDeg, 8, 38);
    const flat = Math.max(Math.hypot(d.x, d.z), 1e-4);
    setAir(R.side, d.x / flat, d.z / flat, 0, 0);
    const g = L.sunI * low;
    setAir(R.glint, L.sun[0] * g, L.sun[1] * g, L.sun[2] * g, 0);
    for (let i = 0; i < 3; i++) {
      const lit = (up * L.sun[i]! + L.skyI * L.sky[i]!) * 0.318 * L.exposure + 0.35 * L.lamps;
      AIR[4 * R.lit + i] = Math.min(1, lit);
    }
    AIR[4 * R.lit + 3] = e;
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
