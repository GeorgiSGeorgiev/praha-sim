// Tunnels in the x-ray view: see-through tubes along the underground parts of the transit shapes
// (metro in its line colour, rail and tram tunnels) and the road network's tunnel edges, so the
// vehicles drawn through the ground run inside something. Loaded and built the first time x-ray is
// switched on (the same network.bin and transit.bin the worker reads, fetched again: they are cached),
// then one mesh and one draw call, seen through the ground (the x-ray view turns the terrain into a screen) before the underground vehicles.
import * as THREE from 'three';
import { fetchBinary } from '../../data/decode';
import { decodeNetwork, EDGE_TUNNEL, type NetworkData } from '../../sim/data/network';
import { VF_UNDER } from '../../sim/traffic/links';
import { decodeTransit, MODE, VF_UNDERGROUND, type TransitData } from '../../sim/data/transit';
import { smoothRailShapes } from '../../sim/transit/smooth';
import { dedupeRuns, runLength, type Run } from './tunnel-paths';

/** Tube sides (an octagon: round enough at x-ray opacity). */
const SIDES = 8;
/** Underground runs shorter than this are skipped (m). */
const MIN_RUN_M = 25;
const RAIL_COLOR = 0x8a9bb0;
const TRAM_COLOR = 0xc0504d;
const ROAD_COLOR = 0x9a9a9a;

type Tube = Run;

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
    if (tr) {
      smoothRailShapes(tr); // the same paths the trains run on (sim/transit)
      transitTubes(tr, tubes);
    }
    if (net) roadTubes(net, tubes);
    this.mesh.geometry.dispose();
    this.mesh.geometry = buildTubes(dedupeRuns(tubes));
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
      if (!(tr.svf[v]! & VF_UNDERGROUND)) {
        flush();
        continue;
      }
      if (Number.isNaN(y)) continue; // a vertex without a height does not cut the tunnel in two
      run.push(tr.sx[v]!, y + size * 0.85, tr.sz[v]!);
    }
    flush();
  }
}

/**
 * Road tunnel edges as flat box-ish tubes, as wide as their lanes: the runs of vertices under cover
 * (vertex flag VF_UNDER, pack/under.py), the same test that draws a vehicle there underground
 * (traffic/links.ts segLevel). A tunnel edge's open cutting at a mouth gets no tube.
 */
export function roadTubes(net: NetworkData, out: Tube[]): void {
  for (let e = 0; e < net.edgeFrom.length; e++) {
    if (!(net.edgeFlags[e]! & EDGE_TUNNEL)) continue;
    const lanes = net.lanesFwd[e]! + net.lanesBwd[e]!;
    let pts: number[] = [];
    const flush = () => {
      if (pts.length >= 6 && runLength(pts) >= MIN_RUN_M)
        out.push({ pts, rx: Math.max(lanes, 1) * 1.7 + 1, ry: 3, color: ROAD_COLOR });
      pts = [];
    };
    for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]!; v++) {
      if (!(net.vflags[v]! & VF_UNDER)) {
        flush();
        continue;
      }
      const y = net.vy[v]!;
      if (!Number.isNaN(y)) pts.push(net.vx[v]!, y + 2.6, net.vz[v]!); // skip, not drop, a gap
    }
    flush();
  }
}

/** Rings of SIDES vertices round each kept point, joined into one indexed geometry with colours. */
export function buildTubes(tubes: Tube[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  for (const t of tubes) {
    const p = t.pts;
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
