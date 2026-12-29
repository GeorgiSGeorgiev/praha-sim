// Painted marks on the carriageway, one instanced draw per set: zebra bars (crossings.ts) and lane arrows
// (lane-arrows.ts). A mark is a strip along a–b laid on the street: its height is taken at four stations
// on both of its edges, so it follows a sloping or cambered street, and it lies above the highest street
// surface, a tram track's rails (user 2026-12-22: "the zebras are not always on top of the road, almost
// every zebra": they were flat quads at the height of their middle, 1 cm under a tram track's bed).
import * as THREE from 'three';
import { showNear, SQUARE_M } from '../props/squares';
import type { TileManager } from '../tiles/tile-manager';
import type { TileView } from '../tiles/tile-view';
import { TILE } from '../../data/tile';
import { TRAM_LIFT, TRAM_RAIL_TOP } from '../surface';

/** Marks are not drawn beyond this (m; faded over the last FADE_M). */
const FAR_M = 600;
const FADE_M = 150;
/** Above the terrain grid: clear of the asphalt, a street tram track's bed and its rail heads (m). */
const LIFT_M = TRAM_LIFT + TRAM_RAIL_TOP + 0.02;
/** … above a bridge deck's own height. */
const DECK_LIFT_M = LIFT_M - 0.25;
/** Marks draped per frame while they wait for their tile. */
const LOOKUPS = 60;
const STATIONS = 4;
/** Tiles looked at in a frame for other ground than the marks on them were laid on. */
const TILES_A_FRAME = 4;
/** Between these heights over the sea lies every street (m): bounds of marks not yet draped. */
const LOW_M = 150;
const HIGH_M = 420;

/** One mark: a–b on the ground, deck heights (NaN: drape on the terrain), width, and what it shows. */
export interface Mark {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ya: number;
  yb: number;
  width: number;
  /** 0: zebra bars; else arrow bits (left 1, straight 2, right 4). */
  kind: number;
  /** Zebra: where its first bar starts (m from a; before a on a later piece) and how many bars it has. */
  bar0?: number;
  bars?: number;
}

const VERT = /* glsl */ `
attribute vec4 aSeg;
attribute vec4 aWK;
attribute vec4 aYl;
attribute vec4 aYr;
varying vec2 vP;
varying float vLen;
varying float vDist;
flat varying float vKind;
flat varying vec2 vBar;
#include <fog_pars_vertex>
void main() {
  vec2 d = aSeg.zw - aSeg.xy;
  float len = max(length(d), 0.01);
  vec2 u = d / len;
  vec2 n = vec2(-u.y, u.x);
  // position.x in [0, 1] along the mark, position.z -0.5 its left edge, 0.5 its right one
  vP = vec2(position.x * len, position.z * aWK.x);
  vec2 p = aSeg.xy + u * vP.x + n * vP.y;
  int s = int(position.x * ${(STATIONS - 1).toFixed(1)} + 0.5);
  float y = position.z < 0.0 ? aYl[s] : aYr[s];
  vLen = len;
  vKind = aWK.y;
  vBar = aWK.zw;
  vec4 mvPosition = modelViewMatrix * vec4(p.x, y, p.y, 1.0);
  vDist = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uFar;
uniform float uFade;
varying vec2 vP;
varying float vLen;
varying float vDist;
flat varying float vKind;
flat varying vec2 vBar;
#include <fog_pars_fragment>
float box(vec2 p, vec2 c, vec2 h) {
  vec2 q = abs(p - c) - h;
  return max(q.x, q.y);
}
/** An arrow head with its tip at t pointing along dir, length 1.2, half width hw at its base. */
float tip(vec2 p, vec2 t, vec2 dir, float l, float hw) {
  vec2 q = p - t;
  float a = -dot(q, dir);
  float b = abs(q.x * dir.y - q.y * dir.x);
  return max(a - l, b - a * hw / l);
}
void main() {
  float ink;
  if (vKind < 0.5) {
    // bar k covers [vBar.x + k, vBar.x + k + 0.5], whole bars only (zebra-lines.ts)
    float q = vP.x - vBar.x;
    float k = clamp(floor(q + 0.25), 0.0, vBar.y - 1.0);
    float d = abs(q - k - 0.25) - 0.25;
    float w = fwidth(vP.x) + 1e-4;
    // far away the bars blur into an even grey
    ink = mix(clamp(0.5 - d / w, 0.0, 1.0), d < 0.5 ? 0.5 : 0.0, smoothstep(0.4, 1.0, w));
  } else {
    int k = int(vKind + 0.5);
    float L = vLen;
    bool on = (k & 2) != 0;
    float d = box(vP, vec2(on ? (L - 1.2) * 0.5 : L * 0.3, 0.0), vec2(on ? (L - 1.2) * 0.5 : L * 0.3, 0.08));
    if (on) d = min(d, tip(vP, vec2(L, 0.0), vec2(1.0, 0.0), 1.3, 0.32));
    for (int q = 0; q < 2; q++) {
      if ((k & (q == 0 ? 1 : 4)) == 0) continue;
      float s = q == 0 ? -1.0 : 1.0;
      d = min(d, box(vP, vec2(L * 0.6 - 0.12, s * 0.2), vec2(0.12, 0.28)));
      d = min(d, tip(vP, vec2(L * 0.6 - 0.12, s * 0.95), vec2(0.0, s), 0.5, 0.6));
    }
    float w = fwidth(d) + 1e-4;
    ink = 1.0 - smoothstep(-w, w, d);
  }
  float a = ink * (1.0 - smoothstep(uFar - uFade, uFar, vDist)) * 0.85;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vec3(0.86, 0.86, 0.82), a);
  #include <fog_fragment>
}`;

