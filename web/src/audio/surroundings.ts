// What stands round the listener, read off the tiles a little at a time: trees, lawn, and how much of the sky the
// houses close off.
import type { TileManager } from '../render/tiles/tile-manager';
import { TREES_M } from './scene';

const TILE = 1000;
/** The nearest trees kept by place. */
const KEEP = 40;
/** Trees are looked for again after the listener has moved this far (m), or after so many looks (tiles load). */
const MOVED_M = 12;
const AGAIN = 40;
/** Trees count half at this distance (m). */
const NEAR_M = 40;
/** The houses are felt for in this many directions, at these distances (m); this high over the street they count fully. */
const WAYS = 8;
const FEEL_M = [9, 20];
const FULL_M = 12;

export class Surroundings {
  /** x, y of the crown, z of the nearest trees; all within TREES_M. */
  readonly trees: number[] = [];
  woods = 0;
  green = false;
  walls = 0;
  private readonly seen = new Float32Array(WAYS);
  private way = 0;
  private x = NaN;
  private z = NaN;
  private looks = 0;

  constructor(
    private readonly tiles: Pick<TileManager, 'view' | 'heightAt'>,
    /** Height of the highest thing at a place (render/follow/roof-field.ts). */
    private readonly top: (x: number, z: number) => number,
  ) {}

  look(x: number, z: number, over: number): void {
    this.feel(x, z, over);
    if (++this.looks < AGAIN && Math.hypot(x - this.x, z - this.z) < MOVED_M) return;
    [this.x, this.z, this.looks] = [x, z, 0];
    this.green = this.tiles.view(Math.floor(x / TILE), Math.floor(z / TILE))?.greenAt(x, z) ?? false;
    this.plant(x, z);
  }

  /** One direction each look: the whole round in under a second. */
  private feel(x: number, z: number, over: number): void {
    const { seen } = this;
    const k = (this.way = (this.way + 1) % WAYS);
    let shut = 0;
    if (over < 60) {
      const g = this.tiles.heightAt(x, z);
      const a = (k * 2 * Math.PI) / WAYS + 0.2;
      for (const d of FEEL_M) {
        const up = this.top(x + d * Math.cos(a), z + d * Math.sin(a)) - g;
        if (up > 0) shut = Math.max(shut, Math.min(1, up / FULL_M));
      }
    }
    seen[k] = shut;
    let sum = 0;
    for (const v of seen) sum += v;
    this.walls += (sum / WAYS - this.walls) * 0.15;
  }

  private plant(x: number, z: number): void {
    const near: [d: number, x: number, y: number, z: number][] = [];
    this.woods = 0;
    for (let tx = Math.floor((x - TREES_M) / TILE); tx <= Math.floor((x + TREES_M) / TILE); tx++)
      for (let tz = Math.floor((z - TREES_M) / TILE); tz <= Math.floor((z + TREES_M) / TILE); tz++) {
        const v = this.tiles.view(tx, tz);
        if (!v?.trees) continue;
        const m = v.trees.instanceMatrix.array;
        const [lx, lz] = [x - tx * TILE, z - tz * TILE];
        for (let o = 0; o + 15 < m.length; o += 16) {
          const dx = m[o + 12]! - lx;
          const dz = m[o + 14]! - lz;
          const d = dx * dx + dz * dz;
          if (d > TREES_M * TREES_M) continue;
          // (a tree near by counts fully, one at the edge hardly: over the river there is no wood)
          this.woods += 1 / (1 + (d / NEAR_M ** 2) ** 1.5);
          if (near.length >= 4 * KEEP && d > near[KEEP]![0]) continue;
          near.push([d, m[o + 12]! + tx * TILE, m[o + 13]! + v.base + 5, m[o + 14]! + tz * TILE]);
          if (near.length > 8 * KEEP) near.sort((a, b) => a[0] - b[0]).length = 4 * KEEP;
        }
      }
    near.sort((a, b) => a[0] - b[0]);
    this.trees.length = 0;
    for (const [, tx, ty, tz] of near.slice(0, KEEP)) this.trees.push(tx, ty, tz);
  }
}
