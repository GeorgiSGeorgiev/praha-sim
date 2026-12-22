// The floodwater's surface (flood-layer.ts). The model has 5 m cells; drawn as they are the water's edge was a
// staircase (user 2026-12-22: "too pixelated"). So the quads only carry the surface's height, and the edge
// comes from a texture of the depth over the grid (negative on dry ground), smoothed by a cubic B-spline:
// where it crosses zero, the water ends. Along a barrier that holds the depth is replaced by the distance to
// its line, so the water ends at the panels. A step of the discharge fades from the old depths to the new.
//
// The quads are runs of cells in a row (same chainage station): a few thousand long ones instead of 200k 5 m
// ones, which drew as tiny triangles from afar (+11 ms a frame on the UHD 630 at Q100). One draw.
import * as THREE from 'three';
import { NEVER_Q, wseAt, type FloodData } from '../../sim/data/flood';
import type { FloodSections } from '../../sim/data/flood-sections';

/** Runs allocated at first (the buffers grow when a flood needs more). */
const START_RUNS = 8192;
/** The texture's depths: a byte is 1.6 cm, from LOW_M up. */
const LOW_M = -1;
const SPAN_M = 4;
/** Dry ground that no flood reaches, and ground behind a barrier far from its line (m, as a depth). */
const DRY_M = -0.4;
/** Near a barrier's line the depth is this much a metre away from it, within BAR_M. */
const BAR_SLOPE = 0.2;
const BAR_M = 14;
/** The old depths fade into the new over about this long (s). */
const MIX_S = 0.7;

const byte = (m: number): number => Math.round(Math.min(Math.max((m - LOW_M) / SPAN_M, 0), 1) * 255);
const ZERO = byte(0);

/** A grid texture smoothed by a cubic B-spline (four linear taps): `gridAt(tex, xz)`. */
export const GRID_GLSL = /* glsl */ `
uniform vec4 uGrid; // west edge x, north edge z, cell (m), 0
uniform vec2 uGridN;
vec4 gridAt(sampler2D tex, vec2 xz) {
  vec2 p = (xz - uGrid.xy) / uGrid.z - 0.5;
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 s0 = w0 + w1;
  vec2 s1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / s0) / uGridN;
  vec2 b = (i + 1.5 + w3 / s1) / uGridN;
  return (texture2D(tex, a) * s0.x + texture2D(tex, vec2(b.x, a.y)) * s1.x) * s0.y
    + (texture2D(tex, vec2(a.x, b.y)) * s0.x + texture2D(tex, b) * s1.x) * s1.y;
}
`;

export function gridUniforms(d: FloodData): Record<string, THREE.IUniform> {
  return {
    uGrid: { value: new THREE.Vector4(d.x0, d.z0, d.cell, 0) },
    uGridN: { value: new THREE.Vector2(d.nx, d.nz) },
  };
}

