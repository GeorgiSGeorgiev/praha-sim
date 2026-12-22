// Fires on screen (M6 Part 4): flames and smoke as camera-facing particles in two instanced meshes
// (2 draws while anything burns or smoulders, none otherwise), and the charred tint of the buildings in
// a fire (record flag bit 2, materials.ts). The worker sends the active events (sim/events/board.ts);
// each burning building gets fixed particle slots whose intensity follows its heat and smoke, so fires
// fade in and out (blend-detail rule). The motion (rise, drift with the wind, growth) runs in the
// vertex shader from a per-particle seed: the CPU only eases intensities, at most CAP particles a frame.
import * as THREE from 'three';
import { EVENT, FIRE_ITEM, JET_ROW, type SimEvent } from '../../sim/protocol';
import type { TileManager } from '../tiles/tile-manager';
import type { TileView } from '../tiles/tile-view';
import { outlines } from './spray-layer';

const FLAME_PER = 12;
const SMOKE_PER = 16;
/** Burning buildings drawn at once (the rest still tint): ≤ 14 × 28 = 392 particles. */
const MAX_SITES = 14;
const FLAME_CAP = FLAME_PER * MAX_SITES;
const SMOKE_CAP = SMOKE_PER * MAX_SITES;
/** Intensity eases towards its target at this rate (1/s): about 1.5 s to fade. */
const EASE = 2;
/** Wind until M7 weather: a fixed westerly drift (towards +x, east), m per metre risen. */
const WIND = new THREE.Vector2(0.35, -0.08);
const FLAG_DAMAGE = 2;
/**
 * Flames of a site with an outline out of its windows (M6b Part 4b, user: "flames come out of the
 * windows and lick up the facade, spread to the floors above, break through the roof when fully
 * developed"): the first FACADE_PER at window heights along the walls, lit from the lowest up as the
 * heat grows; the rest on the roof, only once the heat passes ROOF_HEAT.
 */
const FACADE_PER = 8;
const ROOF_HEAT = 0.65;
/** Storey height (m) and the first window row over the ground. */
const STOREY_M = 3.2;

const VERT = /* glsl */ `
attribute vec4 aBase;
attribute vec4 aParam;
uniform float uTime;
uniform float uSmoke;
uniform vec2 uWind;
varying vec2 vUv;
varying float vA;
varying float vPh;
varying float vW;
#include <fog_pars_vertex>
void main() {
  float seed = aBase.w;
  float smoke = uSmoke;
  float period = mix(1.1, 2.0, fract(seed * 7.13)) * mix(1.0, 6.0, smoke);
  float ph = fract(uTime / period + seed);
  vec3 p = aBase.xyz;
  float rise = aParam.y;
  p.y += ph * rise;
  p.xz += uWind * ph * rise * mix(0.15, 1.0, smoke);
  float wob = mix(0.5, 2.5, smoke) * ph;
  p.x += sin(seed * 91.0 + uTime * 1.7) * wob;
  p.z += cos(seed * 53.0 + uTime * 1.3) * wob;
  float size = aParam.x * mix(mix(1.0, 0.45, ph), mix(0.6, 3.0, ph), smoke);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  // flames are tongues (taller than wide), smoke puffs round
  mvPosition.xy += position.xy * size * vec2(1.0, mix(2.0, 1.0, smoke));
  gl_Position = projectionMatrix * mvPosition;
  vUv = uv;
  vPh = ph;
  vW = aParam.w;
  vA = aParam.z * smoothstep(0.0, 0.12, ph) * (1.0 - smoothstep(0.55, 1.0, ph));
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uSmoke;
varying vec2 vUv;
varying float vA;
varying float vPh;
varying float vW;
#include <fog_pars_fragment>
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.25, 1.0, d)) * vA;
  if (a < 0.01) discard;
  vec3 c = uSmoke > 0.5
    ? mix(mix(vec3(0.10, 0.095, 0.09), vec3(0.36, 0.35, 0.34), vPh), mix(vec3(0.62, 0.62, 0.61), vec3(0.86, 0.86, 0.85), vPh), vW)
    : mix(vec3(1.0, 0.78, 0.30), vec3(0.95, 0.22, 0.03), vPh) * 2.4;
  gl_FragColor = vec4(c, uSmoke > 0.5 ? a * 0.8 : a);
  #include <fog_fragment>
}`;

