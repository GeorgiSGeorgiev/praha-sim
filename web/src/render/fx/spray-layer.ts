// Water jets at a fire (M6b Part 4b, user decision A): each working pumper-tanker sprays from the monitor
// on its roof, the ladder truck from the top of its raised ladder, an arc of droplets onto the burning
// building's facade nearest it. The worker names the jets (the fire event's `jets`: unit slot, kind,
// building item) and the outlines (`shape`); the aim point sweeps slowly along that facade and the
// droplets turn to mist and steam where they hit. One instanced mesh (one draw while anything sprays);
// the flight of a droplet (a parabola) runs in the vertex shader, the CPU writes the ends of each jet
// every frame and eases its strength, so jets fade in and out (blend-detail rule).
import * as THREE from 'three';
import { KIND } from '../../sim/kinds';
import { EVENT, FIRE_ITEM, type SimEvent } from '../../sim/protocol';
import type { SimClient } from '../agents/sim-client';
import type { TileManager } from '../tiles/tile-manager';

/** Jets drawn at once and droplets per jet: ≤ 10 × 48 = 480 particles. */
export const MAX_JETS = 10;
const DROPS = 48;
const CAP = MAX_JETS * DROPS;
export const CREW_STRIDE = 8;
/** Strength eases towards its target at this rate (1/s). */
const EASE = 1.5;
/** The monitor on a pumper's roof (m over the ground), and the reach of a jet (m; estimate). */
const MONITOR_M = 3.4;
const REACH_M = 40;
/** A ladder works this far below the building's top, at most this high (m; an AZ 30 class ladder). */
const LADDER_BELOW_M = 3;
const LADDER_MAX_M = 30;
/** The aim sweeps this share of the facade's length, back and forth over this many seconds. */
const SWEEP = 0.35;
const SWEEP_S = 14;

