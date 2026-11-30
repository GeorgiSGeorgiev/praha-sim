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

export class KitView {
  readonly mesh: THREE.Mesh;
  private readonly ranges: Uint32Array;
  private readonly active = new Uint8Array(CELLS * CELLS); // number of bands on: 0 off … 3 all
  private readonly y0: number;
  private readonly y1: number;
  private readonly next = new Uint8Array(CELLS * CELLS);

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
    const g = this.mesh.geometry;
    g.clearGroups();
    let start = -1;
    let end = -1;
    for (let c = 0; c < CELLS * CELLS; c++) {
      const a = this.active[c]!;
      for (let band = 0; band < BANDS; band++) {
        const i = (c * BANDS + band) * 2;
        const s = this.ranges[i]!;
        const n = this.ranges[i + 1]!;
        if (!n) continue;
        const on = a > band;
        if (on && s === end) end = s + n;
        else if (on) {
          if (end > start) g.addGroup(start, end - start, 0);
          start = s;
          end = s + n;
        }
      }
    }
    if (end > start && start >= 0) g.addGroup(start, end - start, 0);
    this.mesh.visible = g.groups.length > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.removeFromParent();
  }
}
