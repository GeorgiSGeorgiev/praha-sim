// Paths lens (user 2026-12-09, item 10): every path an agent may take, drawn where the agents are
// placed on it: the walkways of peds.bin (people), the road network's lane lines (vehicles) and the
// transit shapes after the same smoothing the trams and trains run on. Parts the simulation treats
// as underground (the vertex flags of pack/under.py, a walkway's tunnel flag) are drawn in their own
// colour through the ground, so a path that dips under the street, runs through the river or climbs
// a wall shows at a glance. Loaded on first use; draped vertices take the drawn terrain's height,
// filled in cell by cell near the camera as tiles arrive.
import * as THREE from 'three';
import { fetchBinary } from '../data/decode';
import { decodeNetwork, EDGE_TUNNEL, type NetworkData } from '../sim/data/network';
import { decodePeds } from '../sim/data/peds';
import { decodeTransit, VF_UNDERGROUND, type TransitData } from '../sim/data/transit';
import { VF_UNDER } from '../sim/traffic/links';
import { smoothRailShapes } from '../sim/transit/smooth';

/** Okabe–Ito colours (colour-blind safe): walkways, vehicle lanes, transit, underground. */
export const PATH_COLORS = ['#009E73', '#E69F00', '#0072B2', '#CC79A7'];
const LIFT_M = 0.6;
/** A surface vertex with a height at most this far under the drawn ground is lifted onto it. */
const DIP_MAX_M = 2.5;
/** Height fill-in cells (m) and how far from the camera target they are filled. */
const CELL_M = 500;
const FILL_R = 2500;

/** A segment source: calls `seg(v0, v1, under, cls)` per segment, with vertex arrays x, y, z. */
interface Source {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  each(seg: (a: number, b: number, under: boolean, cls: number) => void): void;
}

function graph(net: NetworkData, cls: number, walk: boolean): Source {
  return {
    x: net.vx,
    y: net.vy,
    z: net.vz,
    each(seg) {
      for (let e = 0; e < net.edgeFrom.length; e++) {
        if (walk && !net.edgeCls[e]) continue; // peds.bin type 0: not walked
        const tunnel = (net.edgeFlags[e]! & EDGE_TUNNEL) !== 0;
        for (let v = net.vertStart[e]!; v + 1 < net.vertStart[e + 1]!; v++) {
          const under = walk ? tunnel : tunnel && (net.vflags[v]! & net.vflags[v + 1]! & VF_UNDER) !== 0;
          seg(v, v + 1, under, cls);
        }
      }
    },
  };
}

function transit(tr: TransitData): Source {
  return {
    x: tr.sx,
    y: tr.sy,
    z: tr.sz,
    each(seg) {
      for (let s = 0; s + 1 < tr.shapeStart.length; s++)
        for (let v = tr.shapeStart[s]!; v + 1 < tr.shapeStart[s + 1]!; v++)
          seg(v, v + 1, (tr.svf[v]! & tr.svf[v + 1]! & VF_UNDERGROUND) !== 0, 2);
    },
  };
}

function lines(name: string, under: boolean): THREE.LineSegments {
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    depthWrite: false,
    depthTest: !under, // underground paths show through the ground
    transparent: under,
    opacity: under ? 0.8 : 1,
  });
  const l = new THREE.LineSegments(new THREE.BufferGeometry(), mat);
  l.visible = false;
  l.frustumCulled = false;
  l.renderOrder = under ? 11 : 5;
  l.name = name;
  return l;
}

export class PathLens {
  readonly surface = lines('path-lens', false);
  readonly under = lines('path-lens-under', true);
  private loading: Promise<void> | null = null;
  private ready = false;
  /** Surface line vertices whose drawn height is not settled yet, by cell: key → vertex indices. */
  private cells = new Map<number, number[]>();
  /** Per surface line vertex: its own height (NaN: draped on the terrain). */
  private ey = new Float32Array(0);
  private lastFill = 0;

  constructor(
    private readonly urls: { network?: string; peds?: string; transit?: string },
    private readonly ground: (x: number, z: number) => number,
  ) {}

  objects(): THREE.Object3D[] {
    return [this.surface, this.under];
  }

  /** Every frame: shows or hides the overlay and fills in terrain heights near the camera. */
  update(on: boolean, now: number, camX: number, camZ: number): void {
    this.surface.visible = on && this.ready;
    this.under.visible = on && this.ready;
    if (!on) return;
    if (!this.ready) {
      this.loading ??= this.load();
      return;
    }
    if (this.cells.size > 0 && now - this.lastFill > 1000) this.fillHeights(now, camX, camZ);
  }

