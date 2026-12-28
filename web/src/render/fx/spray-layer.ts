// Water jets at a fire (M6b Part 4b, user decision A): each working pumper-tanker sprays from the monitor
// on its roof, the ladder truck from the top of its raised ladder (ladder-layer.ts), an arc of droplets onto the burning
// building's facade nearest it. The worker names the jets (the fire event's `jets`: unit slot, kind,
// building item) and the stretch of facade each reaches; there it plays on one burning window after the
// other (fire-layer.ts), or sweeps along the wall or roof as drawn (user 2026-12-22: "water still doesn't
// connect in all cases with the building"); the droplets turn to mist and steam where they hit. One instanced mesh (one draw while anything sprays);
// the flight of a droplet (a parabola) runs in the vertex shader, the CPU writes the ends of each jet
// every frame and eases its strength, so jets fade in and out (blend-detail rule).
import * as THREE from 'three';
import { KIND } from '../../sim/kinds';
import { MONITOR_M, NOZZLE_M } from '../../sim/events/fire-aim';
import { EVENT, FIRE_ITEM, JET_MONITOR, JET_ROW, type SimEvent } from '../../sim/protocol';
import type { SimClient } from '../agents/sim-client';
import type { TileManager } from '../tiles/tile-manager';
import { ROAD_LIFT } from '../surface';
import type { FireLayer } from './fire-layer';
import { jetEnds, jetLands, type JetAim } from './spray-aim';
import type { LadderLayer } from './ladder-layer';

/**
 * Jets drawn at once and droplets per jet: 10 from the engines' roofs or the ladders, 10 from the hoses of
 * their crews, ≤ 20 × 48 = 960 particles.
 */
export const MAX_JETS = 10;
const DROPS = 48;
const HOSES = MAX_JETS * DROPS;
const CAP = 2 * HOSES;
export const CREW_STRIDE = 12;
/** They walk out from the engine at this pace (m/s), then open the nozzle. */
const WALK_MPS = 1.5;
/** The pump panel: beside the engine's middle (m). */
export const PANEL_M = 1.7;
/** Strength eases towards its target at this rate (1/s). */
const EASE = 1.5;
/** Windows this high at most are sprayed from the monitor, and by hand (m). */
const MONITOR_TOP_M = 22;
const HOSE_TOP_M = 8;

const VERT = /* glsl */ `
attribute vec4 aFrom;
attribute vec4 aTo;
uniform float uTime;
varying float vA;
varying float vT;
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  float seed = fract(aFrom.w);
  float hose = step(1.0, aFrom.w) * (1.0 - step(2.0, aFrom.w));
  float ladder = step(2.0, aFrom.w);
  float t = fract(uTime * mix(0.55, 0.75, fract(seed * 13.7)) + seed);
  vec3 a = aFrom.xyz;
  vec3 b = aTo.xyz;
  float len = distance(a.xz, b.xz);
  vec3 p = mix(a, b, t);
  // a jet rises and falls (more for a long throw); droplets scatter a little sideways
  p.y += mix(1.5 + 0.12 * len, 0.3 + 0.04 * len, max(hose, ladder)) * 4.0 * t * (1.0 - t);
  float spread = 0.08 + 0.6 * t * t;
  p.x += (fract(seed * 91.3) - 0.5) * spread * 2.0;
  p.z += (fract(seed * 47.9) - 0.5) * spread * 2.0;
  p.y += (fract(seed * 23.1) - 0.5) * spread;
  // the last stretch is mist and steam: bigger, slower to fade
  float mist = smoothstep(0.82, 1.0, t);
  // drawn larger than real droplets (a jet reads as a stream from 100 m), mist puffs where it hits
  float size = mix(mix(0.7, 0.45, t), 0.32, hose) + mist * mix(3.0, 1.8, hose);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  mvPosition.xy += position.xy * size;
  gl_Position = projectionMatrix * mvPosition;
  vUv = uv;
  vT = t;
  vA = aTo.w * smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.92, 1.0, t));
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
varying float vA;
varying float vT;
varying vec2 vUv;
#include <fog_pars_fragment>
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float mist = smoothstep(0.82, 1.0, vT);
  float a = (1.0 - smoothstep(mix(0.5, 0.1, mist), 1.0, d)) * vA * mix(0.85, 0.35, mist);
  if (a < 0.01) discard;
  vec3 c = mix(vec3(0.78, 0.86, 0.95), vec3(0.92, 0.93, 0.94), mist);
  gl_FragColor = vec4(c, a);
  #include <fog_fragment>
}`;

