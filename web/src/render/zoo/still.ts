// All that stands still in the zoo, in squares of CHUNK_M: barriers, furniture, rock face, boards, entrances. A square
// is built a few milliseconds a frame on the ground that is drawn, and again when that ground gets finer.
import * as THREE from 'three';
import { TILE } from '../../data/tile';
import type { TileManager } from '../tiles/tile-manager';
import { barrier, gate, porch, type GroundAt, withoutGates } from './barriers';
import { hash, MAT, Sheets, Solid, type V3 } from './build';
import { inRing, middle, type Enclosure, type ZooFile } from './data';
import { netRoof, pit, prop } from './furniture';
import { sheetMaterial, solidMaterial, uZooIn, ZOO_FAR } from './look';
import type { Signs } from './signs';
import { arch, extras } from './structures';

const CHUNK_M = 230;
/** Milliseconds a frame may build. */
const BUDGET_MS = 3.5;
/** While it is not there yet: sooner seen. */
const FIRST_MS = 9;
/** Or this share of the time a frame takes: where pictures come slowly it is there as soon. */
const SHARE = 0.12;
const CLIFF_STEP_M = 2.1;
const ROCK_STEP_M = 5.5;
/** Rock breaks out where the ground rises more than so much a metre. */
const STEEP = 0.62;

type Task = (S: Solid, T: Sheets) => void;
interface Chunk {
  x: number;
  z: number;
  r: number;
  tasks: Task[];
  meshes: THREE.Mesh[];
  lods: number;
}

export class Still {
  readonly root = new THREE.Group();
  /** Milliseconds of building so far. */
  private spent = 0;
  readonly chunks: Chunk[] = [];
  private readonly solid = solidMaterial();
  private readonly sheet = sheetMaterial();
  private work: { c: Chunk; at: number; lods: number; S: Solid; T: Sheets } | null = null;
  private boards = -1;
  /** Everything has been built once. */
  ready = false;

  constructor(
    private readonly zoo: ZooFile,
    private readonly tiles: TileManager,
    private readonly signs: Signs,
    private readonly changed: () => void,
  ) {
    this.root.name = 'zoo';
    this.root.add(signs.mesh);
    const by = new Map<string, Chunk>();
    const add = (x: number, z: number, r: number, t: Task): void => {
      const [cx, cz] = [Math.floor(x / CHUNK_M), Math.floor(z / CHUNK_M)];
      const key = `${cx},${cz}`;
      let c = by.get(key);
      if (!c) {
        c = {
          x: (cx + 0.5) * CHUNK_M,
          z: (cz + 0.5) * CHUNK_M,
          r: CHUNK_M * 0.7,
          tasks: [],
          meshes: [],
          lods: -1,
        };
        by.set(key, c);
        this.chunks.push(c);
      }
      c.r = Math.max(c.r, Math.hypot(x - c.x, z - c.z) + r);
      c.tasks.push(t);
    };
    const g: GroundAt = (x, z) => tiles.heightAt(x, z);
    zoo.enclosures.forEach((e, i) => {
      const [x, z] = middle(e.ring);
      let r = 0;
      for (let k = 0; k < e.ring.length; k += 2)
        r = Math.max(r, Math.hypot(e.ring[k]! - x, e.ring[k + 1]! - z));
      for (const t of enclosureTasks(zoo, e, g)) add(x, z, r, t);
      add(x, z, r, (S) => signs.stand(S, i, g));
    });
    for (const e of zoo.entrances) add(e.x, e.z, 8, (S) => arch(S, zoo, e, g));
    for (const [x, z, t] of extras(zoo, g)) add(x, z, 20, t);
    for (const line of zoo.cliff)
      for (let i = 0; i + 3 < line.length; i += 2) {
        const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
        add((ax + bx) / 2, (az + bz) / 2, 20, (S) => cliff(S, zoo, ax, az, bx, bz, g));
      }
    this.outcrops(add, g);
    this.chunks.sort((a, b) => a.x - b.x);
  }

