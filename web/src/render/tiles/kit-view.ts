// LOD0 kit mesh of one tile: drawn with the tile's kit material (the building material plus a
// distance fade), only for the cells within the tier's kit radii of the camera (far band: cornices,
// dormers, chimneys, oriels, shop fascias; mid band: balconies, loggias; near band: sills, hoods,
// pilasters). Distances are 3D, so a camera high above sees fewer pieces than one at street level.
// Active cells become a few contiguous draw ranges (geometry groups), updated with the tile
// manager's 250 ms tick and a hysteresis, so nothing is rebuilt per frame. Cells switch on before
// their pieces are visible: the material dissolves each band in over the outer part of its radius.
import * as THREE from 'three';
import { BANDS, CELLS, CELL_M, type KitMesh } from '../worker/kits/kit-out';

const HYSTERESIS = 1.15;
const MARGIN = 40; // buildings reach a little beyond their cell
const box = new THREE.Box3();

export class KitView {
  readonly mesh: THREE.Mesh;
  private readonly ranges: Uint32Array;
  private readonly active = new Uint8Array(CELLS * CELLS); // number of bands on: 0 off … 3 all
  private readonly y0: number;
  private readonly y1: number;
  private readonly next = new Uint8Array(CELLS * CELLS);
  /** 1: the cell is in view (cull). */
  private readonly seen = new Uint8Array(CELLS * CELLS).fill(1);
  private readonly pool: THREE.GeometryGroup[] = [];

  constructor(
    k: KitMesh,
    material: THREE.Material,
    private readonly ox: number,
    private readonly oz: number,
  ) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(k.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(k.normal, 3, true));
    g.setAttribute('aFacade', new THREE.BufferAttribute(k.uv, 2));
    g.setAttribute('aBuilding', new THREE.BufferAttribute(k.building, 1));
    g.setAttribute('aKind', new THREE.BufferAttribute(k.kind, 1));
    g.setAttribute('aEdge', new THREE.BufferAttribute(k.edge, 4));
    g.setAttribute('aEdgeLen', new THREE.BufferAttribute(k.edgeLen, 1));
    g.setIndex(new THREE.BufferAttribute(k.index, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    this.y0 = g.boundingBox!.min.y;
    this.y1 = g.boundingBox!.max.y;
    this.ranges = k.ranges;
    // a material array makes three draw each geometry group (one draw call per group)
    this.mesh = new THREE.Mesh(g, [material]);
    this.mesh.name = 'kits';
    this.mesh.castShadow = false;
    this.mesh.visible = false;
    this.mesh.raycast = () => {}; // picking uses the building mesh
  }

  get triangles(): number {
    let n = 0;
    for (const gr of this.mesh.geometry.groups) n += gr.count / 3;
    return this.mesh.visible ? n : 0;
  }

  /**
   * Recompute the active cells for a camera at tile-local height `y` above the tile base and scene
   * (x, z); `radii` per band in metres (0 = band off), largest first.
   */
  update(x: number, y: number, z: number, radii: readonly number[]): void {
    let changed = false;
    const dy = Math.max(this.y0 - y, 0, y - this.y1);
    for (let cj = 0; cj < CELLS; cj++) {
      for (let ci = 0; ci < CELLS; ci++) {
        const c = cj * CELLS + ci;
        const minX = this.ox + ci * CELL_M - MARGIN;
        const minZ = this.oz + cj * CELL_M - MARGIN;
        const dx = Math.max(minX - x, 0, x - (minX + CELL_M + 2 * MARGIN));
        const dz = Math.max(minZ - z, 0, z - (minZ + CELL_M + 2 * MARGIN));
        const d = Math.hypot(dx, dy, dz);
        const cur = this.active[c]!;
        // a band switches on inside its radius, off only beyond radius × hysteresis
        let v = 0;
        for (let band = 0; band < BANDS; band++) {
          const r = radii[band] ?? 0;
          if (r > 0 && (d < r || (cur > band && d < r * HYSTERESIS))) v = band + 1;
          else break;
        }
        this.next[c] = v;
        if (v !== cur) changed = true;
      }
    }
    if (!changed) return;
    this.active.set(this.next);
    this.regroup();
  }

  /**
   * Every frame: leave out the cells wholly outside the view (`frustum` in scene coordinates, `base` the
   * tile's height). A third of the pieces round the camera are in view at most, and their vertices are most
   * of what a frame costs on an integrated GPU (M7 B11).
   */
  cull(frustum: THREE.Frustum, base: number): void {
    let changed = false;
    for (let c = 0; c < CELLS * CELLS; c++) {
      let v = 0;
      if (this.active[c]) {
        const x = this.ox + (c % CELLS) * CELL_M;
        const z = this.oz + Math.floor(c / CELLS) * CELL_M;
        box.min.set(x - MARGIN, base + this.y0, z - MARGIN);
        box.max.set(x + CELL_M + MARGIN, base + this.y1, z + CELL_M + MARGIN);
        v = frustum.intersectsBox(box) ? 1 : 0;
      }
      if (v === this.seen[c]) continue;
      this.seen[c] = v;
      changed = true;
    }
    if (changed) this.regroup();
  }

  /** The active cells in view as few contiguous draw ranges (the group objects are used again). */
  private regroup(): void {
    const groups = this.mesh.geometry.groups;
    let n = 0;
    let start = 0;
    let end = 0;
    const put = (): void => {
      if (end <= start) return;
      const g = (this.pool[n] ??= { start: 0, count: 0, materialIndex: 0 });
      g.start = start;
      g.count = end - start;
      groups[n++] = g;
    };
    for (let c = 0; c < CELLS * CELLS; c++) {
      const a = this.seen[c] ? this.active[c]! : 0;
      for (let band = 0; band < a; band++) {
        const i = (c * BANDS + band) * 2;
        const s = this.ranges[i]!;
        const count = this.ranges[i + 1]!;
        if (!count) continue;
        if (s !== end) {
          put();
          start = s;
        }
        end = s + count;
      }
    }
    put();
    groups.length = n;
    this.mesh.visible = n > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.removeFromParent();
  }
}