interface Pool {
  mesh: THREE.InstancedMesh;
  base: Float32Array;
  param: Float32Array;
  baseAttr: THREE.InstancedBufferAttribute;
  paramAttr: THREE.InstancedBufferAttribute;
  /** Eased and target intensity per particle. */
  cur: Float32Array;
  target: Float32Array;
}

interface Site {
  id: number;
  slot: number;
  heat: number;
  smoke: number;
  x: number;
  z: number;
  height: number;
  /** Half the footprint's side (m), as if square: flames spread over the roof within it. */
  half: number;
  /** Ground under it (NaN until its tile is in). */
  y: number;
  live: boolean;
  /** Outline (x, z pairs; empty: flames on the roof only). */
  ring: number[];
  /** Water on it (a jet aims at it): its smoke turns from black to grey and white. */
  water: boolean;
}

function pool(cap: number, smoke: boolean, time: { value: number }): Pool {
  const geo = new THREE.PlaneGeometry(1, 1);
  const base = new Float32Array(cap * 4);
  const param = new Float32Array(cap * 4);
  const baseAttr = new THREE.InstancedBufferAttribute(base, 4);
  const paramAttr = new THREE.InstancedBufferAttribute(param, 4);
  baseAttr.setUsage(THREE.DynamicDrawUsage);
  paramAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aBase', baseAttr);
  geo.setAttribute('aParam', paramAttr);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uSmoke: { value: smoke ? 1 : 0 }, uWind: { value: WIND } },
    ]),
    transparent: true,
    depthWrite: false,
    blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
    fog: true,
  });
  mat.uniforms.uTime = time;
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = smoke ? 'fx-smoke' : 'fx-flames';
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.renderOrder = smoke ? 3 : 2;
  return {
    mesh,
    base,
    param,
    baseAttr,
    paramAttr,
    cur: new Float32Array(cap),
    target: new Float32Array(cap),
  };
}

