// Editor building tools (user request 2026-12-03): pick a building to change its look (facade panel in
// the editor UI, facade-tool.ts), copy a building's look and paste it onto others, cut a passage
// through a building where its wall is clicked, and hang or take down paintings on walls.
import * as THREE from 'three';
import type { EditStore } from '../../edits/store';
import type { Interaction } from '../interaction';
import type { TileManager } from '../tiles/tile-manager';
import { recordOf, setLook, styleOf, type PickedBuilding } from './facade-tool';

export type BuildingToolId =
  'look' | 'copyLook' | 'pasteLook' | 'passage' | 'unpassage' | 'paint' | 'unpaint';
export const BUILDING_TOOLS: readonly string[] = [
  'look',
  'copyLook',
  'pasteLook',
  'passage',
  'unpassage',
  'paint',
  'unpaint',
];

/** What a click did, for the editor's status line. */
export type BuildingEvent =
  'picked' | 'copied' | 'pasted' | 'passage' | 'painting' | 'removed' | 'noWall' | 'none';

/** A wall under the cursor: the point, its horizontal outward normal and the building. */
export interface WallHit {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
}

const PASSAGE_INSET_M = 1.0;
const REMOVE_NEAR_M = 4;

export class BuildingTools {
  /** The building whose look the editor panel shows. */
  picked: PickedBuilding | null = null;
  /** A copied look (facade record bytes). */
  clipboard: Record<string, number> | null = null;
  passageW = 3.2;
  passageH = 3.8;
  paintImg = 0;
  paintShape = 0;
  paintFrame = 1;
  paintW = 2.4;
  paintH = 3;
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly normal = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly tiles: TileManager,
    private readonly interaction: Interaction,
    private readonly store: EditStore,
  ) {
    (this.ray as THREE.Raycaster & { firstHitOnly: boolean }).firstHitOnly = true;
  }

  /** The building wall under normalised device coordinates, or null (sky, ground, roofs). */
  wallAt(nx: number, ny: number): WallHit | null {
    this.ndc.set(nx, ny);
    this.ray.setFromCamera(this.ndc, this.camera);
    const meshes: THREE.Object3D[] = [];
    for (const v of this.tiles.views()) if (v.buildings) meshes.push(v.buildings);
    const hit = this.ray.intersectObjects(meshes, false)[0];
    if (!hit?.face) return null;
    const n = this.normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    // facing the camera (walls are drawn from both sides in places)
    if (n.dot(this.ray.ray.direction) > 0) n.negate();
    const h = Math.hypot(n.x, n.z);
    if (h < 0.7) return null; // a roof or a ceiling
    return { x: hit.point.x, y: hit.point.y, z: hit.point.z, nx: n.x / h, nz: n.z / h };
  }

  click(tool: BuildingToolId, e: PointerEvent, nx: number, ny: number): BuildingEvent {
    if (tool === 'look' || tool === 'copyLook' || tool === 'pasteLook') {
      const sel = this.interaction.pickAt(e.clientX, e.clientY);
      if (!sel || sel.id < 0) return 'none';
      const b = { id: sel.id, tx: sel.tx, tz: sel.tz };
      if (tool === 'look') {
        this.picked = b;
        return 'picked';
      }
      if (tool === 'copyLook') {
        const rec = recordOf(this.tiles, b);
        if (!rec) return 'none';
        this.clipboard = styleOf(rec);
        return 'copied';
      }
      if (!this.clipboard) return 'none';
      setLook(this.store, b, this.clipboard);
      return 'pasted';
    }
    const w = this.wallAt(nx, ny);
    if (!w) return 'noWall';
    if (tool === 'passage' || tool === 'unpassage') {
      // the passage runs straight through, perpendicular to the clicked wall, from just inside it
      const p = {
        x: r2(w.x - w.nx * PASSAGE_INSET_M),
        z: r2(w.z - w.nz * PASSAGE_INSET_M),
        a: r4(Math.atan2(-w.nz, -w.nx)),
        w: this.passageW,
        h: this.passageH,
      };
      this.store.passage(p, tool === 'unpassage' ? REMOVE_NEAR_M * 3 : 0);
      return tool === 'passage' ? 'passage' : 'removed';
    }
    this.store.painting(
      {
        x: r2(w.x),
        y: r2(w.y),
        z: r2(w.z),
        a: r4(Math.atan2(w.nz, w.nx)),
        w: this.paintW,
        h: this.paintH,
        img: this.paintImg,
        shape: this.paintShape,
        fr: this.paintFrame,
      },
      tool === 'unpaint' ? REMOVE_NEAR_M : 0,
    );
    return tool === 'paint' ? 'painting' : 'removed';
  }
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
