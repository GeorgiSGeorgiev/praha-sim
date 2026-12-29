// The mud a flood leaves on the streets (M6b open list): every cell the water reached keeps a brown film,
// drawn under the water while it stands and seen as it falls. It fades over MUD_H game hours once the river
// is back in its bed (rain, crews and residents: an estimate), and the washing trucks that go round the
// streets then (sim/traffic/utility.ts) leave them clean where they pass (user 2026-12-22: "send trucks that
// clean it slowly"). Only the cells within FAR_M of the view are drawn, laid on the terrain at their corners,
// a few hundred a frame; the film's edge is smoothed over the grid (flood-water.ts). One draw, none without mud.
import * as THREE from 'three';
import { wseAt, type FloodData } from '../../sim/data/flood';
import { KIND } from '../../sim/kinds';
import { TRAM_LIFT } from '../surface';
import type { TileManager } from '../tiles/tile-manager';
import { GRID_GLSL, gridTexture, gridUniforms } from './flood-water';

const MUD_H = 48;
/** A washing truck cleans this far to its sides (m), a share WASH_RATE of the film per second beside it. */
const WASH_M = 7;
const WASH_RATE = 1.4;
/** The mud map goes to the GPU at most this often while trucks wash (s). */
const UPLOAD_S = 0.2;
const FAR_M = 450;
const FADE_M = 120;
/** The cells are chosen again when the view has moved this far (m). */
const MOVE_M = 80;
const CAP = 26_000;
const PER_FRAME = 400;
/** Cells looked at again a frame once all are laid: finer ground may have come in under them. */
const AGAIN = 100;
/** A cell this deep under the river at the lowest flood of the data is its bed, not a street (m). */
const BED_M = 0.4;
const LIFT_M = TRAM_LIFT + 0.03;
const BED = 2;

const VERT = /* glsl */ `
attribute vec2 aAt;
attribute vec4 aY;
uniform float uCell;
varying vec2 vXz;
varying float vDist;
#include <fog_pars_vertex>
void main() {
  // aY: ground at the corners (west north, east north, west south, east south)
  float y = position.z < 0.0 ? (position.x < 0.0 ? aY.x : aY.y) : (position.x < 0.0 ? aY.z : aY.w);
  vXz = aAt + position.xz * uCell;
  vec4 mvPosition = modelViewMatrix * vec4(vXz.x, y, vXz.y, 1.0);
  vDist = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uAlpha;
uniform float uFar;
uniform float uFade;
uniform sampler2D uMud;
varying vec2 vXz;
varying float vDist;
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
${GRID_GLSL}
void main() {
  float film = smoothstep(0.3, 0.75, gridAt(uMud, vXz).r);
  if (film < 0.01) discard;
  // patches and streaks; the thin film dries out first
  float n = 0.6 * noise(vXz * 0.23) + 0.4 * noise(vXz * 0.9 + 17.0);
  float a = smoothstep(0.75 - uAlpha * 0.7, 1.05 - uAlpha * 0.5, n + 0.25) * 0.62 * min(1.0, uAlpha * 2.0);
  a *= film;
  a *= 1.0 - smoothstep(uFar - uFade, uFar, vDist);
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(vec3(0.33, 0.26, 0.17), vec3(0.45, 0.37, 0.26), n), a);
  #include <fog_fragment>
}`;

/** The agents as the sim client holds them: which are washing trucks and where. */
export interface Washers {
  kind: ArrayLike<number>;
  pos: ArrayLike<number>;
  capacity: number;
}