const VERT = /* glsl */ `
attribute vec4 aFrom;
attribute vec4 aTo;
uniform float uTime;
varying float vA;
varying float vT;
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  float seed = aFrom.w;
  float t = fract(uTime * mix(0.55, 0.75, fract(seed * 13.7)) + seed);
  vec3 a = aFrom.xyz;
  vec3 b = aTo.xyz;
  float len = distance(a.xz, b.xz);
  vec3 p = mix(a, b, t);
  // a jet rises and falls (more for a long throw); droplets scatter a little sideways
  p.y += (1.5 + 0.12 * len) * 4.0 * t * (1.0 - t);
  float spread = 0.08 + 0.6 * t * t;
  p.x += (fract(seed * 91.3) - 0.5) * spread * 2.0;
  p.z += (fract(seed * 47.9) - 0.5) * spread * 2.0;
  p.y += (fract(seed * 23.1) - 0.5) * spread;
  // the last stretch is mist and steam: bigger, slower to fade
  float mist = smoothstep(0.82, 1.0, t);
  // drawn larger than real droplets (a jet reads as a stream from 100 m), mist puffs where it hits
  float size = mix(0.7, 0.45, t) + mist * 3.0;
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

interface Jet {
  /** Unit slot and kind; building item's centre, height and outline (x, z pairs, or empty). */
  slot: number;
  kind: number;
  bx: number;
  bz: number;
  height: number;
  ring: number[];
  /** Eased and target strength. */
  cur: number;
  target: number;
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
  private readonly aim = new Float64Array(3);
  /**
   * Per drawn jet this frame, for the crews (fire-crews.ts): unit x, y, z, aim x, z, strength, kind,
   * unit heading; `crewN` of them.
   */
  readonly crew = new Float32Array(MAX_JETS * CREW_STRIDE);
  crewN = 0;

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly sim: SimClient,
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
    for (let i = 0; i < CAP; i++) this.from[i * 4 + 3] = fract(Math.sin(i * 12.9898) * 43758.5453);
    scene.add(this.mesh);
  }

  update(now: number, dt: number, events: readonly SimEvent[], rev: number): void {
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
        for (let i = j * DROPS; i < (j + 1) * DROPS; i++) this.to[i * 4 + 3] = 0;
        continue;
      }
      last = j;
      this.write(j, jet, t);
    }
    this.mesh.count = (last + 1) * DROPS;
    this.mesh.visible = last >= 0;
    if (last >= 0) this.fromAttr.needsUpdate = this.toAttr.needsUpdate = true;
  }

  /** The fires' jets: kept by unit slot, new ones take a free place, the others fade out. */
  private apply(events: readonly SimEvent[]): void {
    for (const jet of this.jets) if (jet) jet.target = 0;
    for (const e of events) {
      if (e.kind !== EVENT.fire || !e.jets) continue;
      const rings = outlines(e);
      const it = e.items;
      for (let q = 0; q + 3 <= e.jets.length; q += 3) {
        const slot = e.jets[q]!;
        const item = e.jets[q + 2]!;
        if ((item + 1) * FIRE_ITEM > it.length) continue;
        let jet = this.jets.find((x) => x?.slot === slot) ?? null;
        if (!jet) {
          const free = this.jets.indexOf(null);
          if (free < 0) continue;
          jet = { slot, kind: 0, bx: 0, bz: 0, height: 0, ring: [], cur: 0, target: 0 };
          this.jets[free] = jet;
        }
        const o = item * FIRE_ITEM;
        jet.kind = e.jets[q + 1]!;
        jet.bx = it[o + 4]!;
        jet.bz = it[o + 5]!;
        jet.height = it[o + 3]! || 12;
        jet.ring = rings[item] ?? [];
        // stronger on a hotter fire (the crews open up the nozzles)
        jet.target = 0.7 + 0.3 * Math.min(1, it[o + 1]! * 2);
      }
    }
  }

  /** Droplet ends of jet j: from the nozzle to a point sweeping along the facade facing the unit. */
  private write(j: number, jet: Jet, t: number): void {
    const p = this.sim.pos;
    const o = jet.slot * 4;
    const ux = p[o]!;
    const uz = p[o + 2]!;
    const uy = p[o + 1]! || this.tiles.heightAt(ux, uz);
    if (Number.isNaN(uy)) return;
    const ladder = jet.kind === KIND.ladder;
    nearestOnRing(
      jet.ring,
      jet.bx,
      jet.bz,
      ux,
      uz,
      Math.sin((t / SWEEP_S) * Math.PI * 2 + j * 1.7) * SWEEP,
      this.aim,
    );
    let ax = this.aim[0]!;
    let az = this.aim[1]!;
    // out of reach: aim at the nearest point the jet reaches
    const dx = ax - ux;
    const dz = az - uz;
    const dist = Math.hypot(dx, dz);
    if (dist > REACH_M) {
      ax = ux + (dx / dist) * REACH_M;
      az = uz + (dz / dist) * REACH_M;
    }
    let nx: number;
    let ny: number;
    let nz: number;
    let ty: number;
    if (ladder) {
      // the ladder leans towards the building: its top stands a few metres out from the facade
      const top = Math.min(Math.max(jet.height - LADDER_BELOW_M, 8), LADDER_MAX_M);
      const f = dist > 6 ? (dist - 5) / dist : 0;
      nx = ux + dx * f;
      nz = uz + dz * f;
      ny = uy + top;
      ty = ny - 2;
    } else {
      nx = ux;
      nz = uz;
      ny = uy + MONITOR_M;
      ty = uy + Math.min(jet.height * 0.55, 3 + REACH_M * 0.3);
    }
    const c = this.crewN++ * CREW_STRIDE;
    this.crew[c] = ux;
    this.crew[c + 1] = uy;
    this.crew[c + 2] = uz;
    this.crew[c + 3] = ax;
    this.crew[c + 4] = az;
    this.crew[c + 5] = jet.cur;
    this.crew[c + 6] = jet.kind;
    this.crew[c + 7] = p[o + 3]!;
    for (let i = j * DROPS; i < (j + 1) * DROPS; i++) {
      this.from[i * 4] = nx;
      this.from[i * 4 + 1] = ny;
      this.from[i * 4 + 2] = nz;
      this.to[i * 4] = ax;
      this.to[i * 4 + 1] = ty;
      this.to[i * 4 + 2] = az;
      this.to[i * 4 + 3] = jet.cur;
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

/**
 * The point of the outline nearest (ux, uz), moved `shift` × the edge's length along that edge (clamped
 * to it), into out[0], out[1]. Without an outline: the building's centre.
 */
export function nearestOnRing(
  ring: readonly number[],
  cx: number,
  cz: number,
  ux: number,
  uz: number,
  shift: number,
  out: Float64Array,
): void {
  const n = ring.length >> 1;
  out[0] = cx;
  out[1] = cz;
  if (n < 2) return;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const ax = ring[2 * i]!;
    const az = ring[2 * i + 1]!;
    const bx = ring[2 * ((i + 1) % n)]!;
    const bz = ring[2 * ((i + 1) % n) + 1]!;
    const ex = bx - ax;
    const ez = bz - az;
    const l2 = ex * ex + ez * ez;
    if (l2 < 1e-6) continue;
    const f = Math.min(Math.max(((ux - ax) * ex + (uz - az) * ez) / l2, 0), 1);
    const px = ax + ex * f;
    const pz = az + ez * f;
    const d = (px - ux) ** 2 + (pz - uz) ** 2;
    if (d < best) {
      best = d;
      const g = Math.min(Math.max(f + shift, 0.05), 0.95);
      out[0] = ax + ex * g;
      out[1] = az + ez * g;
    }
  }
}

function fract(v: number): number {
  return v - Math.floor(v);
}