export function gridTexture(data: Uint8Array<ArrayBuffer>, d: FloodData, channels: 1 | 2): THREE.DataTexture {
  const t = new THREE.DataTexture(data, d.nx, d.nz, channels === 1 ? THREE.RedFormat : THREE.RGFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const VERT = /* glsl */ `
attribute vec4 aRun;
varying vec2 vXz;
#include <fog_pars_vertex>
void main() {
  // aRun: west edge x, centre z, length (m), water surface y
  vec3 p = vec3(aRun.x + position.x * aRun.z, aRun.w, aRun.y + position.z);
  vXz = p.xz;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uAlpha;
uniform float uTime;
uniform float uMix;
uniform sampler2D uDepth;
varying vec2 vXz;
#include <fog_pars_fragment>
${GRID_GLSL}
void main() {
  vec2 pc = gridAt(uDepth, vXz).rg; // before and now
  float depth = mix(pc.x, pc.y, uMix) * ${SPAN_M.toFixed(1)} + ${LOW_M.toFixed(1)};
  float edge = smoothstep(0.0, max(0.05, fwidth(depth)), depth);
  if (edge < 0.004) discard;
  float a = smoothstep(0.0, 0.8, depth) * 0.6 + 0.3;
  // silty floodwater, browner where shallow; a slow ripple so it reads as moving water
  vec3 c = mix(vec3(0.46, 0.40, 0.29), vec3(0.27, 0.25, 0.19), smoothstep(0.0, 2.5, depth));
  // (a sum of waves at odd angles: a product of two sines drew a chequerboard)
  float r = sin(vXz.x * 0.11 + vXz.y * 0.05 + uTime * 0.6) + sin(vXz.y * 0.13 - vXz.x * 0.04 - uTime * 0.5)
    + 0.5 * sin((vXz.x + vXz.y) * 0.31 + uTime * 1.1);
  c += 0.012 * r;
  gl_FragColor = vec4(c, a * edge * uAlpha);
  #include <fog_fragment>
}`;

/** Per cell: the nearest barrier line within BAR_M: its distance (m), section (−1: fixed) and crest. */
export function nearBarrier(
  d: FloodData,
  sec: FloodSections,
): { dist: Float32Array; line: Int16Array; secOf: (line: number) => number } {
  const N = d.nx * d.nz;
  const at = new Int32Array(N).fill(-1);
  for (let i = 0; i < d.index.length; i++) at[d.index[i]!] = i;
  const dist = new Float32Array(d.index.length).fill(Infinity);
  const line = new Int16Array(d.index.length).fill(-1);
  for (let b = 0; b + 1 < d.barStart.length; b++)
    for (let v = d.barStart[b]!; v + 1 < d.barStart[b + 1]!; v++) {
      const ax = d.barX[v]!;
      const az = d.barZ[v]!;
      const ex = d.barX[v + 1]! - ax;
      const ez = d.barZ[v + 1]! - az;
      const ll = ex * ex + ez * ez || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, ax + ex) - BAR_M - d.x0) / d.cell));
      const i1 = Math.min(d.nx - 1, Math.floor((Math.max(ax, ax + ex) + BAR_M - d.x0) / d.cell));
      const j0 = Math.max(0, Math.floor((Math.min(az, az + ez) - BAR_M - d.z0) / d.cell));
      const j1 = Math.min(d.nz - 1, Math.floor((Math.max(az, az + ez) + BAR_M - d.z0) / d.cell));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const c = at[j * d.nx + i]!;
          if (c < 0) continue;
          const px = d.x0 + (i + 0.5) * d.cell - ax;
          const pz = d.z0 + (j + 0.5) * d.cell - az;
          const u = Math.min(Math.max((px * ex + pz * ez) / ll, 0), 1);
          const m = Math.hypot(px - u * ex, pz - u * ez);
          if (m < dist[c]! && m <= BAR_M) {
            dist[c] = m;
            line[c] = b;
          }
        }
    }
  return { dist, line, secOf: (b) => (d.barMobile[b] ? sec.ofLine[b]! : -1) };
}

