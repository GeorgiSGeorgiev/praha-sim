// Tunnels in the x-ray view: see-through tubes along the underground parts of the transit shapes
// (metro in its line colour, rail and tram tunnels) and the road network's tunnel edges, so the
// vehicles drawn through the ground run inside something. Loaded and built the first time x-ray is
// switched on (the same network.bin and transit.bin the worker reads, fetched again: they are cached),
// then one mesh and one draw call, seen through the ground (the x-ray view turns the terrain into a screen) before the underground vehicles.
import * as THREE from 'three';
import { fetchBinary } from '../../data/decode';
import { decodeNetwork, EDGE_TUNNEL, type NetworkData } from '../../sim/data/network';
import { decodeTransit, MODE, VF_UNDERGROUND, type TransitData } from '../../sim/data/transit';

/** Tube sides (an octagon: round enough at x-ray opacity). */
const SIDES = 8;
/** A polyline vertex is kept when the run since the last kept one is this long (m) … */
const KEEP_M = 40;
/** … or it turns by more than this (rad), or climbs by more than this (m). */
const KEEP_TURN = 0.06;
const KEEP_DY = 1.2;
/** Underground runs shorter than this are skipped (m). */
const MIN_RUN_M = 25;
const RAIL_COLOR = 0x8a9bb0;
const TRAM_COLOR = 0xc0504d;
const ROAD_COLOR = 0x9a9a9a;

interface Tube {
  pts: number[]; // x, y, z triples
  rx: number; // half width
  ry: number; // half height
  color: number;
}

export class TunnelLayer {
  readonly mesh: THREE.Mesh;
  private state: 'idle' | 'loading' | 'ready' = 'idle';

  constructor(private readonly urls: { network?: string; transit?: string }) {
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.7,
      depthTest: true, // under the ground screen of the x-ray view (materials.ts XRAY), behind buildings
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.emissive.setHex(0x0a1622);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.mesh.name = 'tunnels-xray';
    this.mesh.visible = false;
    this.mesh.renderOrder = 9; // under the x-ray vehicles (10)
    this.mesh.frustumCulled = false;
  }

  /** Show or hide; the first show loads and builds the tubes. */
  setVisible(on: boolean): void {
    this.mesh.visible = on && this.state === 'ready';
    if (on && this.state === 'idle') {
      this.state = 'loading';
      void this.load().then(
        () => {
          this.state = 'ready';
          this.mesh.visible = this.wanted;
        },
        (err) => {
          console.warn('tunnels not loaded', err);
          this.state = 'idle';
        },
      );
    }
    this.wanted = on;
  }

  private wanted = false;

  private async load(): Promise<void> {
    const tubes: Tube[] = [];
    const [net, tr] = await Promise.all([
      this.urls.network ? fetchBinary(this.urls.network).then(decodeNetwork) : null,
      this.urls.transit ? fetchBinary(this.urls.transit).then((b) => decodeTransit(b)) : null,
    ]);
    if (tr) transitTubes(tr, tubes);
    if (net) roadTubes(net, tubes);
    this.mesh.geometry.dispose();
    this.mesh.geometry = buildTubes(tubes);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Underground runs of every transit shape, sized and coloured by the mode of the routes on it. */
export function transitTubes(tr: TransitData, out: Tube[]): void {
  const S = tr.shapeStart.length - 1;
  const mode = new Int16Array(S).fill(-1);
  const color = new Uint32Array(S);
  for (let t = 0; t < tr.tripRoute.length; t++) {
    const shape = tr.patShape[tr.profPattern[tr.tripProfile[t]!]!]!;
    if (mode[shape]! >= 0) continue;
    const r = tr.tripRoute[t]!;
    mode[shape] = tr.routeMode[r]!;
    color[shape] = tr.routeColor[r]!;
  }
  for (let s = 0; s < S; s++) {
    const m = mode[s]!;
    if (m < 0 || m === MODE.bus || m === MODE.trolleybus || m === MODE.ferry) continue;
    const metro = m === MODE.metro;
    const size = metro ? 2.9 : m === MODE.rail ? 3.6 : 3.2;
    const col = metro ? color[s]! || 0x7799bb : m === MODE.tram ? TRAM_COLOR : RAIL_COLOR;
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 6 && runLength(run) >= MIN_RUN_M)
        out.push({ pts: run, rx: size, ry: size, color: col });
      run = [];
    };
    for (let v = tr.shapeStart[s]!; v < tr.shapeStart[s + 1]!; v++) {
      const y = tr.sy[v]!;
      if (!(tr.svf[v]! & VF_UNDERGROUND) || Number.isNaN(y)) {
        flush();
        continue;
      }
      run.push(tr.sx[v]!, y + size * 0.85, tr.sz[v]!);
    }
    flush();
  }
}

