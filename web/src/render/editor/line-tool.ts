// Editor road and rail tools (user request 2026-12-03, "rails and roads"): draw a road, tram track or
// railway (click points; double-click or Enter ends, Backspace drops the last point, Esc cancels),
// drag a vertex of any drawn line (its new place snaps to a nearby vertex or line, so a track can be
// attached to another), and cut a road or track between its junctions. Points snap to the drawn lines
// of the loaded tiles; a cut takes the road from the car network, so tiles and cars agree on it.
import * as THREE from 'three';
import { LINE_KIND, QMARGIN, QSCALE, TILE } from '../../data/tile';
import { CUT_M, segDist, type LineKind } from '../../edits/lines';
import type { EditStore } from '../../edits/store';
import { EDGE_TRAM } from '../../sim/data/network';
import { nearestEdge } from '../../sim/data/edit-network';
import type { TileManager } from '../tiles/tile-manager';
import type { GraphOverlay } from './graph-overlay';

export type LineToolId = 'road' | 'tram' | 'rail' | 'vertex' | 'cut';
export const LINE_TOOLS: readonly string[] = ['road', 'tram', 'rail', 'vertex', 'cut'];

/** Full width (m) of a drawn road by class (pack/lines.py classes). */
export const ROAD_WIDTH: Record<number, number> = { 3: 12, 4: 10, 5: 8, 7: 7, 9: 4.5, 10: 6, 11: 2.5 };
const TRACK_WIDTH = { rail: 3.2, tram: 2.6 };
const SNAP_VERTEX_M = 6;
const SNAP_LINE_M = 4;
/** A drawn road's ends join the car network (a node, or a point on a road) within this distance. */
const JOIN_ROAD_M = 9;
const SHOW_VERTS_M = 150;
const REBUILD_VERTS_M = 40;
const MAX_PREVIEW = 1024;
const LIFT_M = 0.8;

