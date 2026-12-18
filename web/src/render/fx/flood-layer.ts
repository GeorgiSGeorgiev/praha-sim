// The flood on screen (M6 Part 5): floodwater as one instanced mesh of 5 m cells (flood.bin, the cells
// that can get wet), each lifted in the vertex shader to the water surface of its chainage station at
// the current discharge and dropped when it is dry (its wet discharge is higher, or the barriers keep
// it dry). The CPU only uploads the water-surface profile (a row of C floats) when the discharge
// changes, so a slider drag costs nothing per cell. The mobile flood barriers are instanced panels
// along their lines that rise section by section with the deployment's progress. Both fade in and out
// (blend-detail rule). 2 draws while there is a flood, none otherwise.
import * as THREE from 'three';
import { fetchBinary } from '../../data/decode';
import { decodeFlood, wseAt, NEVER_Q, type FloodData } from '../../sim/data/flood';
import { EVENT, type SimEvent } from '../../sim/protocol';
import type { TileManager } from '../tiles/tile-manager';

/** Fades at this rate (1/s). */
const EASE = 1.2;
/** Barrier panels: length along the line, thickness (m). */
const PANEL_M = 2.5;
const PANEL_T = 0.35;

const VERT = /* glsl */ `
attribute vec4 aCell;
attribute vec2 aQ;
uniform sampler2D uWse;
uniform float uQ;
uniform float uBar;
uniform float uTime;
varying float vDepth;
varying vec2 vXz;
#include <fog_pars_vertex>
void main() {
  float wetQ = uBar > 0.5 ? aQ.y : aQ.x;
  float wse = texelFetch(uWse, ivec2(int(aCell.w), 0), 0).r;
  float depth = wse - aCell.z;
  if (wetQ > uQ || depth < 0.03) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vDepth = 0.0;
    return;
  }
  vec3 p = vec3(aCell.x + position.x, wse, aCell.y + position.z);
  vDepth = depth;
  vXz = p.xz;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uAlpha;
uniform float uTime;
varying float vDepth;
varying vec2 vXz;
#include <fog_pars_fragment>
void main() {
  float a = smoothstep(0.0, 0.8, vDepth) * 0.6 + 0.3;
  // silty floodwater, browner where shallow; a slow ripple so it reads as moving water
  vec3 c = mix(vec3(0.46, 0.40, 0.29), vec3(0.27, 0.25, 0.19), smoothstep(0.0, 2.5, vDepth));
  // (a sum of waves at odd angles: a product of two sines drew a chequerboard)
  float r = sin(vXz.x * 0.11 + vXz.y * 0.05 + uTime * 0.6) + sin(vXz.y * 0.13 - vXz.x * 0.04 - uTime * 0.5)
    + 0.5 * sin((vXz.x + vXz.y) * 0.31 + uTime * 1.1);
  c += 0.012 * r;
  gl_FragColor = vec4(c, a * uAlpha);
  #include <fog_fragment>
}`;

