// Vineyards with real rows, clipped hedges and flower strips of the formal gardens, garden figures and
// fountains (greens.json, pipeline content/greens.py; user 2026-12-23: the vineyards looked cheap and
// the palace gardens were flat lawns). The long rows are cut into short bars laid on the ground, kept
// in cells of CELL_M; only cells near the camera are drawn, and everything dissolves with distance.
import * as THREE from 'three';
import { TILE } from '../../data/tile';
import type { TileManager } from '../tiles/tile-manager';
import {
  barGeometry,
  barMaterial,
  figureGeometry,
  fountainGeometry,
  GREEN,
  GREEN_FAR,
  jetGeometry,
  pondJetGeometry,
  stoneMaterial,
  wallFountainGeometry,
} from './greens-look';

export interface GreensData {
  version: number;
  vines: number[][];
  hedges: number[][];
  flowers: number[][];
  figures: [number, number][];
  /** x, z, radius; and the bearing it faces when it stands in a wall on steep ground. */
  fountains: number[][];
}

const CELL_M = 160;
const PIECE_M = 2.5;
/** Cells draped per frame at most (each one waits until its whole ground is there). */
const DRAPES = 1;
/** Vines stand one by one on their stakes this far apart along the row (user 2026-12-23; estimate). */
const VINE_STEP_M = 1.15;
const VINE_H = 1.55;
const VINE_FOOT = 0.3;
const VINE_W = 0.85;
const STAKE_H = 2.05;

interface Cell {
  key: string;
  x: number;
  z: number;
  /** a.x a.z b.x b.z width height kind lift, per bar. */
  bars: number[];
  posts: number[];
  figures: [number, number][];
  fountains: number[][];
  group: THREE.Group | null;
  /** The detail of the ground tiles it was laid on. */
  lods: number;
}

/** A polyline cut into bars of at most `piece` metres. */
export function cutBars(line: readonly number[], from = 0, piece = PIECE_M): number[] {
  const out: number[] = [];
  for (let k = from; k + 3 < line.length; k += 2) {
    const [ax, az, bx, bz] = [line[k]!, line[k + 1]!, line[k + 2]!, line[k + 3]!];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / piece));
    for (let i = 0; i < n; i++)
      out.push(
        ax + ((bx - ax) * i) / n,
        az + ((bz - az) * i) / n,
        ax + ((bx - ax) * (i + 1)) / n,
        az + ((bz - az) * (i + 1)) / n,
      );
  }
  return out;
}