/** The marks on one tile, and the ground they lie on (its view: another one for finer or coarser ground). */
interface OnTile {
  tx: number;
  tz: number;
  marks: number[];
  view: TileView | null;
}

export class RoadMarks {
  /** One mesh for every square of the city: what is out of the picture is not drawn (props/squares.ts). */
  private meshes: THREE.InstancedMesh[] = [];
  private squareOf = new Uint16Array(0);
  private yl = new Float32Array(0);
  private yr = new Float32Array(0);
  private marks: readonly Mark[] = [];
  private pending: number[] = [];
  private cursor = 0;
  private readonly changed = new Set<number>();
  private waits = new Uint8Array(0);
  private onTiles: OnTile[] = [];
  private nextTile = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly name: string,
  ) {}

  get count(): number {
    return this.marks.length;
  }

  set(marks: readonly Mark[]): void {
    this.dispose();
    const key = (m: Mark): number =>
      (Math.floor(m.ax / SQUARE_M) + 512) * 1024 + Math.floor(m.az / SQUARE_M) + 512;
    marks = [...marks].sort((a, b) => key(a) - key(b));
    this.marks = marks;
    const n = marks.length;
    if (!n) return;
    const geo = new THREE.PlaneGeometry(1, 1, STATIONS - 1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0.5, 0, 0);
    this.yl = new Float32Array(STATIONS * n).fill(-1e4); // out of sight until its height is known
    this.yr = new Float32Array(STATIONS * n).fill(-1e4);
    this.pending = [];
    this.cursor = 0;
    this.waits = new Uint8Array(n);
    const seg = new Float32Array(4 * n);
    const wk = new Float32Array(4 * n);
    marks.forEach((m, i) => {
      seg.set([m.ax, m.az, m.bx, m.bz], 4 * i);
      wk.set([m.width, m.kind, m.bar0 ?? 0, m.bars ?? 0], 4 * i);
      if (Number.isNaN(m.ya) || Number.isNaN(m.yb)) this.wait(i);
      else
        for (let s = 0; s < STATIONS; s++)
          this.yl[STATIONS * i + s] = this.yr[STATIONS * i + s] =
            m.ya + ((m.yb - m.ya) * s) / (STATIONS - 1) + DECK_LIFT_M;
    });
    this.onTiles = byTile(marks, this.pending);
    this.nextTile = 0;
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
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    });
    this.squareOf = new Uint16Array(n);
    for (let i = 0, j = 0; i < n; i = j) {
      const box = new THREE.Box3();
      for (; j < n && key(marks[j]!) === key(marks[i]!); j++) {
        const m = marks[j]!;
        this.squareOf[j] = this.meshes.length;
        // (their heights come later: from the river to the highest hill)
        box.expandByPoint(new THREE.Vector3(m.ax, LOW_M, m.az));
        box.expandByPoint(new THREE.Vector3(m.bx, HIGH_M, m.bz));
      }
      const g = geo.clone();
      const own = (a: Float32Array): THREE.InstancedBufferAttribute =>
        new THREE.InstancedBufferAttribute(a.subarray(4 * i, 4 * j), 4);
      g.setAttribute('aSeg', own(seg));
      g.setAttribute('aWK', own(wk));
      g.setAttribute('aYl', own(this.yl));
      g.setAttribute('aYr', own(this.yr));
      const mesh = new THREE.InstancedMesh(g, mat, j - i);
      mesh.name = this.name;
      mesh.boundingSphere = box.expandByScalar(5).getBoundingSphere(new THREE.Sphere());
      mesh.renderOrder = 1;
      this.meshes.push(mesh);
      this.scene.add(mesh);
    }
    geo.dispose();
  }

  /** Drapes some marks a frame whose tile has come in. */
  update(eye: THREE.Vector3): void {
    showNear(this.meshes, eye, FAR_M);
    this.watch();
    if (!this.pending.length) return;
    this.changed.clear();
    const P = this.pending;
    // a rotating cursor, so no mark waits behind unloaded ones for long
    for (let tries = 0; tries < LOOKUPS && P.length; tries++) {
      if (this.cursor >= P.length) this.cursor = 0;
      const i = P[this.cursor]!;
      if (!this.drape(i)) {
        this.cursor++;
        continue;
      }
      P[this.cursor] = P[P.length - 1]!;
      P.pop();
      this.waits[i] = 0;
      this.changed.add(this.squareOf[i]!);
    }
    for (const q of this.changed) {
      const g = this.meshes[q]!.geometry;
      g.getAttribute('aYl').needsUpdate = true;
      g.getAttribute('aYr').needsUpdate = true;
    }
  }

  private wait(i: number): void {
    if (this.waits[i]) return;
    this.waits[i] = 1;
    this.pending.push(i);
  }

  /** Marks whose ground was replaced are laid again: laid once on the coarse ground one comes from afar with, a
   *  zebra hung in the air over the fine ground that followed (user 2026-12-29). */
  private watch(): void {
    const n = this.onTiles.length;
    for (let k = Math.min(TILES_A_FRAME, n); k > 0; k--) {
      const t = this.onTiles[this.nextTile]!;
      this.nextTile = (this.nextTile + 1) % n;
      const v = this.tiles.view(t.tx, t.tz);
      if (!v || v === t.view) continue;
      t.view = v;
      for (const i of t.marks) this.wait(i);
    }
  }

  private drape(i: number): boolean {
    const m = this.marks[i]!;
    if (Number.isNaN(this.tiles.heightAt((m.ax + m.bx) / 2, (m.az + m.bz) / 2))) return false;
    const len = Math.hypot(m.bx - m.ax, m.bz - m.az) || 1;
    const nx = (-(m.bz - m.az) / len) * (m.width / 2);
    const nz = ((m.bx - m.ax) / len) * (m.width / 2);
    for (let s = 0; s < STATIONS; s++) {
      const u = s / (STATIONS - 1);
      const x = m.ax + (m.bx - m.ax) * u;
      const z = m.az + (m.bz - m.az) * u;
      const l = this.tiles.heightAt(x - nx, z - nz);
      const r = this.tiles.heightAt(x + nx, z + nz);
      if (Number.isNaN(l) || Number.isNaN(r)) return false; // its other tile is still to come
      this.yl[STATIONS * i + s] = l + LIFT_M;
      this.yr[STATIONS * i + s] = r + LIFT_M;
    }
    return true;
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
    this.meshes = [];
    this.pending = [];
  }
}

/** The marks that lie on the ground (`which`) by the tiles their two ends are on. */
export function byTile(marks: readonly Mark[], which: readonly number[]): OnTile[] {
  const out = new Map<string, OnTile>();
  for (const i of which) {
    const m = marks[i]!;
    for (const [x, z] of [
      [m.ax, m.az],
      [m.bx, m.bz],
    ] as const) {
      const [tx, tz] = [Math.floor(x / TILE), Math.floor(z / TILE)];
      const key = `${tx},${tz}`;
      let t = out.get(key);
      if (!t) out.set(key, (t = { tx, tz, marks: [], view: null }));
      if (t.marks[t.marks.length - 1] !== i) t.marks.push(i);
    }
  }
  return [...out.values()];
}
