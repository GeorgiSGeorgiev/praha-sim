// Zebra crossings on the carriageway (M6b Part 2, user 2026-12-18: "the zebras are not drawn on the
// streets"): every crossing edge of the pedestrian net (peds.bin walkway type 7) is a striped quad on
// the road, so what is drawn is exactly where the simulation lets people cross (a debug view too).
// One instanced draw: a unit quad per crossing segment, its stripes drawn in the fragment shader by the
// distance along the crossing. Heights: a deck crossing keeps its own height, the rest drape on the
// terrain once their tile is in (a few lookups per frame). Fades out with distance (static decal).
import * as THREE from 'three';
import { fetchBinary } from '../../data/decode';
import { decodePeds, PF_SIGNALS } from '../../sim/data/peds';
import type { TileManager } from '../tiles/tile-manager';
import { ROAD_LIFT } from '../surface';

/** Walkway type of a crossing (pipeline 06 / peds.bin). */
const CROSSING = 7;
/** Stripe period and bar share along the crossing (m), the drawn width across it (m). */
const WIDTH_MIN = 2.5;
const WIDTH_MAX = 4;
/** Crossings are not drawn beyond this (m; faded over the last FADE_M). */
const FAR_M = 600;
const FADE_M = 150;
/** A crossing segment whose middle lies this near a parallel one already drawn is not drawn again (m). */
const TWIN_M = 3.5;
/** Height lookups per frame for crossings still waiting for their tile. */
const LOOKUPS = 120;

const VERT = /* glsl */ `
attribute vec4 aSeg;
attribute vec2 aYW;
varying float vU;
varying float vLen;
varying float vV;
varying float vDist;
#include <fog_pars_vertex>
void main() {
  vec2 a = aSeg.xy;
  vec2 b = aSeg.zw;
  vec2 d = b - a;
  float len = max(length(d), 0.01);
  vec2 u = d / len;
  vec2 n = vec2(-u.y, u.x);
  // position.x in [0, 1] along the crossing, position.z in [-0.5, 0.5] across it
  vec2 p = a + u * (position.x * len) + n * (position.z * aYW.y);
  vU = position.x * len;
  vLen = len;
  vV = position.z;
  vec4 mvPosition = modelViewMatrix * vec4(p.x, aYW.x, p.y, 1.0);
  vDist = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uFar;
uniform float uFade;
varying float vU;
varying float vLen;
varying float vV;
varying float vDist;
#include <fog_pars_fragment>
void main() {
  // bars 0.5 m wide every 1 m, none on the last 0.3 m at each kerb
  if (vU < 0.3 || vU > vLen - 0.3) discard;
  float bar = step(0.5, fract(vU));
  // antialias across the bar edges with the screen derivative
  float w = fwidth(vU);
  float f = fract(vU);
  bar = smoothstep(0.5 - w, 0.5 + w, f) * (1.0 - smoothstep(1.0 - w, 1.0, f));
  float a = bar * (1.0 - smoothstep(uFar - uFade, uFar, vDist)) * 0.85;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vec3(0.86, 0.86, 0.82), a);
  #include <fog_fragment>
}`;