export class MudLayer {
  private mesh: THREE.InstancedMesh | null = null;
  /** Per cell of flood.bin: the water has been there. */
  private readonly muddy: Uint8Array;
  private any = false;
  /** The film over the grid: 255 mud, 0 clean. */
  private readonly film: Uint8Array<ArrayBuffer>;
  private readonly tex: THREE.DataTexture;
  private filmStale = false;
  private sent = 0;
  private washed = 0;
  private stale = false;
  private readonly at: Float32Array;
  private readonly y: Float32Array;
  /** Per cell: the ground at its corners once looked up (NaN: not yet), and per instance its cell. */
  private readonly ground: Float32Array;
  private readonly cellOf: Uint32Array;
  private todo: number[] = [];
  private again = 0;
  private readonly uniforms = { uAlpha: { value: 0 }, uCell: { value: 5 } };
  private wet = false;
  private last = NaN;
  private cx = Infinity;
  private cz = Infinity;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly d: FloodData,
  ) {
    this.muddy = new Uint8Array(d.index.length);
    this.film = new Uint8Array(d.nx * d.nz);
    this.tex = gridTexture(this.film, d, 1);
    this.at = new Float32Array(2 * CAP);
    this.y = new Float32Array(4 * CAP);
    this.ground = new Float32Array(4 * d.index.length).fill(NaN);
    this.cellOf = new Uint32Array(CAP);
  }

  /** The water stands on cell i. */
  reach(i: number): void {
    const d = this.d;
    // (mud again where a truck had washed)
    if (this.film[d.index[i]!] !== 255) {
      this.film[d.index[i]!] = 255;
      this.filmStale = true;
    }
    if (this.muddy[i]) return;
    const bed = wseAt(d, d.chain[i]!, d.q[0]!) - d.ground[i]! > BED_M;
    this.muddy[i] = bed ? BED : 1;
    if (bed) return;
    this.any = this.stale = true;
  }

  /** `water`: the river is out of its bed now; `time`: the game clock (ms); x, z: where the camera looks. */
  update(water: boolean, time: number, x: number, z: number, washers: Washers): void {
    if (!this.any) return;
    const h = Number.isNaN(this.last) ? 0 : Math.max(0, (time - this.last) / 3.6e6);
    this.last = time;
    const u = this.uniforms.uAlpha;
    if (water) {
      // a new flood over old mud: all of it is fresh again
      if (!this.wet) this.stale = true;
      u.value = 1;
    } else u.value = Math.max(0, u.value - h / MUD_H);
    this.wet = water;
    if (u.value <= 0) {
      this.muddy.fill(0);
      this.film.fill(0);
      this.filmStale = true;
      this.any = false;
      this.drop();
      return;
    }
    if (this.stale || Math.hypot(x - this.cx, z - this.cz) > MOVE_M) this.choose(x, z);
    this.lay();
    const now = performance.now() / 1000;
    const dt = Math.min(now - this.washed, 0.25);
    this.washed = now;
    // (paused: the clock stands, and so do the trucks)
    if (!water && h > 0) this.wash(washers, dt);
    if (this.filmStale && now - this.sent > UPLOAD_S) {
      this.sent = now;
      this.filmStale = false;
      this.tex.needsUpdate = true;
    }
  }

  /** The film goes beside every washing truck. */
  private wash(w: Washers, dt: number): void {
    const d = this.d;
    const R = Math.ceil(WASH_M / d.cell);
    for (let s = 0; s < w.capacity; s++) {
      if (w.kind[s] !== KIND.washer) continue;
      const x = (w.pos[4 * s]! - d.x0) / d.cell - 0.5;
      const z = (w.pos[4 * s + 2]! - d.z0) / d.cell - 0.5;
      const ix = Math.round(x);
      const iz = Math.round(z);
      for (let j = Math.max(0, iz - R); j <= Math.min(d.nz - 1, iz + R); j++)
        for (let i = Math.max(0, ix - R); i <= Math.min(d.nx - 1, ix + R); i++) {
          const g = j * d.nx + i;
          const f = this.film[g]!;
          if (!f || Math.hypot(i - x, j - z) * d.cell > WASH_M) continue;
          this.film[g] = Math.max(0, Math.floor(f - 255 * WASH_RATE * dt));
          this.filmStale = true;
        }
    }
  }

  private choose(x: number, z: number): void {
    this.stale = false;
    this.cx = x;
    this.cz = z;
    const d = this.d;
    if (!this.mesh) this.make();
    this.todo = [];
    let n = 0;
    for (let i = 0; i < this.muddy.length && n < CAP; i++) {
      if (this.muddy[i] !== 1) continue;
      const ix = d.index[i]! % d.nx;
      const px = d.x0 + (ix + 0.5) * d.cell;
      const pz = d.z0 + ((d.index[i]! - ix) / d.nx + 0.5) * d.cell;
      if (Math.hypot(px - x, pz - z) > FAR_M) continue;
      this.at[2 * n] = px;
      this.at[2 * n + 1] = pz;
      this.cellOf[n] = i;
      if (Number.isNaN(this.ground[4 * i]!)) {
        this.y.fill(-1e4, 4 * n, 4 * n + 4); // out of sight until its height is known
        this.todo.push(n);
      } else for (let c = 0; c < 4; c++) this.y[4 * n + c] = this.ground[4 * i + c]!;
      n++;
    }
    this.mesh!.count = n;
    this.mesh!.visible = n > 0;
    this.mesh!.geometry.getAttribute('aAt').needsUpdate = true;
    this.mesh!.geometry.getAttribute('aY').needsUpdate = true;
  }

  /** Lays some cells on the ground whose tile is in. */
  private lay(): void {
    const h = this.d.cell / 2;
    const count = this.mesh!.count;
    if (!this.todo.length)
      for (let t = Math.min(AGAIN, count); t > 0; t--) {
        const n = (this.again = (this.again + 1) % count);
        const g = this.tiles.heightAt(this.at[2 * n]! - h, this.at[2 * n + 1]! - h);
        if (!Number.isNaN(g) && Math.abs(g + LIFT_M - this.y[4 * n]!) > 0.02) this.todo.push(n);
      }
    if (!this.todo.length) return;
    let changed = false;
    for (let t = Math.min(PER_FRAME, this.todo.length); t > 0; t--) {
      const n = this.todo.pop()!;
      const x = this.at[2 * n]!;
      const z = this.at[2 * n + 1]!;
      let ok = true;
      for (let c = 0; c < 4 && ok; c++) {
        const g = this.tiles.heightAt(x + (c & 1 ? h : -h), z + (c & 2 ? h : -h));
        ok = !Number.isNaN(g);
        this.y[4 * n + c] = g + LIFT_M;
      }
      if (ok) {
        changed = true;
        this.ground.set(this.y.subarray(4 * n, 4 * n + 4), 4 * this.cellOf[n]!);
      } else {
        this.y.fill(-1e4, 4 * n, 4 * n + 4);
        this.todo.unshift(n);
      }
    }
    if (changed) this.mesh!.geometry.getAttribute('aY').needsUpdate = true;
  }

  private make(): void {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(this.at, 2));
    geo.setAttribute('aY', new THREE.InstancedBufferAttribute(this.y, 4));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uFar: { value: FAR_M }, uFade: { value: FADE_M } },
        gridUniforms(this.d),
      ]),
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.uniforms.uCell.value = this.d.cell;
    Object.assign(mat.uniforms, this.uniforms, { uMud: { value: this.tex } });
    const mesh = new THREE.InstancedMesh(geo, mat, CAP);
    mesh.name = 'fx-mud';
    mesh.frustumCulled = false;
    this.mesh = mesh;
    this.scene.add(mesh);
  }

  private drop(): void {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh = null;
    this.cx = Infinity;
  }

  dispose(): void {
    this.drop();
    this.tex.dispose();
  }
}