  private outcrops(add: (x: number, z: number, r: number, t: Task) => void, g: GroundAt): void {
    const clear = keepClear(this.zoo);
    for (const [ring] of this.zoo.rock) {
      const [xs, zs] = [ring!.filter((_, i) => !(i % 2)), ring!.filter((_, i) => i % 2)];
      const rows = new Map<number, number[]>();
      for (let x = Math.min(...xs); x < Math.max(...xs); x += ROCK_STEP_M)
        for (let z = Math.min(...zs); z < Math.max(...zs); z += ROCK_STEP_M) {
          const [px, pz] = [x + 4 * hash(x, z), z + 4 * hash(z, x)];
          if (!inRing(ring!, px, pz) || !clear(px, pz)) continue;
          const k = Math.floor(px / 60);
          (rows.get(k) ?? rows.set(k, []).get(k)!).push(px, pz);
        }
      for (const list of rows.values())
        add(list[0]!, list[1]!, 60, (S) => {
          for (let i = 0; i < list.length; i += 2) crag(S, list[i]!, list[i + 1]!, g, 0);
        });
    }
  }

  /** The detail of the ground under a square as one number; -1 while a tile is missing. */
  private lods(c: Chunk): number {
    let out = 0;
    for (let tz = Math.floor((c.z - c.r) / TILE); tz <= Math.floor((c.z + c.r) / TILE); tz++)
      for (let tx = Math.floor((c.x - c.r) / TILE); tx <= Math.floor((c.x + c.r) / TILE); tx++) {
        const v = this.tiles.view(tx, tz);
        if (!v) return -1;
        out = out * 4 + v.lod + 1;
      }
    return out;
  }

  update(cam: THREE.Vector3, dt: number): void {
    const now = performance.now();
    const w = this.work;
    if (!w) {
      let best: Chunk | null = null;
      let near = Infinity;
      let missing = false;
      for (const c of this.chunks) {
        const d = Math.hypot(c.x - cam.x, c.z - cam.z);
        const at = this.lods(c);
        if (at < 0) missing ||= c.lods < 0;
        if (at < 0 || at === c.lods) continue;
        if (c.lods < 0) missing = true;
        // what is not there yet goes first
        const rank = d + (c.lods < 0 ? 0 : 5000);
        if (rank < near) [near, best] = [rank, c];
      }
      if (best) {
        const o: V3 = [best.x, 0, best.z];
        this.work = { c: best, at: 0, lods: this.lods(best), S: new Solid(o), T: new Sheets(o) };
      } else if (!missing) {
        this.ready = true;
        const sum = this.chunks.reduce((n, c) => (n * 31 + c.lods) % 1e9, 7);
        if (
          sum !== this.boards &&
          this.signs.lay((x, z) => this.tiles.heightAt(x, z), arches(this.zoo, this.tiles))
        )
          this.boards = sum;
      }
    } else {
      const most = Math.max(this.ready ? BUDGET_MS : FIRST_MS, SHARE * 1000 * dt);
      while (w.at < w.c.tasks.length && performance.now() - now < most)
        w.c.tasks[w.at++]!(w.S, w.T);
      this.spent += performance.now() - now;
      if (w.at >= w.c.tasks.length) {
        this.finish(w.c, w.S, w.T);
        w.c.lods = w.lods;
        this.work = null;
      }
    }
    uZooIn.value = Math.min(1, Math.max(0, uZooIn.value + (this.ready ? dt / 1.2 : 0)));
    for (const c of this.chunks) {
      const show = Math.hypot(c.x - cam.x, c.z - cam.z) - c.r < ZOO_FAR[1];
      for (const m of c.meshes) m.visible = show && uZooIn.value > 0;
    }
  }

  private finish(c: Chunk, S: Solid, T: Sheets): void {
    for (const m of c.meshes) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    c.meshes = [];
    const add = (g: THREE.BufferGeometry | null, mat: THREE.Material, shadow: boolean): void => {
      if (!g) return;
      const m = new THREE.Mesh(g, mat);
      m.position.set(S.origin[0], S.origin[1], S.origin[2]);
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      m.name = shadow ? 'zoo-still' : 'zoo-nets';
      this.root.add(m);
      c.meshes.push(m);
    };
    add(S.geometry(), this.solid, true);
    add(T.geometry(), this.sheet, false);
    this.changed();
  }

