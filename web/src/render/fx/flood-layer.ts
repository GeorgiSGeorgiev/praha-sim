// The flood on screen (M6 Part 5): floodwater from flood.bin (the 5 m cells that can get wet, each
// with the discharge that wets it without and with the barriers). When the discharge or the barriers
// change, the CPU walks the cells once in grid order and merges the wet ones of each row into runs
// (same chainage station, same depth band), each run one instance of a unit quad lifted to the water
// surface of its station: a few thousand long quads instead of 200k 5 m ones, which drew as tiny
// triangles from afar (+11 ms a frame on the UHD 630 at Q100). The mobile flood barriers are
// instanced panels along their lines that rise section by section with the deployment's progress.
// Both fade in and out (blend-detail rule). 2 draws while there is a flood, none otherwise,
// and one for the mud it leaves (mud-layer.ts).
import * as THREE from 'three';
import { fetchBinary } from '../../data/decode';
import { decodeFlood, wseAt, NEVER_Q, type FloodData } from '../../sim/data/flood';
import { builtShare, floodSections, type FloodSections } from '../../sim/data/flood-sections';
import { EVENT, FLOOD_ITEM, type SimEvent } from '../../sim/protocol';
import type { TileManager } from '../tiles/tile-manager';
import { PANEL_M, panelShape } from './flood-panel';
import { MudLayer } from './mud-layer';

/** Fades at this rate (1/s). */
const EASE = 1.2;
/** Water shallower than this is not drawn (m). */
const MIN_DEPTH = 0.03;
/** Depth bands (m): a run ends where the band changes, so shallow edges keep their own colour. */
const BANDS = [0.3, 0.8, 1.6, 2.5];
/** Runs allocated at first (the buffers grow when a flood needs more). */
const START_RUNS = 8192;