export class FloodWater {
  private mesh: THREE.InstancedMesh;
  private runA = new Float32Array(START_RUNS * 4);
  /** Water surface per chainage station at the current discharge (m). */
  private readonly wse: Float32Array;
  /** Grid cells that can get wet and their neighbours, row-major, and the station of each. */
  private readonly order: Uint32Array;
  private readonly chain: Uint16Array;
  /** Depth bytes over the grid: before and now, interleaved. */
  private readonly depth: Uint8Array<ArrayBuffer>;
  private readonly tex: THREE.DataTexture;
  private readonly bar: ReturnType<typeof nearBarrier>;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private any = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly d: FloodData,
    private readonly sec: FloodSections,
    /** Water stands on cell i. */
    private readonly reach: (i: number) => void,
  ) {
    const N = d.nx * d.nz;
    this.wse = new Float32Array(d.chainX.length);
    this.bar = nearBarrier(d, sec);
    this.depth = new Uint8Array(2 * N).fill(byte(DRY_M));
    this.tex = gridTexture(this.depth, d, 2);
    const chain = new Uint16Array(N).fill(NEVER_Q);
    for (let i = 0; i < d.index.length; i++) chain[d.index[i]!] = d.chain[i]!;
    // a rim one cell wide around them: the smoothed edge reaches into it
    const near = new Uint16Array(chain);
    for (let i = 0; i < d.index.length; i++) {
      const g = d.index[i]!;
      const ix = g % d.nx;
      for (let dz = -d.nx; dz <= d.nx; dz += d.nx)
        for (let dx = -1; dx <= 1; dx++) {
          const n = g + dz + dx;
          if (ix + dx < 0 || ix + dx >= d.nx || n < 0 || n >= N) continue;
          if (near[n] === NEVER_Q) near[n] = d.chain[i]!;
        }
    }
    this.chain = near;
    let c = 0;
    for (let g = 0; g < N; g++) if (near[g] !== NEVER_Q) c++;
    this.order = new Uint32Array(c);
    c = 0;
    for (let g = 0; g < N; g++) if (near[g] !== NEVER_Q) this.order[c++] = g;

    const geo = new THREE.PlaneGeometry(1, d.cell);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0.5, 0, 0);
    this.uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...gridUniforms(d),
      uDepth: { value: this.tex },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
      uMix: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.mesh = this.make(geo, mat, START_RUNS);
  }

  /** Shows the water with this strength (0: gone). */
  update(now: number, dt: number, alpha: number): void {
    const u = this.uniforms;
    u.uAlpha!.value = alpha;
    u.uTime!.value = now / 1000;
    u.uMix!.value = Math.min(1, (u.uMix!.value as number) + dt / MIX_S);
    this.mesh.visible = alpha > 0.001;
    if (alpha <= 0.001) this.any = false;
  }

  /** The water at discharge q behind the barrier sections that stand (bits), or all of them. */
  set(q: number, secUp: number, allUp: boolean): void {
    const d = this.d;
    const D = this.depth;
    const { dist, line, secOf } = this.bar;
    const ofCell = this.sec.ofCell;
    const m = this.uniforms.uMix!.value as number;
    for (let c = 0; c < this.wse.length; c++) this.wse[c] = wseAt(d, c, q);
    for (let i = 0; i < d.index.length; i++) {
      const o = 2 * d.index[i]!;
      const s = ofCell[i]!;
      const kept = s >= 0 ? (secUp & (1 << s)) !== 0 : allUp;
      const wq = kept ? d.wetQBar[i]! : d.wetQ[i]!;
      const surface = this.wse[d.chain[i]!]!;
      let v = surface - d.ground[i]!;
      const wet = wq !== NEVER_Q && wq <= q;
      if (wet && v > 0) this.reach(i);
      else if (!wet && v > DRY_M) v = DRY_M;
      const b = line[i]!;
      if (b >= 0 && d.barTop[b]! > surface) {
        const bs = secOf(b);
        if (bs < 0 || secUp & (1 << bs)) {
          const k = dist[i]! * BAR_SLOPE;
          v = wet ? Math.min(v, k) : surface > d.ground[i]! ? -k : v;
        }
      }
      const y = byte(v);
      D[o] = this.any ? Math.round(D[o]! + (D[o + 1]! - D[o]!) * m) : y;
      D[o + 1] = y;
    }
    this.uniforms.uMix!.value = this.any ? 0 : 1;
    this.any = true;
    this.tex.needsUpdate = true;
    this.runs();
  }

  /** Quads over every cell that is wet, was, or has such a neighbour. */
  private runs(): void {
    const { d, depth: D, order, chain } = this;
    const { nx, cell } = d;
    const N = nx * d.nz;
    const wet = (g: number): boolean => g >= 0 && g < N && (D[2 * g]! > ZERO || D[2 * g + 1]! > ZERO);
    const column = (g: number): boolean => wet(g - nx) || wet(g) || wet(g + nx);
    let n = 0;
    let last = -2;
    let rChain = -1;
    for (let k = 0; k < order.length; k++) {
      const g = order[k]!;
      if (!column(g) && !column(g - 1) && !column(g + 1)) continue;
      const ix = g % nx;
      if (g === last + 1 && ix !== 0 && chain[g] === rChain) this.runA[4 * (n - 1) + 2]! += cell;
      else {
        if (4 * n >= this.runA.length) this.grow();
        rChain = chain[g]!;
        this.runA[4 * n] = d.x0 + ix * cell;
        this.runA[4 * n + 1] = d.z0 + ((g - ix) / nx + 0.5) * cell;
        this.runA[4 * n + 2] = cell;
        this.runA[4 * n + 3] = this.wse[rChain]!;
        n++;
      }
      last = g;
    }
    this.mesh.count = n;
    this.mesh.geometry.getAttribute('aRun').needsUpdate = true;
  }

  /** An instanced mesh of `cap` runs (its buffers are reused until a flood needs more). */
  private make(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number): THREE.InstancedMesh {
    geo.setAttribute('aRun', new THREE.InstancedBufferAttribute(this.runA, 4));
    const water = new THREE.InstancedMesh(geo, mat, cap);
    water.name = 'fx-flood';
    water.frustumCulled = false;
    water.visible = false;
    water.count = 0;
    water.renderOrder = 1;
    this.scene.add(water);
    return water;
  }

  /** Doubles the run buffer (a new mesh: instanced buffers cannot be resized in place). */
  private grow(): void {
    const old = this.mesh;
    const runA = new Float32Array(this.runA.length * 2);
    runA.set(this.runA);
    this.runA = runA;
    this.scene.remove(old);
    const geo = old.geometry.clone();
    old.dispose();
    old.geometry.dispose();
    this.mesh = this.make(geo, old.material as THREE.Material, runA.length / 4);
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tex.dispose();
  }
}