  stats(): { chunks: number; triangles: number; ready: boolean; built_ms: number } {
    let triangles = 0;
    for (const c of this.chunks)
      for (const m of c.meshes)
        triangles += (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
    return {
      chunks: this.chunks.length,
      triangles,
      ready: this.ready && uZooIn.value >= 1,
      built_ms: Math.round(this.spent),
    };
  }

  dispose(): void {
    for (const c of this.chunks) for (const m of c.meshes) m.geometry.dispose();
    this.root.removeFromParent();
    this.solid.dispose();
    this.sheet.dispose();
    uZooIn.value = 0;
  }
}

function enclosureTasks(zoo: ZooFile, e: Enclosure, g: GroundAt): Task[] {
  const forms = new Set(e.animals.map((a) => zoo.species[a.s]!.form));
  const high = Math.max(1.2, ...e.lines.filter((l) => l[2] === 'b').map((l) => l[1]));
  const out: Task[] = e.lines
    .flatMap((l) => withoutGates(l, e.gates))
    .map((l) => (S, T) => barrier(S, T, l, g, !!e.has.basalt));
  out.push((S, T) => {
    for (const a of e.gates) gate(S, T, a, high, g);
    for (const a of e.ways_in) porch(S, T, a, high, g);
    for (const d of e.doors) door(S, d, forms, g);
  });
  out.push((S) => e.props.forEach((p, i) => prop(S, p, g, i, forms)));
  for (const [deep, wet, rings] of e.holes) out.push((S, T) => pit(S, T, rings, deep, !!wet, g));
  for (const rings of e.pools) out.push((S, T) => pit(S, T, rings, 1.3, true, g));
  if (e.has.roofed) out.push((S, T) => netRoof(S, T, e, Math.max(...e.lines.map((l) => l[1])), g));
  return out;
}

/** A keepers' door in the wall of the house: frame, leaf and a sill, as big as its animals need. */
function door(S: Solid, d: readonly [number, number, number], forms: ReadonlySet<string>, g: GroundAt): void {
  const [x, z, a] = d;
  const big = forms.has('giraffe') ? [2.4, 5.2] : forms.has('elephant') ? [3.2, 3.6] : [1.3, 2.05];
  const y = g(x, z);
  const [c, s] = [-Math.sin(a), Math.cos(a)];
  const at = (t: number, out: number): V3 => [
    x + c * t + Math.cos(a) * out,
    y,
    z + s * t + Math.sin(a) * out,
  ];
  const w = big[0]! / 2;
  S.paint(0x4b4a45, MAT.steel);
  for (const t of [-w, w]) S.board(at(t - 0.06, 0.1), at(t + 0.06, 0.1), -0.2, big[1]! + 0.1, 0.3);
  S.board(at(-w, 0.1), at(w, 0.1), big[1]!, big[1]! + 0.14, 0.3);
  S.paint(0x14120f, MAT.plain); // it stands open: dark inside
  S.board(at(-w, 0.02), at(w, 0.02), -0.1, big[1]!, 0.1);
  S.paint(0x6c5a42, MAT.wood);
  S.board(at(w, 0.2), at(w * 2.1, 0.32), 0.05, big[1]! - 0.05, 0.07); // the sliding leaf, pushed aside
}

/** The entrances' boards: over the middle of each arch. */
function arches(zoo: ZooFile, tiles: TileManager): { x: number; z: number; face: number; y: number }[] {
  return zoo.entrances.map((e) => ({
    x: e.x,
    z: e.z,
    face: facing(zoo, e),
    y: tiles.heightAt(e.x, e.z) + 4.15,
  }));
}

/** The way through an entrance (rad). */
export function facing(zoo: ZooFile, e: { x: number; z: number; way: number; at: number }): number {
  const w = zoo.ways[e.way]!;
  let s = 0;
  for (let i = 0; i + 3 < w.length; i += 2) {
    const l = Math.hypot(w[i + 2]! - w[i]!, w[i + 3]! - w[i + 1]!);
    s += l;
    if (s >= e.at || i + 5 >= w.length) return Math.atan2(w[i + 3]! - w[i + 1]!, w[i + 2]! - w[i]!);
  }
  return 0;
}

/** True where a boulder is in nobody's way: off the paths and out of the enclosures' fences. */
function keepClear(zoo: ZooFile): (x: number, z: number) => boolean {
  const seg: number[] = [];
  const add = (l: readonly number[], w: number): void => {
    for (let i = 0; i + 3 < l.length; i += 2) seg.push(l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!, w);
  };
  for (const w of [...zoo.ways, ...zoo.paths]) add(w, 3.6);
  for (const e of zoo.enclosures) for (const l of e.lines) add(l[3], 2.2);
  const [ax, az, bx, bz] = zoo.lift.ends as [number, number, number, number];
  seg.push(ax, az, bx, bz, 5);
  return (x, z) => {
    for (let i = 0; i < seg.length; i += 5) {
      const [px, pz, qx, qz, w] = [seg[i]!, seg[i + 1]!, seg[i + 2]!, seg[i + 3]!, seg[i + 4]!];
      if (Math.min(px, qx) - w > x || Math.max(px, qx) + w < x || Math.min(pz, qz) - w > z || Math.max(pz, qz) + w < z) continue; // prettier-ignore
      const l2 = (qx - px) ** 2 + (qz - pz) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - px) * (qx - px) + (z - pz) * (qz - pz)) / l2));
      if (Math.hypot(x - px - t * (qx - px), z - pz - t * (qz - pz)) < w) return false;
    }
    return true;
  };
}

