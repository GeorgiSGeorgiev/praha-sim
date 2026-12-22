// Zebra crossings on the carriageway (M6b Part 2, user 2026-12-18: "the zebras are not drawn on the
// streets"): every crossing edge of the pedestrian net (peds.bin walkway type 7) is a striped quad on
// the road, so what is drawn is exactly where the simulation lets people cross (a debug view too).
// Drawn by road-marks.ts (one instanced draw), which lays them on the street.
import type * as THREE from 'three';
import { fetchBinary } from '../../data/decode';
import { decodePeds, PF_SIGNALS } from '../../sim/data/peds';
import type { TileManager } from '../tiles/tile-manager';
import { RoadMarks, type Mark } from './road-marks';

/** Walkway type of a crossing (pipeline 06 / peds.bin). */
const CROSSING = 7;
/** The drawn width of a crossing across it (m). */
const WIDTH_MIN = 2.5;
const WIDTH_MAX = 4;
/** A crossing segment whose middle lies this near a parallel one already drawn is not drawn again (m). */
const TWIN_M = 3.5;
export class CrossingsLayer {
  private readonly marks: RoadMarks;
  private disposed = false;
  /** Crossings drawn, and the signalled ones among them (tools). */
  count = 0;
  signalled = 0;

  constructor(scene: THREE.Scene, tiles: TileManager, url: string | undefined) {
    this.marks = new RoadMarks(scene, tiles, 'road-crossings');
    if (!url) return;
    void fetchBinary(url)
      .then((buf) => {
        if (!this.disposed) this.build(buf);
      })
      .catch((err) => console.warn('crossings not loaded', err));
  }

  private build(buf: ArrayBuffer): void {
    const d = decodePeds(buf);
    const net = d.net;
    const seg: number[] = [];
    const marks: Mark[] = [];
    for (let e = 0; e < net.edgeFrom.length; e++) {
      if (net.edgeCls[e] !== CROSSING) continue;
      const w = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, d.width[e]!));
      if (d.walkFlags[e]! & PF_SIGNALS) this.signalled++;
      for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]! - 1; v++) {
        // two crossing edges side by side (one per direction or per island) are one zebra
        if (this.twin(seg, e, net.vx[v]!, net.vz[v]!, net.vx[v + 1]!, net.vz[v + 1]!)) continue;
        seg.push(net.vx[v]!, net.vz[v]!, net.vx[v + 1]!, net.vz[v + 1]!);
        marks.push({
          ax: net.vx[v]!,
          az: net.vz[v]!,
          bx: net.vx[v + 1]!,
          bz: net.vz[v + 1]!,
          // a deck crossing has its own height; NaN drapes
          ya: net.vy[v]!,
          yb: net.vy[v + 1]!,
          width: w,
          kind: 0,
        });
      }
    }
    this.count = marks.length;
    this.marks.set(marks);
  }

  private readonly cells = new Map<number, number[]>();
  private readonly segEdge: number[] = [];
  /** A segment already drawn runs alongside a–b (within TWIN_M, nearly parallel); else a–b is noted. */
  private twin(seg: number[], e: number, ax: number, az: number, bx: number, bz: number): boolean {
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const dx = bx - ax;
    const dz = bz - az;
    const dl = Math.hypot(dx, dz) || 1;
    const key = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);
    const c0 = Math.floor(mx / 8);
    const r0 = Math.floor(mz / 8);
    for (let c = c0 - 1; c <= c0 + 1; c++)
      for (let r = r0 - 1; r <= r0 + 1; r++)
        for (const k of this.cells.get(key(c, r)) ?? []) {
          if (this.segEdge[k] === e) continue; // the same crossing's next piece
          const ex = seg[4 * k + 2]! - seg[4 * k]!;
          const ez = seg[4 * k + 3]! - seg[4 * k + 1]!;
          const el = Math.hypot(ex, ez) || 1;
          if (Math.abs(dx * ex + dz * ez) / (dl * el) < 0.85) continue;
          const nx = (seg[4 * k]! + seg[4 * k + 2]!) / 2;
          const nz = (seg[4 * k + 1]! + seg[4 * k + 3]!) / 2;
          if (Math.hypot(nx - mx, nz - mz) < TWIN_M) return true;
        }
    this.segEdge.push(e);
    const k = key(c0, r0);
    const list = this.cells.get(k);
    if (list) list.push(seg.length / 4);
    else this.cells.set(k, [seg.length / 4]);
    return false;
  }

  update(): void {
    this.marks.update();
  }

  dispose(): void {
    this.disposed = true;
    this.marks.dispose();
  }
}