export class Greens {
  private readonly root = new THREE.Group();
  private readonly cells = new Map<string, Cell>();
  private waiting: Cell[] = [];
  private cursor = 0;
  private readonly bar = barGeometry();
  private readonly post = barGeometry(1);
  private readonly mats = barMaterial();
  private readonly stone = stoneMaterial();
  private readonly figure = figureGeometry();
  private readonly fountain = fountainGeometry();
  private readonly wallFountain = wallFountainGeometry();
  private readonly jet = jetGeometry();
  private readonly pondJet = pondJetGeometry();
  private readonly jetMat = stoneMaterial();
  private readonly jets: THREE.InstancedMesh[] = [];
  private disposed = false;
  /** The rows of the vineyards (x, z at both ends), for the harvest (fairs/harvest.ts). */
  vines: readonly number[][] = [];

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
    url: string | undefined,
  ) {
    this.root.name = 'greens';
    this.jetMat.transparent = true;
    this.jetMat.opacity = 0.55;
    this.jetMat.depthWrite = false;
    scene.add(this.root);
    if (!url) return;
    void fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: GreensData) => {
        if (!this.disposed && d.version === 1) this.build(d);
      })
      .catch((err) => console.warn('greens not loaded', err));
  }

  private cell(x: number, z: number): Cell {
    const cx = Math.floor(x / CELL_M);
    const cz = Math.floor(z / CELL_M);
    const key = `${cx},${cz}`;
    let c = this.cells.get(key);
    if (!c) {
      c = {
        key,
        x: (cx + 0.5) * CELL_M,
        z: (cz + 0.5) * CELL_M,
        bars: [],
        posts: [],
        figures: [],
        fountains: [],
        group: null,
        lods: -1,
      };
      this.cells.set(key, c);
    }
    return c;
  }

  private build(d: GreensData): void {
    this.vines = d.vines;
    const add = (line: number[], from: number, w: number, h: number, kind: number, lift: number): void => {
      const b = cutBars(line, from, kind === GREEN.vine ? VINE_STEP_M : PIECE_M);
      for (let k = 0; k < b.length; k += 4) {
        const c = this.cell((b[k]! + b[k + 2]!) / 2, (b[k + 1]! + b[k + 3]!) / 2);
        c.bars.push(b[k]!, b[k + 1]!, b[k + 2]!, b[k + 3]!, w, h, kind, lift);
        if (kind !== GREEN.vine) continue;
        const l = Math.hypot(b[k + 2]! - b[k]!, b[k + 3]! - b[k + 1]!) || 1;
        const ux = ((b[k + 2]! - b[k]!) / l) * 0.09;
        const uz = ((b[k + 3]! - b[k + 1]!) / l) * 0.09;
        const mx = (b[k]! + b[k + 2]!) / 2;
        const mz = (b[k + 1]! + b[k + 3]!) / 2;
        c.posts.push(mx, mz, mx + ux, mz + uz, 0.08, STAKE_H, GREEN.post, 0);
      }
    };
    for (const v of d.vines) add(v, 0, VINE_W, VINE_H, GREEN.vine, VINE_FOOT);
    for (const h of d.hedges) add(h, 1, 0.55, h[0]!, GREEN.hedge, 0);
    for (const f of d.flowers) add(f, 0, 0.9, 0.32, GREEN.flowers, 0);
    for (const p of d.figures) this.cell(p[0], p[1]).figures.push(p);
    for (const f of d.fountains) this.cell(f[0]!, f[1]!).fountains.push(f);
    this.waiting = [...this.cells.values()];
  }

  update(camera: THREE.Camera, winter: boolean): void {
    const p = camera.position;
    const reach = GREEN_FAR[1] + CELL_M * 0.71;
    for (let k = 0; k < DRAPES && this.waiting.length; k++) {
      // one cell near the camera whose ground has come in
      for (let t = 0; t < 12 && this.waiting.length; t++) {
        if (this.cursor >= this.waiting.length) this.cursor = 0;
        const c = this.waiting[this.cursor]!;
        if (Math.hypot(c.x - p.x, c.z - p.z) < reach && this.lay(c)) {
          this.waiting.splice(this.cursor, 1);
          break;
        }
        this.cursor++;
      }
    }
    for (const c of this.cells.values()) {
      if (!c.group) continue;
      c.group.visible = Math.hypot(c.x - p.x, c.z - p.z) < reach;
      // finer or coarser ground under it: laid again, or the vines sink into the slope (user 2026-12-24)
      if (c.group.visible && !this.waiting.includes(c)) {
        const at = this.lods(c);
        if (at >= 0 && at !== c.lods) this.waiting.push(c);
      }
    }
    for (const j of this.jets) j.visible = !winter;
  }

  /** The detail of the tiles under a cell as one number; -1 while one is missing. */
  private lods(c: Cell): number {
    const h = CELL_M / 2 + PIECE_M;
    let out = 0;
    for (let tz = Math.floor((c.z - h) / TILE); tz <= Math.floor((c.z + h) / TILE); tz++)
      for (let tx = Math.floor((c.x - h) / TILE); tx <= Math.floor((c.x + h) / TILE); tx++) {
        const v = this.tiles.view(tx, tz);
        if (!v) return -1;
        out = out * 4 + v.lod;
      }
    return out;
  }

  private lay(c: Cell): boolean {
    const old = c.group;
    const at = this.lods(c);
    if (!this.drape(c)) return false;
    c.lods = at;
    if (old) {
      old.removeFromParent();
      old.traverse((o) => {
        const j = this.jets.indexOf(o as THREE.InstancedMesh);
        if (j >= 0) this.jets.splice(j, 1);
        if (o instanceof THREE.InstancedMesh) o.dispose();
        else if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
      });
    }
    return true;
  }

  /** Lays a cell's things on the ground; false while a tile is missing. */
  private drape(c: Cell): boolean {
    const g = new THREE.Group();
    for (const [rows, geo] of [
      [c.bars, this.bar],
      [c.posts, this.post],
    ] as const) {
      if (!rows.length) continue;
      const m = this.bars(rows, geo);
      if (!m) return false;
      g.add(m);
    }
    const round = c.fountains.filter((f) => f.length < 4);
    const spots = [
      [c.figures.map((f) => [f[0], f[1], 1]), this.figure, this.stone],
      [round, this.fountain, this.stone],
      [round, this.jet, this.jetMat],
      [round, this.pondJet, this.jetMat],
      [c.fountains.filter((f) => f.length > 3), this.wallFountain, this.stone],
    ] as const;
    for (const [list, geo, mat] of spots) {
      if (!list.length) continue;
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      const q = new THREE.Quaternion();
      const e = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < list.length; i++) {
        const [x, z, r] = list[i]! as [number, number, number];
        let y = this.tiles.heightAt(x, z);
        if (geo === this.wallFountain) {
          // the terrace floor lies level with the slope at its back wall
          const a = (list[i]![3]! * Math.PI) / 180;
          y = this.tiles.heightAt(x - 1.2 * Math.sin(a), z + 1.2 * Math.cos(a));
          if (Number.isNaN(y)) return false;
          q.setFromAxisAngle(e, Math.PI - a);
          m.setMatrixAt(
            i,
            new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)),
          );
          continue;
        }
        if (Number.isNaN(y)) return false;
        q.setFromAxisAngle(e, (x * 7.3 + z * 3.1) % 6.28);
        // a jet out of a pond has no basin
        const pond = this.tiles.pondAt(x, z, 250);
        const sunk = !Number.isNaN(pond);
        if (sunk ? geo === this.fountain || geo === this.jet : geo === this.pondJet) {
          m.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0).setPosition(x, y, z));
          continue;
        }
        if (sunk) y = pond;
        const up = sunk || geo === this.figure ? 1 : Math.min(1.6, 0.6 + r * 0.2);
        m.setMatrixAt(
          i,
          new THREE.Matrix4().compose(
            new THREE.Vector3(x, y, z),
            q,
            new THREE.Vector3(sunk ? 1 : r, up, sunk ? 1 : r),
          ),
        );
      }
      m.castShadow = geo !== this.jet && geo !== this.pondJet;
      m.receiveShadow = true;
      m.computeBoundingSphere();
      if (geo === this.jet || geo === this.pondJet) this.jets.push(m);
      g.add(m);
    }
    c.group = g;
    this.root.add(g);
    return true;
  }

  private bars(rows: number[], shape: THREE.BufferGeometry): THREE.Mesh | null {
    const n = rows.length / 8;
    const seg = new Float32Array(4 * n);
    const bar = new Float32Array(4 * n);
    const kind = new Float32Array(2 * n);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const [ax, az, bx, bz, w, h, k, lift] = rows.slice(8 * i, 8 * i + 8) as number[];
      const ya = this.tiles.heightAt(ax!, az!);
      const yb = this.tiles.heightAt(bx!, bz!);
      if (Number.isNaN(ya) || Number.isNaN(yb)) return null;
      seg.set([ax!, az!, bx!, bz!], 4 * i);
      bar.set([ya - 0.08, yb - 0.08, w!, h!], 4 * i);
      kind.set([k!, lift!], 2 * i);
      box.expandByPoint(v.set(ax!, ya, az!)).expandByPoint(v.set(bx!, yb + 2.5, bz!));
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', shape.getAttribute('position'));
    geo.setAttribute('normal', shape.getAttribute('normal'));
    geo.setAttribute('aSeg', new THREE.InstancedBufferAttribute(seg, 4));
    geo.setAttribute('aBar', new THREE.InstancedBufferAttribute(bar, 4));
    geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(kind, 2));
    geo.instanceCount = n;
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(geo, this.mats.look);
    m.customDepthMaterial = this.mats.depth;
    m.castShadow = m.receiveShadow = true;
    m.name = 'greens';
    return m;
  }

  dispose(): void {
    this.disposed = true;
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      else if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
    });
    for (const g of [this.bar, this.post, this.figure, this.fountain, this.wallFountain, this.jet])
      g.dispose();
    for (const m of [this.mats.look, this.mats.depth, this.stone, this.jetMat]) m.dispose();
  }
}