  private async load(): Promise<void> {
    const { network, peds, transit: tUrl } = this.urls;
    try {
      const [net, ped, tr] = await Promise.all([
        network ? fetchBinary(network).then(decodeNetwork) : null,
        peds ? fetchBinary(peds).then(decodePeds) : null,
        tUrl ? fetchBinary(tUrl).then((b) => decodeTransit(b)) : null,
      ]);
      const src: Source[] = [];
      if (ped) src.push(graph(ped.net, 0, true));
      if (net) src.push(graph(net, 1, false));
      if (tr) {
        smoothRailShapes(tr); // the paths the trams and trains run on
        src.push(transit(tr));
      }
      this.build(src);
      this.ready = true;
    } catch (err) {
      console.warn('paths lens data not loaded', err);
      this.loading = null; // try again next time the lens is on
    }
  }

  /** Two passes: count the segments, then write them straight into the geometries. */
  private build(src: Source[]): void {
    let nTop = 0;
    let nLow = 0;
    for (const s of src)
      s.each((_a, _b, u) => {
        if (u) nLow++;
        else nTop++;
      });
    const top = { pos: new Float32Array(nTop * 6), col: new Float32Array(nTop * 6), k: 0 };
    const low = { pos: new Float32Array(nLow * 6), col: new Float32Array(nLow * 6), k: 0 };
    const pal = PATH_COLORS.map((h) => new THREE.Color(h));
    const cells = this.cells;
    const ey = (this.ey = new Float32Array(nTop * 2));
    for (const s of src)
      s.each((a, b, u, cls) => {
        const o = u ? low : top;
        const c = pal[u ? 3 : cls]!;
        for (const v of [a, b]) {
          const k = o.k++;
          const y = s.y[v]!;
          o.pos[k * 3] = s.x[v]!;
          o.pos[k * 3 + 2] = s.z[v]!;
          // a draped surface vertex waits for the terrain (y 0); an underground one without a height
          // stays at 0, far below Prague's ground, out of sight
          o.pos[k * 3 + 1] = Number.isNaN(y) ? 0 : y + (u ? 0 : LIFT_M);
          if (!u) ey[k] = y;
          // surface vertices with a height too: one just under the drawn street is lifted onto it,
          // as the agent layer lifts a vehicle there (agent-layer.ts DIP_MAX_M)
          if (!u) {
            const key = cellKey(s.x[v]!, s.z[v]!);
            let list = cells.get(key);
            if (!list) cells.set(key, (list = []));
            list.push(k);
          }
          o.col[k * 3] = c.r;
          o.col[k * 3 + 1] = c.g;
          o.col[k * 3 + 2] = c.b;
        }
      });
    for (const [l, o] of [
      [this.surface, top],
      [this.under, low],
    ] as const) {
      l.geometry.setAttribute('position', new THREE.BufferAttribute(o.pos, 3));
      l.geometry.setAttribute('color', new THREE.BufferAttribute(o.col, 3));
    }
  }

  /** Terrain heights for draped vertices in the cells near the camera (tiles load as it moves). */
  private fillHeights(now: number, camX: number, camZ: number): void {
    this.lastFill = now;
    const pos = this.surface.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    const r = Math.ceil(FILL_R / CELL_M);
    const cx = Math.floor(camX / CELL_M);
    const cz = Math.floor(camZ / CELL_M);
    let changed = false;
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        const key = cellKeyIJ(cx + i, cz + j);
        const list = this.cells.get(key);
        if (!list) continue;
        let n = 0;
        for (const k of list) {
          const y = this.ground(a[k * 3]!, a[k * 3 + 2]!);
          const e = this.ey[k]!;
          if (Number.isNaN(y)) list[n++] = k;
          else if (Number.isNaN(e) || (y > e && y - e < DIP_MAX_M)) {
            a[k * 3 + 1] = y + LIFT_M;
            changed = true;
          }
        }
        list.length = n;
        if (!n) this.cells.delete(key);
      }
    if (changed) pos.needsUpdate = true;
  }

  dispose(): void {
    for (const l of [this.surface, this.under]) {
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
  }
}

function cellKeyIJ(i: number, j: number): number {
  return (i + 32768) * 65536 + (j + 32768);
}

function cellKey(x: number, z: number): number {
  return cellKeyIJ(Math.floor(x / CELL_M), Math.floor(z / CELL_M));
}
