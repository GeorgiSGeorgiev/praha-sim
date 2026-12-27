// How high things stand at a place, for cameras that must not enter any (core/chase.ts, core/flyover.ts): roofs
// by a ray down onto the tiles' buildings and the landmark models, bridge decks from their triangles, and the ground. Kept in
// cells of a metre, worked out when first asked for. Crowns of trees are not in it: they dissolve before the lens.
import * as THREE from 'three';
import type { LandmarkLayer } from '../landmarks/landmark-layer';
import type { TileManager } from '../tiles/tile-manager';
import type { TileView } from '../tiles/tile-view';

const TILE = 1000;
/** Cells are this wide (m), those of the decks this. */
const CELL = 1;
const DECK_CELL = 2;
const FROM_M = 900;
const MOST = 60_000;

export class RoofField {
  private readonly cells = new Map<number, number>();
  /** Decks per tile: the highest point of a bridge by cell. */
  private readonly decks = new WeakMap<TileView, Map<number, number>>();
  private readonly ray = new THREE.Raycaster();
  private readonly o = new THREE.Vector3();
  private readonly down = new THREE.Vector3(0, -1, 0);
  private readonly hits: THREE.Intersection[] = [];
  private readonly box = new THREE.Box3();
  landmarks: LandmarkLayer | null = null;

  constructor(private readonly tiles: TileManager) {
    (this.ray as THREE.Raycaster & { firstHitOnly: boolean }).firstHitOnly = true;
    this.ray.far = 2 * FROM_M;
  }

  /** The tiles changed: what is known of the roofs may be out of date. */
  clear(): void {
    this.cells.clear();
  }

  readonly at = (x: number, z: number): number => {
    const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    const key = (i + 40_000) * 100_000 + (j + 40_000);
    const known = this.cells.get(key);
    if (known !== undefined) return known;
    const y = this.look((i + 0.5) * CELL, (j + 0.5) * CELL);
    if (this.cells.size > MOST) this.cells.clear();
    this.cells.set(key, y);
    return y;
  };

  private look(x: number, z: number): number {
    const g = this.tiles.heightAt(x, z);
    let y = Number.isFinite(g) ? g : 0;
    this.o.set(x, FROM_M, z);
    this.ray.set(this.o, this.down);
    this.hits.length = 0;
    // (a tile's houses may stand over its edge)
    const [tx, tz] = [Math.floor(x / TILE), Math.floor(z / TILE)];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const v = this.tiles.view(tx + dx, tz + dz);
        if (!v) continue;
        if (v.buildings && this.over(v.buildings, x, z))
          this.ray.intersectObject(v.buildings, false, this.hits);
        y = Math.max(y, this.deck(v, x, z));
      }
    if (this.landmarks)
      for (const m of this.landmarks.meshes)
        if (this.over(m, x, z)) this.ray.intersectObject(m, false, this.hits);
    for (const h of this.hits) y = Math.max(y, h.point.y);
    return y;
  }

  private over(m: THREE.Mesh, x: number, z: number): boolean {
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    const b = this.box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
    return x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z;
  }

  private deck(v: TileView, x: number, z: number): number {
    let D = this.decks.get(v);
    if (!D) {
      this.decks.set(v, (D = new Map()));
      const m = v.group.getObjectByName('bridges') as THREE.Mesh | undefined;
      if (m) deckCells(m.geometry, D);
    }
    if (!D.size) return -Infinity;
    const i = Math.floor((x - v.tx * TILE) / DECK_CELL);
    const j = Math.floor((z - v.tz * TILE) / DECK_CELL);
    return (D.get((i + 1000) * 4000 + j + 1000) ?? -Infinity) + v.base;
  }
}

/** The highest corner of every triangle, put into each cell its box touches. */
export function deckCells(g: THREE.BufferGeometry, into: Map<number, number>): void {
  const p = g.getAttribute('position');
  const ix = g.getIndex();
  const n = ix ? ix.count : p.count;
  for (let t = 0; t + 2 < n; t += 3) {
    let [x0, x1, z0, z1, y] = [Infinity, -Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < 3; k++) {
      const v = ix ? ix.getX(t + k) : t + k;
      x0 = Math.min(x0, p.getX(v));
      x1 = Math.max(x1, p.getX(v));
      z0 = Math.min(z0, p.getZ(v));
      z1 = Math.max(z1, p.getZ(v));
      y = Math.max(y, p.getY(v));
    }
    for (let i = Math.floor(x0 / DECK_CELL); i <= Math.floor(x1 / DECK_CELL); i++)
      for (let j = Math.floor(z0 / DECK_CELL); j <= Math.floor(z1 / DECK_CELL); j++) {
        const key = (i + 1000) * 4000 + j + 1000;
        if (!(into.get(key)! >= y)) into.set(key, y);
      }
  }
}