interface Jet extends JetAim {
  /** Unit slot and kind, the building's height, its water (JET_MONITOR | JET_HOSE). */
  slot: number;
  kind: number;
  water: number;
  /** Eased and target strength. */
  cur: number;
  target: number;
  /** Monitor strength, eased. */
  mon: number;
  /** Metres its hose crew has walked out, and the crew's place (NaN: none). */
  out: number;
  hx: number;
  hz: number;
  /** Hose water strength, eased. */
  hose: number;
}

export class SprayLayer {
  private readonly time = { value: 0 };
  private readonly mesh: THREE.InstancedMesh;
  private readonly from = new Float32Array(CAP * 4);
  private readonly to = new Float32Array(CAP * 4);
  private readonly fromAttr: THREE.InstancedBufferAttribute;
  private readonly toAttr: THREE.InstancedBufferAttribute;
  private readonly jets: (Jet | null)[] = new Array<Jet | null>(MAX_JETS).fill(null);
  private rev = -1;
  /**
   * Per drawn jet this frame, for the crews (fire-crews.ts): unit x, y, z, aim x, z, strength, kind,
   * unit heading, the hose crew's x, z now, whether they still walk, how much water comes; `crewN` of them.
   */
  readonly crew = new Float32Array(MAX_JETS * CREW_STRIDE);
  crewN = 0;

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly sim: SimClient,
    private readonly ladders: LadderLayer,
    private readonly fire: FireLayer,
  ) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.fromAttr = new THREE.InstancedBufferAttribute(this.from, 4);
    this.toAttr = new THREE.InstancedBufferAttribute(this.to, 4);
    this.fromAttr.setUsage(THREE.DynamicDrawUsage);
    this.toAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFrom', this.fromAttr);
    geo.setAttribute('aTo', this.toAttr);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    mat.uniforms.uTime = this.time;
    this.mesh = new THREE.InstancedMesh(geo, mat, CAP);
    this.mesh.name = 'fx-spray';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    for (let i = 0; i < CAP; i++)
      this.from[i * 4 + 3] = fract(Math.sin(i * 12.9898) * 43758.5453) * 0.999 + (i >= HOSES ? 1 : 0);
    scene.add(this.mesh);
  }

  /** `pace`: seconds the crews live through this frame (more at higher speeds). */
  update(now: number, dt: number, pace: number, events: readonly SimEvent[], rev: number): void {
    if (rev !== this.rev) {
      this.rev = rev;
      this.apply(events);
    }
    let last = -1;
    this.crewN = 0;
    const k = 1 - Math.exp(-EASE * dt);
    const t = now / 1000;
    this.time.value = t % 3600;
    for (let j = 0; j < MAX_JETS; j++) {
      const jet = this.jets[j];
      if (!jet) continue;
      // the unit gone from its slot (or another agent there): the jet stops
      if (jet.slot >= this.sim.n || !this.sim.id[jet.slot] || !isFireKind(this.sim.kind[jet.slot]!))
        jet.target = 0;
      jet.cur += (jet.target - jet.cur) * k;
      if (jet.cur < 0.01 && jet.target === 0) {
        this.jets[j] = null;
        for (let i = j * DROPS; i < (j + 1) * DROPS; i++)
          this.to[i * 4 + 3] = this.to[(HOSES + i) * 4 + 3] = 0;
        continue;
      }
      last = j;
      this.write(j, jet, t, dt, pace);
    }
    this.mesh.count = last >= 0 ? HOSES + (last + 1) * DROPS : 0;
    this.mesh.visible = last >= 0;
    if (last >= 0) this.fromAttr.needsUpdate = this.toAttr.needsUpdate = true;
  }

  /** The fires' jets: kept by unit slot, new ones take a free place, the others fade out. */
  private apply(events: readonly SimEvent[]): void {
    for (const jet of this.jets) if (jet) jet.target = 0;
    for (const e of events) {
      if (e.kind !== EVENT.fire || !e.jets) continue;
      const it = e.items;
      for (let q = 0; q + JET_ROW <= e.jets.length; q += JET_ROW) {
        if (!e.jets[q + 3]) continue; // on site, not spraying
        const slot = e.jets[q]!;
        const item: number = e.jets[q + 2]!;
        if ((item + 1) * FIRE_ITEM > it.length) continue;
        let jet = this.jets.find((x) => x?.slot === slot) ?? null;
        if (!jet) {
          const free = this.jets.indexOf(null);
          if (free < 0) continue;
          jet = {
            slot,
            kind: 0,
            id: -1,
            height: 0,
            water: 0,
            aim: new Float64Array(4),
            ends: new Float64Array(12),
            known: false,
            hit: new Float64Array(6).fill(NaN),
            cur: 0,
            mon: 0,
            target: 0,
            out: 0,
            hx: NaN,
            hz: NaN,
            hose: 0,
          };
          this.jets[free] = jet;
        }
        const o = item * FIRE_ITEM;
        jet.kind = e.jets[q + 1]!;
        jet.height = it[o + 3]! || 12;
        jet.water = e.jets[q + 3]!;
        if (jet.id !== it[o]!) jet.known = false;
        jet.id = it[o]!;
        for (let v = 0; v < 4; v++) {
          if (jet.aim[v] !== e.jets[q + 4 + v]!) jet.known = false;
          jet.aim[v] = e.jets[q + 4 + v]!;
        }
        // (the crew goes where the hose lies clear of the buildings; sent elsewhere it walks out anew)
        const hx = e.jets[q + 8]!;
        const hz = e.jets[q + 9]!;
        if (hx !== jet.hx || hz !== jet.hz) jet.out = 0;
        jet.hx = hx;
        jet.hz = hz;
        // stronger on a hotter fire (the crews open up the nozzles)
        jet.target = 0.7 + 0.3 * Math.min(1, it[o + 1]! * 2);
      }
    }
  }

  /** Droplet ends of jet j: from the nozzle to where its water lands. */
  private write(j: number, jet: Jet, t: number, dt: number, pace: number): void {
    const p = this.sim.pos;
    const o = jet.slot * 4;
    const ux = p[o]!;
    const uz = p[o + 2]!;
    const uy = p[o + 1]! || this.tiles.heightAt(ux, uz) + ROAD_LIFT;
    if (Number.isNaN(uy)) return;
    const ladder = jet.kind === KIND.ladder;
    jet.mon += ((jet.water & JET_MONITOR ? 1 : 0) - jet.mon) * (1 - Math.exp(-EASE * dt));
    let nx: number;
    let ny: number;
    let nz: number;
    let on = jet.cur * jet.mon;
    if (ladder) {
      // from the top of the raised ladder (ladder-layer.ts); nothing before it is up
      const L = this.ladders.of(jet.slot);
      if (!L?.up) {
        on = 0;
        jet.known = false;
      } else if (!jet.known) jetEnds(this.tiles, jet, ux, uy, uz, L.tip);
      nx = L ? L.tip[0]! : ux;
      ny = L ? L.tip[1]! : uy + MONITOR_M;
      nz = L ? L.tip[2]! : uz;
      if (jet.known) jetLands(this.fire, j, jet, 0, 0, t, dt, on);
    } else {
      if (!jet.known) jetEnds(this.tiles, jet, ux, uy, uz, null);
      nx = ux;
      nz = uz;
      ny = uy + MONITOR_M;
      jetLands(this.fire, j, jet, 0, MONITOR_TOP_M, t, dt, on);
      jetLands(this.fire, j, jet, 1, HOSE_TOP_M, t, dt, jet.hose);
      this.hose(j, jet, ux, uy, uz, p[o + 3]!, dt, pace);
    }
    const [ax, ty, az] = jet.hit as unknown as [number, number, number];
    if (Number.isNaN(ax)) on = 0;
    const c = this.crewN++ * CREW_STRIDE;
    this.crew[c] = ux;
    this.crew[c + 1] = uy;
    this.crew[c + 2] = uz;
    this.crew[c + 3] = ax;
    this.crew[c + 4] = az;
    this.crew[c + 5] = jet.cur;
    this.crew[c + 6] = jet.kind;
    this.crew[c + 7] = p[o + 3]!;
    this.crew[c + 8] = this.at[0]!;
    this.crew[c + 9] = this.at[1]!;
    this.crew[c + 10] = this.at[2]!;
    this.crew[c + 11] = Math.max(on, Number.isNaN(jet.hit[3]!) ? 0 : Math.min(jet.hose, jet.cur));
    for (let i = j * DROPS; i < (j + 1) * DROPS; i++) {
      this.from[i * 4] = nx;
      this.from[i * 4 + 1] = ny;
      this.from[i * 4 + 2] = nz;
      this.from[i * 4 + 3] = (this.from[i * 4 + 3]! % 1) + (ladder ? 2 : 0);
      this.to[i * 4] = ax;
      this.to[i * 4 + 1] = ty;
      this.to[i * 4 + 2] = az;
      this.to[i * 4 + 3] = on;
    }
  }

  /** The hose crew's place now (x, z) and whether they still walk (1). */
  private readonly at = new Float64Array(3);

  /**
   * The crew's hose: laid out as they walk from the pump panel to their place (which stays put while the
   * aim sweeps), then the nozzle opens and plays on the lower windows.
   */
  private hose(
    j: number,
    jet: Jet,
    ux: number,
    uy: number,
    uz: number,
    h: number,
    dt: number,
    pace: number,
  ): void {
    const ax = jet.hit[3]!;
    const az = jet.hit[5]!;
    if (Number.isNaN(jet.hx)) {
      // no way for a hose here: no crew out, no water from it
      this.at[0] = this.at[1] = NaN;
      jet.hose = 0;
      for (let i = HOSES + j * DROPS; i < HOSES + (j + 1) * DROPS; i++) this.to[i * 4 + 3] = 0;
      return;
    }
    const sx = -Math.sin(h);
    const sz = Math.cos(h);
    const side = sx * (jet.hx - ux) + sz * (jet.hz - uz) >= 0 ? PANEL_M : -PANEL_M;
    const x0 = ux + sx * side;
    const z0 = uz + sz * side;
    const way = Math.hypot(jet.hx - x0, jet.hz - z0) || 1;
    if (jet.target > 0) jet.out = Math.min(way, jet.out + WALK_MPS * pace);
    const g = jet.out / way;
    const x = (this.at[0] = x0 + (jet.hx - x0) * g);
    const z = (this.at[1] = z0 + (jet.hz - z0) * g);
    this.at[2] = jet.out < way ? 1 : 0;
    const open = jet.out >= way && jet.target > 0 ? 1 : 0;
    jet.hose += (open - jet.hose) * (1 - Math.exp(-EASE * dt));
    const hd = Math.atan2(az - z, ax - x);
    for (let i = HOSES + j * DROPS; i < HOSES + (j + 1) * DROPS; i++) {
      this.from[i * 4] = x + Math.cos(hd) * 0.75;
      this.from[i * 4 + 1] = uy + NOZZLE_M;
      this.from[i * 4 + 2] = z + Math.sin(hd) * 0.75;
      this.to[i * 4] = ax;
      this.to[i * 4 + 1] = jet.hit[4]!;
      this.to[i * 4 + 2] = az;
      this.to[i * 4 + 3] = Math.min(jet.hose, jet.cur);
    }
  }

  /** The jets that are to be heard (audio/world.ts). */
  sounds(out: { id: number; x: number; y: number; z: number; tx: number; tz: number; on: number }[]): void {
    for (let j = 0; j < this.crewN; j++) {
      const c = this.crew.subarray(j * CREW_STRIDE);
      if (c[11]! > 0.05 && !Number.isNaN(c[3]!))
        out.push({ id: j, x: c[0]!, y: c[1]! + NOZZLE_M, z: c[2]!, tx: c[3]!, tz: c[4]!, on: c[11]! });
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

function isFireKind(k: number): boolean {
  return k === KIND.fireEngine || k === KIND.ladder || k === KIND.ladderUp;
}

/** The outline of each building item of a fire event (x, z pairs), from its `shape`. */
export function outlines(e: SimEvent): number[][] {
  const out: number[][] = [];
  const s = e.shape;
  if (!s) return out;
  for (let i = 0; i < s.length;) {
    const n = s[i]!;
    out.push(s.slice(i + 1, i + 1 + 2 * n));
    i += 1 + 2 * n;
  }
  return out;
}

function fract(v: number): number {
  return v - Math.floor(v);
}