export class FireLayer {
  private readonly time = { value: 0 };
  private readonly flames = pool(FLAME_CAP, false, this.time);
  private readonly smoke = pool(SMOKE_CAP, true, this.time);
  private readonly sites: (Site | null)[] = new Array<Site | null>(MAX_SITES).fill(null);
  /** Buildings tinted (id → still in an event this update). */
  private readonly tinted = new Map<number, boolean>();
  /** Per flame: its height share of the building (facade flames light from the lowest up; roof: -1). */
  private readonly level = new Float32Array(FLAME_CAP);
  /** Per site: eased whiteness of its smoke (0 black, 1 white steam). */
  private readonly white = new Float32Array(MAX_SITES);
  private rev = -1;

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
  ) {
    scene.add(this.flames.mesh, this.smoke.mesh);
  }

  /** Re-apply the tint when a tile is (re)loaded. */
  onTile(v: TileView): void {
    for (const id of this.tinted.keys()) v.setFlag(v.indexOf(id), FLAG_DAMAGE, true);
  }

  update(now: number, dt: number, events: readonly SimEvent[], rev: number): void {
    if (rev !== this.rev) {
      this.rev = rev;
      this.apply(events);
    }
    let anyLive = false;
    for (const s of this.sites) if (s) anyLive = true;
    if (!anyLive) {
      this.flames.mesh.visible = this.smoke.mesh.visible = false;
      return;
    }
    this.time.value = (now / 1000) % 3600;
    const k = 1 - Math.exp(-EASE * dt);
    for (let i = 0; i < MAX_SITES; i++) {
      const s = this.sites[i];
      if (!s) continue;
      if (Number.isNaN(s.y)) {
        s.y = this.tiles.heightAt(s.x, s.z);
        if (!Number.isNaN(s.y)) this.place(s);
      }
      let live = s.live;
      live = this.ease(this.flames, i * FLAME_PER, FLAME_PER, k) || live;
      live = this.ease(this.smoke, i * SMOKE_PER, SMOKE_PER, k) || live;
      const wt = s.water ? 1 : 0;
      this.white[i] = this.white[i]! + (wt - this.white[i]!) * k * 0.3;
      for (let q = i * SMOKE_PER; q < (i + 1) * SMOKE_PER; q++) this.smoke.param[q * 4 + 3] = this.white[i]!;
      if (!live) this.sites[i] = null;
    }
    this.show(this.flames, FLAME_PER);
    this.show(this.smoke, SMOKE_PER);
  }

  /** New events: sites follow the buildings in fires, the tint follows the buildings in events. */
  private apply(events: readonly SimEvent[]): void {
    for (const id of this.tinted.keys()) this.tinted.set(id, false);
    for (const s of this.sites) if (s) s.live = false;
    for (const e of events) {
      if (e.kind !== EVENT.fire) continue;
      const it = e.items;
      const rings = outlines(e);
      const wet = new Set<number>();
      const J = e.jets ?? [];
      for (let q = 0; q + JET_ROW <= J.length; q += JET_ROW) if (J[q + 3]) wet.add(J[q + 2]!);
      for (let j = 0, item = 0; j + FIRE_ITEM <= it.length; j += FIRE_ITEM, item++) {
        const id = it[j]!;
        if (!this.tinted.has(id)) this.tint(id, true);
        this.tinted.set(id, true);
        const heat = it[j + 1]!;
        const smoke = it[j + 2]!;
        let s = this.sites.find((q) => q?.id === id) ?? null;
        if (!s && heat + smoke > 0) {
          const slot = this.sites.indexOf(null);
          if (slot < 0) continue;
          const x = it[j + 4]!;
          const z = it[j + 5]!;
          s = {
            id,
            slot,
            heat,
            smoke,
            x,
            z,
            height: it[j + 3]! || 12,
            half: Math.min(Math.sqrt(it[j + 7]! || 150) / 2, 22),
            y: this.tiles.heightAt(x, z),
            live: true,
            ring: rings[item] ?? [],
            water: false,
          };
          this.white[slot] = 0;
          this.sites[slot] = s;
          if (!Number.isNaN(s.y)) this.place(s);
        }
        if (!s) continue;
        s.live = heat + smoke > 0;
        s.heat = heat;
        s.smoke = smoke;
        s.water = wet.has(item);
      }
    }
    for (const [id, still] of this.tinted) {
      if (still) continue;
      this.tint(id, false);
      this.tinted.delete(id);
    }
    for (const s of this.sites) if (s) this.targets(s);
  }

  private tint(id: number, on: boolean): void {
    for (const v of this.tiles.views()) {
      const i = v.indexOf(id);
      if (i >= 0) v.setFlag(i, FLAG_DAMAGE, on);
    }
  }

  /** Particle bases of a site: flames over its roof (the fire breaks through it), smoke above. */
  private place(s: Site): void {
    const r = s.half * 0.7;
    const facade = s.ring.length >= 6 ? this.placeFacade(s) : 0;
    for (let k = facade; k < FLAME_PER; k++) {
      const i = s.slot * FLAME_PER + k;
      this.level[i] = facade ? -1 : 0;
      const seed = fract(Math.sin((s.id % 9973) * 12.9898 + k * 78.233) * 43758.5453);
      const a = seed * Math.PI * 2;
      const B = this.flames.base;
      const rr = r * Math.sqrt(fract(seed * 17.3));
      B[i * 4] = s.x + Math.cos(a) * rr;
      B[i * 4 + 1] = s.y + s.height * (0.85 + 0.15 * fract(seed * 3.7)) + 1;
      B[i * 4 + 2] = s.z + Math.sin(a) * rr;
      B[i * 4 + 3] = seed;
      this.flames.param[i * 4] = 4 + 3 * fract(seed * 5.3);
      this.flames.param[i * 4 + 1] = 4 + 5 * fract(seed * 9.1);
    }
    for (let k = 0; k < SMOKE_PER; k++) {
      const i = s.slot * SMOKE_PER + k;
      const seed = fract(Math.sin((s.id % 9973) * 4.1414 + k * 31.77) * 24634.6345);
      const a = seed * Math.PI * 2;
      const B = this.smoke.base;
      B[i * 4] = s.x + Math.cos(a) * r * 0.5;
      B[i * 4 + 1] = s.y + s.height + 1;
      B[i * 4 + 2] = s.z + Math.sin(a) * r * 0.5;
      B[i * 4 + 3] = seed;
      this.smoke.param[i * 4] = 8 + 6 * fract(seed * 2.9);
      this.smoke.param[i * 4 + 1] = 30 + 25 * fract(seed * 6.1);
    }
    this.flames.baseAttr.needsUpdate = this.smoke.baseAttr.needsUpdate = true;
    this.targets(s);
  }

  /**
   * Facade flames of a site: FACADE_PER spots spread round the outline at window rows, 0.4 m out of the
   * wall, the lower rows first in slot order. Returns how many.
   */
  private placeFacade(s: Site): number {
    const r = s.ring;
    const n = r.length >> 1;
    let per = 0;
    for (let i = 0; i < n; i++)
      per += Math.hypot(r[2 * ((i + 1) % n)]! - r[2 * i]!, r[2 * ((i + 1) % n) + 1]! - r[2 * i + 1]!);
    const rows = Math.max(1, Math.floor((s.height - 1) / STOREY_M));
    for (let k = 0; k < FACADE_PER; k++) {
      const i = s.slot * FLAME_PER + k;
      const seed = fract(Math.sin((s.id % 9973) * 12.9898 + k * 78.233) * 43758.5453);
      // the origin floor first, then round the walls and up (a fire spreads along a floor and upwards)
      const row = Math.min(rows - 1, Math.floor((k / FACADE_PER) * rows * 0.999));
      let at = fract(seed + k * 0.618) * per;
      let px = r[0]!;
      let pz = r[1]!;
      for (let e = 0; e < n; e++) {
        const ax = r[2 * e]!;
        const az = r[2 * e + 1]!;
        const ex = r[2 * ((e + 1) % n)]! - ax;
        const ez = r[2 * ((e + 1) % n) + 1]! - az;
        const len = Math.hypot(ex, ez);
        if (at <= len && len > 0) {
          // 0.4 m out of the wall, away from the building's centre
          const nx = -ez / len;
          const nz = ex / len;
          const out = (ax + ex * (at / len) - s.x) * nx + (az + ez * (at / len) - s.z) * nz > 0 ? 0.4 : -0.4;
          px = ax + ex * (at / len) + nx * out;
          pz = az + ez * (at / len) + nz * out;
          break;
        }
        at -= len;
      }
      const B = this.flames.base;
      B[i * 4] = px;
      B[i * 4 + 1] = s.y + 1.4 + row * STOREY_M;
      B[i * 4 + 2] = pz;
      B[i * 4 + 3] = seed;
      // window tongues: smaller, licking up about a storey
      this.flames.param[i * 4] = 3 + 2 * fract(seed * 5.3);
      this.flames.param[i * 4 + 1] = 3.5 + 3.5 * fract(seed * 9.1);
      this.level[i] = (row + 0.5) / rows;
    }
    return FACADE_PER;
  }

  /**
   * Intensity targets: a roof-only site shows slot k when heat × count passes k; with an outline the
   * window flames light from the lowest row up as the heat grows, the roof ones past ROOF_HEAT.
   */
  private targets(s: Site): void {
    const ok = !Number.isNaN(s.y) && s.live;
    for (let k = 0; k < FLAME_PER; k++) {
      const i = s.slot * FLAME_PER + k;
      const lv = this.level[i]!;
      const on =
        lv > 0
          ? clamp01((s.heat * 1.25 - lv) * 6)
          : lv < 0
            ? clamp01((s.heat - ROOF_HEAT) * 4)
            : clamp01(s.heat * FLAME_PER * 1.15 - k);
      this.flames.target[i] = ok ? on * (0.55 + 0.45 * s.heat) : 0;
    }
    for (let k = 0; k < SMOKE_PER; k++)
      this.smoke.target[s.slot * SMOKE_PER + k] = ok ? clamp01(s.smoke * SMOKE_PER * 1.1 - k) * s.smoke : 0;
  }

  /** Eases a site's particles; true while any is still visible. */
  private ease(p: Pool, i0: number, n: number, k: number): boolean {
    let any = false;
    for (let i = i0; i < i0 + n; i++) {
      const c = p.cur[i]! + (p.target[i]! - p.cur[i]!) * k;
      p.cur[i] = c < 0.005 && p.target[i] === 0 ? 0 : c;
      p.param[i * 4 + 2] = p.cur[i]!;
      if (p.cur[i]! > 0 || p.target[i]! > 0) any = true;
    }
    return any;
  }

  private show(p: Pool, per: number): void {
    let last = -1;
    for (let i = 0; i < MAX_SITES; i++) if (this.sites[i]) last = i;
    p.mesh.count = (last + 1) * per;
    p.mesh.visible = p.mesh.count > 0;
    p.paramAttr.needsUpdate = true;
  }

  dispose(): void {
    for (const p of [this.flames, this.smoke]) {
      p.mesh.removeFromParent();
      p.mesh.geometry.dispose();
      (p.mesh.material as THREE.Material).dispose();
    }
  }
}

function fract(v: number): number {
  return v - Math.floor(v);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