let clearOf: { zoo: ZooFile; f: (x: number, z: number) => boolean } | null = null;

function cliff(S: Solid, zoo: ZooFile, ax: number, az: number, bx: number, bz: number, g: GroundAt): void {
  if (clearOf?.zoo !== zoo) clearOf = { zoo, f: keepClear(zoo) };
  const l = Math.hypot(bx - ax, bz - az);
  for (let s = 0; s < l; s += CLIFF_STEP_M) {
    const [x, z] = [ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l];
    if (clearOf.f(x, z)) crag(S, x, z, g, 1);
  }
}

/** Rock that breaks out of a slope: slabs that lean into the hill. Nothing where the ground is gentle. */
function crag(S: Solid, x: number, z: number, g: GroundAt, sure: number): void {
  const [y, ex, ez] = [g(x, z), g(x + 2, z) - g(x - 2, z), g(x, z + 2) - g(x, z - 2)];
  const steep = Math.hypot(ex, ez) / 4;
  if (Number.isNaN(steep) || (steep < STEEP && !sure)) return;
  const seed = Math.round(x * 7.3 + z * 3.7);
  // beds that run along the slope and step back up it
  const along = Math.atan2(ex, -ez);
  const [ux, uz] = [ex / (4 * steep || 1), ez / (4 * steep || 1)];
  const n = 1 + Math.floor(hash(seed) * 3);
  for (let i = 0; i < n; i++) {
    const long = (sure ? 2.6 : 1.7) + 2.2 * hash(seed, i + 1);
    const back = i * 0.9 + 0.3 * hash(seed, i + 5);
    const side = (hash(seed, i + 9) - 0.5) * 2.4;
    const [px, pz] = [x + ux * back + Math.cos(along) * side, z + uz * back + Math.sin(along) * side];
    S.paint(0x948a7a, MAT.rock, 0.66 + 0.4 * hash(seed, i + 13));
    S.block(px, y + steep * back - 0.35, pz, along + 0.5 * (hash(seed, i + 17) - 0.5), long, 0.5 + 0.7 * hash(seed, i + 21), long * 0.6, seed + i); // prettier-ignore
  }
}