/** Road tunnel edges as flat box-ish tubes, as wide as their lanes. */
export function roadTubes(net: NetworkData, out: Tube[]): void {
  for (let e = 0; e < net.edgeFrom.length; e++) {
    if (!(net.edgeFlags[e]! & EDGE_TUNNEL)) continue;
    const pts: number[] = [];
    let ok = true;
    for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]!; v++) {
      const y = net.vy[v]!;
      if (Number.isNaN(y)) {
        ok = false;
        break;
      }
      pts.push(net.vx[v]!, y + 2.6, net.vz[v]!);
    }
    if (!ok || pts.length < 6 || runLength(pts) < MIN_RUN_M) continue;
    const lanes = net.lanesFwd[e]! + net.lanesBwd[e]!;
    out.push({ pts, rx: Math.max(lanes, 1) * 1.7 + 1, ry: 3, color: ROAD_COLOR });
  }
}

function runLength(p: number[]): number {
  let len = 0;
  for (let i = 3; i < p.length; i += 3) len += Math.hypot(p[i]! - p[i - 3]!, p[i + 2]! - p[i - 1]!);
  return len;
}

/** Fewer vertices on straight runs (tunnel shapes come at ≤ 5 m). */
export function simplify(p: number[]): number[] {
  const n = p.length / 3;
  if (n <= 2) return p;
  const out = [p[0]!, p[1]!, p[2]!];
  let run = 0;
  let lh = Math.atan2(p[5]! - p[2]!, p[3]! - p[0]!);
  for (let i = 1; i < n - 1; i++) {
    const o = i * 3;
    run += Math.hypot(p[o]! - p[o - 3]!, p[o + 2]! - p[o - 1]!);
    const h = Math.atan2(p[o + 5]! - p[o + 2]!, p[o + 3]! - p[o]!);
    let dh = Math.abs(h - lh);
    if (dh > Math.PI) dh = 2 * Math.PI - dh;
    const k = out.length - 3;
    if (run >= KEEP_M || dh > KEEP_TURN || Math.abs(p[o + 1]! - out[k + 1]!) > KEEP_DY) {
      out.push(p[o]!, p[o + 1]!, p[o + 2]!);
      run = 0;
      lh = Math.atan2(p[o + 2]! - out[k + 2]!, p[o]! - out[k]!);
    }
  }
  const o = (n - 1) * 3;
  out.push(p[o]!, p[o + 1]!, p[o + 2]!);
  return out;
}

/** Rings of SIDES vertices round each kept point, joined into one indexed geometry with colours. */
export function buildTubes(tubes: Tube[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  for (const t of tubes) {
    const p = simplify(t.pts);
    const n = p.length / 3;
    c.setHex(t.color);
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const a = Math.max(i - 1, 0) * 3;
      const b = Math.min(i + 1, n - 1) * 3;
      let dx = p[b]! - p[a]!;
      let dz = p[b + 2]! - p[a + 2]!;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d;
      dz /= d;
      // side vector (horizontal, right of travel) and up
      for (let k = 0; k < SIDES; k++) {
        const ang = (k / SIDES) * Math.PI * 2;
        const sx = Math.cos(ang) * t.rx;
        const sy = Math.sin(ang) * t.ry;
        pos.push(p[i * 3]! - dz * sx, p[i * 3 + 1]! + sy, p[i * 3 + 2]! + dx * sx);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let k = 0; k < SIDES; k++) {
        const a = base + i * SIDES + k;
        const b = base + i * SIDES + ((k + 1) % SIDES);
        idx.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
      }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(
    pos.length / 3 > 65535
      ? new THREE.Uint32BufferAttribute(idx, 1)
      : new THREE.Uint16BufferAttribute(idx, 1),
  );
  geo.computeVertexNormals();
  return geo;
}