export class LineTools {
  roadCls = 7;
  private pts: number[] = [];
  private drag: { x: number; z: number } | null = null;
  private readonly preview: THREE.Line;
  private readonly verts: THREE.Points;
  private vertsAt = { x: NaN, z: NaN };
  private cutPts: number[] | null = null;
  private lastCutProbe = 0;

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly store: EditStore,
    private readonly graph: GraphOverlay,
  ) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(MAX_PREVIEW * 3), 3));
    g.setDrawRange(0, 0);
    this.preview = new THREE.Line(
      g,
      new THREE.LineBasicMaterial({ color: 0x46f0ff, depthTest: false, transparent: true }),
    );
    const vg = new THREE.BufferGeometry();
    vg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
    this.verts = new THREE.Points(
      vg,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 6,
        sizeAttenuation: false,
        depthTest: false,
        transparent: true,
      }),
    );
    for (const o of [this.preview, this.verts]) {
      o.renderOrder = 12;
      o.frustumCulled = false;
      o.visible = false;
      scene.add(o);
    }
    store.onChange(() => (this.vertsAt.x = NaN));
  }

  /** Drawn road and rail line vertices of the loaded tiles within r of (x, z): [x, z, ...]. */
  private vertsNear(x: number, z: number, r: number): number[] {
    const out: number[] = [];
    for (const v of this.tiles.views()) {
      const ox = v.tx * TILE;
      const oz = v.tz * TILE;
      if (x < ox - r - 500 || x > ox + TILE + r + 500 || z < oz - r - 500 || z > oz + TILE + r + 500)
        continue;
      const L = v.lines;
      let p = 0;
      for (let i = 0; i < L.count; i++) {
        const n = L.vertCount[i]!;
        const k = L.kind[i]!;
        if (k === LINE_KIND.road || k === LINE_KIND.rail)
          for (let j = 0; j < n; j++) {
            const vx = L.xz[2 * (p + j)]! / QSCALE - QMARGIN + ox;
            const vz = L.xz[2 * (p + j) + 1]! / QSCALE - QMARGIN + oz;
            if (Math.abs(vx - x) <= r && Math.abs(vz - z) <= r) out.push(vx, vz);
          }
        p += n;
      }
    }
    return out;
  }

  /** The nearest drawn vertex within r, else the nearest point on a drawn line within SNAP_LINE_M. */
  private snap(x: number, z: number, r = SNAP_VERTEX_M, onLines = true): { x: number; z: number } {
    const vs = this.vertsNear(x, z, Math.max(r, SNAP_LINE_M) + 60);
    let best = r;
    let out: { x: number; z: number } | null = null;
    for (let k = 0; k < vs.length; k += 2) {
      const d = Math.hypot(vs[k]! - x, vs[k + 1]! - z);
      if (d < best) {
        best = d;
        out = { x: vs[k]!, z: vs[k + 1]! };
      }
    }
    if (out || !onLines) return out ?? { x, z };
    // nearest point on a line: consecutive vertices of one line are adjacent in vs only within a
    // line, so test segments between neighbours closer together than 60 m
    best = SNAP_LINE_M;
    for (let k = 0; k + 3 < vs.length; k += 2) {
      const ax = vs[k]!;
      const az = vs[k + 1]!;
      const bx = vs[k + 2]!;
      const bz = vs[k + 3]!;
      if (Math.hypot(bx - ax, bz - az) > 60) continue;
      const [d, u] = segDist(x, z, ax, az, bx, bz);
      if (d < best) {
        best = d;
        out = { x: ax + u * (bx - ax), z: az + u * (bz - az) };
      }
    }
    return out ?? { x, z };
  }

  /** Pointer down with a line tool at ground point p. */
  down(tool: LineToolId, p: { x: number; z: number }): void {
    if (tool === 'vertex') {
      const s = this.snap(p.x, p.z, SNAP_VERTEX_M, false);
      this.drag = s.x !== p.x || s.z !== p.z ? s : null;
    } else if (tool === 'cut') void this.cut(p.x, p.z);
    else {
      const s = this.snap(p.x, p.z);
      const n = this.pts.length;
      // the second click of a double-click lands on the same point
      if (n >= 2 && Math.hypot(this.pts[n - 2]! - s.x, this.pts[n - 1]! - s.z) < 0.5) return;
      this.pts.push(rnd(s.x), rnd(s.z));
    }
  }

  /** Pointer up: a dragged vertex is dropped (snapping to a vertex or line there). True if edited. */
  up(tool: LineToolId, p: { x: number; z: number } | null): boolean {
    const d = this.drag;
    this.drag = null;
    if (tool !== 'vertex' || !d || !p) return false;
    const s = this.snap(p.x, p.z);
    if (Math.hypot(s.x - d.x, s.z - d.z) < 0.3) return false;
    this.store.addLine({ op: 'move', x: rnd(d.x), z: rnd(d.z), nx: rnd(s.x), nz: rnd(s.z) });
    return true;
  }

  /** End the line being drawn (double-click, Enter). True if a line was added. */
  finish(tool: LineToolId): boolean {
    const pts = this.pts;
    this.pts = [];
    if (pts.length < 4 || (tool !== 'road' && tool !== 'tram' && tool !== 'rail')) return false;
    const kind: LineKind = tool;
    const cls = tool === 'road' ? this.roadCls : tool === 'tram' ? 2 : 1;
    const w = tool === 'road' ? (ROAD_WIDTH[this.roadCls] ?? 7) : TRACK_WIDTH[tool];
    if (tool !== 'road') this.store.addLine({ op: 'add', kind, cls, w, pts });
    else void this.joinEnds(pts).then(() => this.store.addLine({ op: 'add', kind, cls, w, pts }));
    return true;
  }

  /** Move a road's ends onto the car network nearby (a node first, else the nearest road point). */
  private async joinEnds(pts: number[]): Promise<void> {
    const net = await this.graph.network();
    if (!net) return;
    for (const i of [0, pts.length - 2]) {
      const x = pts[i]!;
      const z = pts[i + 1]!;
      let best = JOIN_ROAD_M;
      let nx = NaN;
      let nz = NaN;
      for (let n = 0; n < net.nodeX.length; n++) {
        const d = Math.hypot(net.nodeX[n]! - x, net.nodeZ[n]! - z);
        if (d < best) {
          best = d;
          nx = net.nodeX[n]!;
          nz = net.nodeZ[n]!;
        }
      }
      if (Number.isNaN(nx)) {
        const hit = nearestEdge(net, x, z, JOIN_ROAD_M);
        if (!hit) continue;
        const v = net.vertStart[hit[0]]! + hit[1];
        nx = net.vx[v]! + hit[2] * (net.vx[v + 1]! - net.vx[v]!);
        nz = net.vz[v]! + hit[2] * (net.vz[v + 1]! - net.vz[v]!);
      }
      pts[i] = rnd(nx);
      pts[i + 1] = rnd(nz);
    }
  }

  cancel(): void {
    this.pts = [];
    this.drag = null;
  }

  dropPoint(): void {
    this.pts.splice(-2, 2);
  }

  private async cut(x: number, z: number): Promise<void> {
    const net = await this.graph.network();
    const hit = net ? nearestEdge(net, x, z, CUT_M) : null;
    if (!hit) {
      // not in the car network (railways, metro, paths): the drawn line between its junctions
      this.store.addLine({ op: 'cut', x: rnd(x), z: rnd(z) });
      return;
    }
    const [e, k, u] = hit;
    const v0 = net!.vertStart[e]!;
    const pts: number[] = [];
    for (let v = v0; v < net!.vertStart[e + 1]!; v++) pts.push(rnd(net!.vx[v]!), rnd(net!.vz[v]!));
    const px = net!.vx[v0 + k]! + u * (net!.vx[v0 + k + 1]! - net!.vx[v0 + k]!);
    const pz = net!.vz[v0 + k]! + u * (net!.vz[v0 + k + 1]! - net!.vz[v0 + k]!);
    const on = net!.edgeFlags[e]! & EDGE_TRAM ? 'rail' : 'road';
    // the point on the edge itself, so the sim worker finds the same edge
    this.store.addLine({ op: 'cut', x: px, z: pz, pts, on });
  }

  /** Per frame: vertex dots near the cursor, the line being drawn, the dragged vertex, the cut road. */
  frame(tool: LineToolId | null, now: number, cursor: { x: number; z: number } | null): void {
    this.verts.visible = tool !== null && tool !== 'cut' && cursor !== null;
    this.preview.visible = tool !== null && cursor !== null;
    if (!tool || !cursor) return;
    if (
      this.verts.visible &&
      Math.hypot(cursor.x - this.vertsAt.x, cursor.z - this.vertsAt.z) > REBUILD_VERTS_M
    ) {
      this.vertsAt = { ...cursor };
      const vs = this.vertsNear(cursor.x, cursor.z, SHOW_VERTS_M);
      const a = new Float32Array((vs.length / 2) * 3);
      for (let k = 0, j = 0; k < vs.length; k += 2, j += 3) {
        a[j] = vs[k]!;
        a[j + 1] = this.y(vs[k]!, vs[k + 1]!);
        a[j + 2] = vs[k + 1]!;
      }
      this.verts.geometry.setAttribute('position', new THREE.BufferAttribute(a, 3));
    }
    let line: number[];
    if (tool === 'vertex') line = this.drag ? [this.drag.x, this.drag.z, cursor.x, cursor.z] : [];
    else if (tool === 'cut') {
      if (now - this.lastCutProbe > 120) {
        this.lastCutProbe = now;
        void this.graph.network().then((net) => {
          const hit = net ? nearestEdge(net, cursor.x, cursor.z, CUT_M) : null;
          if (!hit || !net) return void (this.cutPts = null);
          const pts: number[] = [];
          for (let v = net.vertStart[hit[0]]!; v < net.vertStart[hit[0] + 1]!; v++)
            pts.push(net.vx[v]!, net.vz[v]!);
          this.cutPts = pts;
        });
      }
      line = this.cutPts ?? [];
    } else line = this.pts.length ? [...this.pts, cursor.x, cursor.z] : [];
    (this.preview.material as THREE.LineBasicMaterial).color.setHex(tool === 'cut' ? 0xff4040 : 0x46f0ff);
    this.setPreview(line);
  }

  private y(x: number, z: number): number {
    const h = this.tiles.heightAt(x, z);
    return (Number.isNaN(h) ? 0 : h) + LIFT_M;
  }

  /** Preview polyline through pts, densified so it follows the ground. */
  private setPreview(pts: number[]): void {
    const a = this.preview.geometry.getAttribute('position') as THREE.BufferAttribute;
    let n = 0;
    const put = (x: number, z: number) => {
      if (n < MAX_PREVIEW) a.setXYZ(n++, x, this.y(x, z), z);
    };
    for (let k = 0; k + 1 < pts.length; k += 2) {
      if (k >= 2) {
        const ax = pts[k - 2]!;
        const az = pts[k - 1]!;
        const steps = Math.min(40, Math.floor(Math.hypot(pts[k]! - ax, pts[k + 1]! - az) / 10));
        for (let s = 1; s < steps; s++)
          put(ax + ((pts[k]! - ax) * s) / steps, az + ((pts[k + 1]! - az) * s) / steps);
      }
      put(pts[k]!, pts[k + 1]!);
    }
    a.needsUpdate = true;
    this.preview.geometry.setDrawRange(0, n);
  }

  dispose(): void {
    for (const o of [this.preview, this.verts]) {
      o.removeFromParent();
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  }
}

const rnd = (v: number) => Math.round(v * 100) / 100;