export class FloodLayer {
  private d: FloodData | null = null;
  private water: THREE.InstancedMesh | null = null;
  private panels: THREE.InstancedMesh | null = null;
  private wse: Float32Array | null = null;
  private wseTex: THREE.DataTexture | null = null;
  private readonly uniforms = {
    uWse: { value: null as THREE.DataTexture | null },
    uQ: { value: 0 },
    uBar: { value: 0 },
    uAlpha: { value: 0 },
    uTime: { value: 0 },
  };
  private q = 0;
  private progress = 0;
  private barriersUp = false;
  private rev = -1;
  /** Panels: centre x, z, direction, and ground (NaN until its tile is in), per panel. */
  private px = new Float32Array(0);
  private pz = new Float32Array(0);
  private pa = new Float32Array(0);
  private pTop = new Float32Array(0);
  private pGround = new Float32Array(0);
  private pShown = new Float32Array(0);
  private pWant = 0;
  private pMoving = false;
  private readonly m = new THREE.Matrix4();
  private readonly qt = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private disposed = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
    url: string | undefined,
  ) {
    if (!url) return;
    void fetchBinary(url)
      .then((buf) => {
        if (!this.disposed) this.build(decodeFlood(buf));
      })
      .catch((err) => console.warn('flood layer not loaded', err));
  }

  /** Builds the water cells and the barrier panels once the data is in. */
  private build(d: FloodData): void {
    this.d = d;
    const N = d.index.length;
    const C = d.chainX.length;
    this.wse = new Float32Array(C);
    this.wseTex = new THREE.DataTexture(this.wse, C, 1, THREE.RedFormat, THREE.FloatType);
    this.wseTex.needsUpdate = true;
    this.uniforms.uWse.value = this.wseTex;
    const geo = new THREE.PlaneGeometry(d.cell, d.cell);
    geo.rotateX(-Math.PI / 2);
    const cellA = new Float32Array(N * 4);
    const qA = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const idx = d.index[i]!;
      const ix = idx % d.nx;
      const iz = (idx - ix) / d.nx;
      cellA[4 * i] = d.x0 + (ix + 0.5) * d.cell;
      cellA[4 * i + 1] = d.z0 + (iz + 0.5) * d.cell;
      cellA[4 * i + 2] = d.ground[i]!;
      cellA[4 * i + 3] = d.chain[i]!;
      qA[2 * i] = d.wetQ[i]! === NEVER_Q ? 1e9 : d.wetQ[i]!;
      qA[2 * i + 1] = d.wetQBar[i]! === NEVER_Q ? 1e9 : d.wetQBar[i]!;
    }
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cellA, 4));
    geo.setAttribute('aQ', new THREE.InstancedBufferAttribute(qA, 2));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    Object.assign(mat.uniforms, this.uniforms);
    const water = new THREE.InstancedMesh(geo, mat, N);
    water.name = 'fx-flood';
    water.frustumCulled = false;
    water.visible = false;
    water.renderOrder = 1;
    this.water = water;
    this.scene.add(water);

    // mobile barrier panels along their lines, PANEL_M apart
    const xs: number[] = [];
    const zs: number[] = [];
    const as: number[] = [];
    const tops: number[] = [];
    for (let b = 0; b + 1 < d.barStart.length; b++) {
      if (!d.barMobile[b]) continue;
      for (let v = d.barStart[b]!; v + 1 < d.barStart[b + 1]!; v++) {
        const ax = d.barX[v]!;
        const az = d.barZ[v]!;
        const ex = d.barX[v + 1]! - ax;
        const ez = d.barZ[v + 1]! - az;
        const len = Math.hypot(ex, ez);
        const n = Math.max(1, Math.round(len / PANEL_M));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          xs.push(ax + t * ex);
          zs.push(az + t * ez);
          as.push(Math.atan2(-ez, ex));
          tops.push(d.barTop[b]!);
        }
      }
    }
    const P = xs.length;
    if (P) {
      this.px = Float32Array.from(xs);
      this.pz = Float32Array.from(zs);
      this.pa = Float32Array.from(as);
      this.pTop = Float32Array.from(tops);
      this.pGround = new Float32Array(P).fill(NaN);
      this.pShown = new Float32Array(P);
      const box = new THREE.BoxGeometry(PANEL_M * 0.98, 1, PANEL_T);
      box.translate(0, 0.5, 0);
      const pm = new THREE.MeshLambertMaterial({ color: 0x8a8f94 });
      const panels = new THREE.InstancedMesh(box, pm, P);
      panels.name = 'fx-barriers';
      panels.count = 0;
      panels.visible = false;
      this.panels = panels;
      this.scene.add(panels);
    }
    this.rev = -1;
  }

  update(now: number, dt: number, events: readonly SimEvent[], rev: number): void {
    if (!this.d || !this.water) return;
    if (rev !== this.rev) {
      this.rev = rev;
      let q = 0;
      let progress = 0;
      let up = false;
      for (const e of events) {
        if (e.kind !== EVENT.flood) continue;
        q = e.items[0] ?? 0;
        progress = e.items[1] ?? 0;
        up = (e.items[2] ?? 0) > 0;
      }
      if (q !== this.q && q > 0) this.setQ(q);
      this.q = q;
      this.progress = progress;
      this.barriersUp = up;
      this.uniforms.uBar.value = up ? 1 : 0;
    }
    const target = this.q >= this.d.q[0]! * 0.8 ? 1 : 0;
    const u = this.uniforms;
    u.uAlpha.value +=
      Math.sign(target - u.uAlpha.value) * Math.min(Math.abs(target - u.uAlpha.value), EASE * dt);
    u.uTime.value = now / 1000;
    this.water.visible = u.uAlpha.value > 0.001;
    this.updatePanels(dt);
  }

  private setQ(q: number): void {
    const d = this.d!;
    for (let c = 0; c < this.wse!.length; c++) this.wse![c] = wseAt(d, c, q);
    this.wseTex!.needsUpdate = true;
    this.uniforms.uQ.value = q;
  }

  /** Panels rise in order along the lines as the deployment progresses (and sink when it is undone). */
  private updatePanels(dt: number): void {
    const panels = this.panels;
    if (!panels) return;
    const P = this.px.length;
    const want = Math.round(this.progress * P);
    if (want === this.pWant && !this.pMoving) return;
    this.pWant = want;
    this.pMoving = false;
    let count = 0;
    for (let i = 0; i < P; i++) {
      const target = i < want ? 1 : 0;
      const sh = this.pShown[i]!;
      if (sh === 0 && target === 0) continue;
      const ns = sh + Math.sign(target - sh) * Math.min(Math.abs(target - sh), EASE * dt);
      if (ns !== target) this.pMoving = true;
      this.pShown[i] = ns;
      if (ns <= 0) continue;
      let g = this.pGround[i]!;
      if (Number.isNaN(g)) {
        g = this.tiles.heightAt(this.px[i]!, this.pz[i]!);
        if (Number.isNaN(g)) {
          this.pMoving = true;
          continue;
        }
        this.pGround[i] = g;
      }
      const h = Math.max(0.5, this.pTop[i]! - g);
      this.qt.setFromAxisAngle(this.up, this.pa[i]!);
      this.v.set(this.px[i]!, g, this.pz[i]!);
      this.s.set(1, h * ns, 1);
      this.m.compose(this.v, this.qt, this.s);
      panels.setMatrixAt(count++, this.m);
    }
    panels.count = count;
    panels.visible = count > 0;
    if (count) panels.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.disposed = true;
    for (const m of [this.water, this.panels]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.wseTex?.dispose();
  }
}