export class CrossingsLayer {
  private mesh: THREE.InstancedMesh | null = null;
  private yw = new Float32Array(0);
  private pending: number[] = [];
  private cursor = 0;
  private disposed = false;
  /** Crossings drawn, and the signalled ones among them (tools). */
  count = 0;
  signalled = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
    url: string | undefined,
  ) {
    if (!url) return;
    void fetchBinary(url)
      .then((buf) => {
        if (!this.disposed) this.build(buf);
      })
      .catch((err) => console.warn('crossings not loaded', err));
  }

  private build(buf: ArrayBuffer): void {
    const d = decodePeds(buf);
    const net = d.net;
    const seg: number[] = [];
    const yw: number[] = [];
    for (let e = 0; e < net.edgeFrom.length; e++) {
      if (net.edgeCls[e] !== CROSSING) continue;
      const w = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, d.width[e]!));
      if (d.walkFlags[e]! & PF_SIGNALS) this.signalled++;
      for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]! - 1; v++) {
        // two crossing edges side by side (one per direction or per island) are one zebra
        if (this.twin(seg, e, net.vx[v]!, net.vz[v]!, net.vx[v + 1]!, net.vz[v + 1]!)) continue;
        seg.push(net.vx[v]!, net.vz[v]!, net.vx[v + 1]!, net.vz[v + 1]!);
        const y0 = net.vy[v]!;
        const y1 = net.vy[v + 1]!;
        // a deck crossing has its own height; NaN drapes (looked up once the tile is in)
        yw.push(Number.isNaN(y0) || Number.isNaN(y1) ? NaN : (y0 + y1) / 2 + 0.05, w);
      }
    }
    const n = seg.length / 4;
    this.count = n;
    if (!n) return;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0.5, 0, 0);
    this.yw = Float32Array.from(yw);
    for (let i = 0; i < n; i++)
      if (Number.isNaN(this.yw[2 * i]!)) {
        this.pending.push(i);
        this.yw[2 * i] = -1e4; // out of sight until its height is known
      }
    geo.setAttribute('aSeg', new THREE.InstancedBufferAttribute(Float32Array.from(seg), 4));
    geo.setAttribute('aYW', new THREE.InstancedBufferAttribute(this.yw, 2));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uFar: { value: FAR_M }, uFade: { value: FADE_M } },
      ]),
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = 'road-crossings';
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.mesh = mesh;
    this.scene.add(mesh);
  }

  private readonly cells = new Map<number, number[]>();
  private readonly segEdge: number[] = [];
  /** A segment already drawn runs alongside a–b (within TWIN_M, nearly parallel); else a–b is noted. */
  private twin(seg: number[], e: number, ax: number, az: number, bx: number, bz: number): boolean {
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const dx = bx - ax;
    const dz = bz - az;
    const dl = Math.hypot(dx, dz) || 1;
    const key = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);
    const c0 = Math.floor(mx / 8);
    const r0 = Math.floor(mz / 8);
    for (let c = c0 - 1; c <= c0 + 1; c++)
      for (let r = r0 - 1; r <= r0 + 1; r++)
        for (const k of this.cells.get(key(c, r)) ?? []) {
          if (this.segEdge[k] === e) continue; // the same crossing's next piece
          const ex = seg[4 * k + 2]! - seg[4 * k]!;
          const ez = seg[4 * k + 3]! - seg[4 * k + 1]!;
          const el = Math.hypot(ex, ez) || 1;
          if (Math.abs(dx * ex + dz * ez) / (dl * el) < 0.85) continue;
          const nx = (seg[4 * k]! + seg[4 * k + 2]!) / 2;
          const nz = (seg[4 * k + 1]! + seg[4 * k + 3]!) / 2;
          if (Math.hypot(nx - mx, nz - mz) < TWIN_M) return true;
        }
    this.segEdge.push(e);
    const k = key(c0, r0);
    const list = this.cells.get(k);
    if (list) list.push(seg.length / 4);
    else this.cells.set(k, [seg.length / 4]);
    return false;
  }

  /** Drapes a few crossings a frame whose tile has come in. */
  update(): void {
    if (!this.mesh || !this.pending.length) return;
    const seg = (this.mesh.geometry.getAttribute('aSeg') as THREE.InstancedBufferAttribute)
      .array as Float32Array;
    let changed = false;
    const P = this.pending;
    // a rotating cursor, so no crossing waits behind unloaded ones for long
    for (let tries = 0; tries < LOOKUPS && P.length; tries++) {
      if (this.cursor >= P.length) this.cursor = 0;
      const i = P[this.cursor]!;
      const x = (seg[4 * i]! + seg[4 * i + 2]!) / 2;
      const z = (seg[4 * i + 1]! + seg[4 * i + 3]!) / 2;
      const h = this.tiles.heightAt(x, z);
      if (Number.isNaN(h)) {
        this.cursor++;
        continue;
      }
      this.yw[2 * i] = h + ROAD_LIFT + 0.02;
      P[this.cursor] = P[P.length - 1]!;
      P.pop();
      changed = true;
    }
    if (changed)
      (this.mesh.geometry.getAttribute('aYW') as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.disposed = true;
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