const VERT = /* glsl */ `
attribute vec4 aRun;
attribute float aDepth;
varying float vDepth;
varying vec2 vXz;
#include <fog_pars_vertex>
void main() {
  // aRun: west edge x, centre z, length (m), water surface y
  vec3 p = vec3(aRun.x + position.x * aRun.z, aRun.w, aRun.y + position.z);
  vDepth = aDepth;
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

function band(depth: number): number {
  let k = 0;
  while (k < BANDS.length && depth >= BANDS[k]!) k++;
  return k;
}

export class FloodLayer {
  private d: FloodData | null = null;
  private mud: MudLayer | null = null;
  private water: THREE.InstancedMesh | null = null;
  private panels: THREE.InstancedMesh | null = null;
  /** Water surface per chainage station at the current discharge (m). */
  private wse = new Float32Array(0);
  /** Cells in grid order (row-major), so that a row's wet cells come one after another. */
  private order = new Uint32Array(0);
  private runA = new Float32Array(0);
  private depthA = new Float32Array(0);
  private shownQ = -1;
  private shownUp = -1;
  private sec: FloodSections | null = null;
  private readonly uniforms = {
    uAlpha: { value: 0 },
    uTime: { value: 0 },
  };
  private q = 0;
  private progress = 0;
  private barriersUp = false;
  /** Per section: the share built when the water came over it. */
  private readonly lostAt: number[] = [];
  /** Bits of the barrier sections that stand, and of those the water beat. */
  private secUp = 0;
  private secLost = 0;
  private rev = -1;
  /** Panels: centre x, z, direction, and ground (NaN until its tile is in), per panel. */
  private px = new Float32Array(0);
  private pz = new Float32Array(0);
  private pa = new Float32Array(0);
  private pSec = new Int8Array(0);
  /** Where along its section a panel stands (0–1): they rise in this order. */
  private pAt = new Float32Array(0);
  private pTop = new Float32Array(0);
  private pGround = new Float32Array(0);
  private pShown = new Float32Array(0);
  private pKey = '';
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
    this.sec = floodSections(d);
    this.mud = new MudLayer(this.scene, this.tiles, d);
    const N = d.index.length;
    this.wse = new Float32Array(d.chainX.length);
    this.order = new Uint32Array(N);
    for (let i = 0; i < N; i++) this.order[i] = i;
    this.order.sort((x, y) => d.index[x]! - d.index[y]!);
    const geo = new THREE.PlaneGeometry(1, d.cell);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0.5, 0, 0);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    Object.assign(mat.uniforms, this.uniforms);
    this.water = this.makeWater(geo, mat, START_RUNS);

    // mobile barrier panels along their lines, PANEL_M apart
    const xs: number[] = [];
    const zs: number[] = [];
    const as: number[] = [];
    const tops: number[] = [];
    const secs: number[] = [];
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
          secs.push(this.sec.ofLine[b]!);
        }
      }
    }
    const P = xs.length;
    if (P) {
      this.px = Float32Array.from(xs);
      this.pz = Float32Array.from(zs);
      this.pa = Float32Array.from(as);
      this.pTop = Float32Array.from(tops);
      this.pSec = Int8Array.from(secs);
      const count = new Map<number, number>();
      const at = secs.map((s) => {
        const k = count.get(s) ?? 0;
        count.set(s, k + 1);
        return k;
      });
      this.pAt = Float32Array.from(at, (k, i) => (k + 0.5) / count.get(secs[i]!)!);
      this.pGround = new Float32Array(P).fill(NaN);
      this.pShown = new Float32Array(P);
      const box = panelShape();
      const pm = new THREE.MeshLambertMaterial({ vertexColors: true });
      const panels = new THREE.InstancedMesh(box, pm, P);
      panels.name = 'fx-barriers';
      panels.count = 0;
      panels.visible = false;
      this.panels = panels;
      this.scene.add(panels);
    }
    this.rev = -1;
  }

  /** `time`: the game clock (ms); x, z: where the camera looks (the mud near it is drawn). */
  update(
    now: number,
    dt: number,
    events: readonly SimEvent[],
    rev: number,
    time: number,
    x: number,
    z: number,
  ): void {
    if (!this.d || !this.water) return;
    if (rev !== this.rev) {
      this.rev = rev;
      let q = 0;
      let progress = 0;
      let up = false;
      let secUp = 0;
      let secLost = 0;
      for (const e of events) {
        if (e.kind !== EVENT.flood) continue;
        q = e.items[0] ?? 0;
        progress = e.items[1] ?? 0;
        up = (e.items[2] ?? 0) > 0;
        secUp = e.items[FLOOD_ITEM.up] ?? 0;
        secLost = e.items[FLOOD_ITEM.lost] ?? 0;
      }
      this.q = q;
      this.progress = progress;
      this.barriersUp = up;
      this.secUp = secUp;
      this.secLost = secLost;
      if (q > 0 && (q !== this.shownQ || secUp !== this.shownUp)) this.runs(q);
    }
    const target = this.q >= this.d.q[0]! * 0.8 ? 1 : 0;
    const u = this.uniforms;
    u.uAlpha.value +=
      Math.sign(target - u.uAlpha.value) * Math.min(Math.abs(target - u.uAlpha.value), EASE * dt);
    u.uTime.value = now / 1000;
    this.water.visible = u.uAlpha.value > 0.001;
    this.mud!.update(target > 0, time, x, z);
    this.updatePanels(dt);
  }

  /** An instanced mesh of `cap` runs (its buffers are reused until a flood needs more). */
  private makeWater(geo: THREE.BufferGeometry, mat: THREE.ShaderMaterial, cap: number): THREE.InstancedMesh {
    this.runA = new Float32Array(cap * 4);
    this.depthA = new Float32Array(cap);
    geo.setAttribute('aRun', new THREE.InstancedBufferAttribute(this.runA, 4));
    geo.setAttribute('aDepth', new THREE.InstancedBufferAttribute(this.depthA, 1));
    const water = new THREE.InstancedMesh(geo, mat, cap);
    water.name = 'fx-flood';
    water.frustumCulled = false;
    water.visible = false;
    water.count = 0;
    water.renderOrder = 1;
    this.scene.add(water);
    return water;
  }

  /** Merges the cells wet at discharge q (behind the barrier sections that stand or not) into row runs. */
  private runs(q: number): void {
    const d = this.d!;
    this.shownQ = q;
    this.shownUp = this.secUp;
    for (let c = 0; c < this.wse.length; c++) this.wse[c] = wseAt(d, c, q);
    const ofCell = this.sec!.ofCell;
    const secUp = this.secUp;
    const allUp = this.barriersUp;
    const order = this.order;
    const cell = d.cell;
    let n = 0;
    let open = false; // a run is being extended
    let lastIdx = -2;
    let rChain = -1;
    let rBand = -1;
    let rSum = 0;
    let rCells = 0;
    for (let k = 0; k <= order.length; k++) {
      let idx = -1;
      let chain = -1;
      let bd = -1;
      let depth = 0;
      if (k < order.length) {
        const i = order[k]!;
        const s = ofCell[i]!;
        const kept = s >= 0 ? (secUp & (1 << s)) !== 0 : allUp;
        const wq = kept ? d.wetQBar[i]! : d.wetQ[i]!;
        if (wq !== NEVER_Q && wq <= q) {
          chain = d.chain[i]!;
          depth = this.wse[chain]! - d.ground[i]!;
          if (depth >= MIN_DEPTH) {
            this.mud!.reach(i);
            idx = d.index[i]!;
            bd = band(depth);
          }
        }
      }
      if (idx < 0) continue;
      const joins = open && idx === lastIdx + 1 && idx % d.nx !== 0 && chain === rChain && bd === rBand;
      if (joins) {
        this.runA[4 * (n - 1) + 2]! += cell;
        rSum += depth;
        rCells++;
        this.depthA[n - 1] = rSum / rCells;
      } else {
        if (n * 4 >= this.runA.length) this.grow();
        const ix = idx % d.nx;
        const iz = (idx - ix) / d.nx;
        this.runA[4 * n] = d.x0 + ix * cell;
        this.runA[4 * n + 1] = d.z0 + (iz + 0.5) * cell;
        this.runA[4 * n + 2] = cell;
        this.runA[4 * n + 3] = this.wse[chain]!;
        this.depthA[n] = depth;
        n++;
        open = true;
        rChain = chain;
        rBand = bd;
        rSum = depth;
        rCells = 1;
      }
      lastIdx = idx;
    }
    const w = this.water!;
    w.count = n;
    const g = w.geometry;
    (g.getAttribute('aRun') as THREE.InstancedBufferAttribute).needsUpdate = true;
    (g.getAttribute('aDepth') as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  /** Doubles the run buffers (a new mesh: instanced buffers cannot be resized in place). */
  private grow(): void {
    const old = this.water!;
    const cap = (this.runA.length / 4) * 2;
    const runA = this.runA;
    const depthA = this.depthA;
    this.scene.remove(old);
    old.dispose();
    const geo = old.geometry.clone();
    old.geometry.dispose();
    this.water = this.makeWater(geo, old.material as THREE.ShaderMaterial, cap);
    this.runA.set(runA);
    this.depthA.set(depthA);
  }

  /** Panels rise in order along each section as it is built (and sink when it is taken down or given up). */
  private updatePanels(dt: number): void {
    const panels = this.panels;
    if (!panels) return;
    const P = this.px.length;
    const key = `${this.progress}|${this.secLost}|${this.secUp}`;
    if (key === this.pKey && !this.pMoving) return;
    this.pKey = key;
    const S = this.sec!;
    const share = Array.from({ length: S.n }, (_, k) =>
      this.secUp & (1 << k) ? 1 : builtShare(S, k, this.progress),
    );
    // a section the water beat keeps the panels it had: they stand in the water (they used to sink, and a
    // big flood showed no barriers at all)
    for (let k = 0; k < S.n; k++)
      if (!(this.secLost & (1 << k))) this.lostAt[k] = share[k]!;
      else share[k] = this.lostAt[k] = Math.min(this.lostAt[k] ?? 0, share[k]!);
    this.pMoving = false;
    let count = 0;
    for (let i = 0; i < P; i++) {
      const target = this.pAt[i]! <= (share[this.pSec[i]!] ?? 0) ? 1 : 0;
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
    this.mud?.dispose();
    for (const m of [this.water, this.panels]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
