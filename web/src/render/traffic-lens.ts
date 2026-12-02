// Traffic lens overlay (M4 part 4): every road of network.bin drawn as a line coloured by the macro
// flow's volume/capacity at the clock hour (macro_flows.bin, an estimate calibrated to TSK counts).
// The two directions of a two-way road sit 2.5 m apart. Loaded on first use; heights come from the
// drawn terrain (filled in as tiles arrive) or the deck height of bridge vertices.
import * as THREE from 'three';
import { fetchBinary } from '../data/decode';
import { decodeMacro } from '../sim/data/macro';
import { decodeNetwork, EDGE_ONEWAY, EDGE_TUNNEL, type NetworkData } from '../sim/data/network';
import type { MacroFlows } from '../sim/traffic/demand';

/** Lane capacity (veh/h) by road class 1–9: the values of the pipeline's demand model (estimates). */
const LANE_CAPACITY = [0, 1800, 1800, 800, 700, 600, 600, 450, 300, 300];
/** Volume/capacity bins and their colours (colour-blind safe, light to dark). */
export const TRAFFIC_BINS = [0.3, 0.6, 0.85];
export const TRAFFIC_COLORS = ['#56B4E9', '#009E73', '#E69F00', '#D55E00'];
const SIDE_M = 1.25;
const LIFT_M = 1.2;

export class TrafficLens {
  readonly lines: THREE.LineSegments;
  private net: NetworkData | null = null;
  private macro: MacroFlows | null = null;
  private loading: Promise<void> | null = null;
  /** Per line vertex: the scene x, z and the deck height (NaN = terrain). */
  private vx = new Float32Array(0);
  private vz = new Float32Array(0);
  private vy = new Float32Array(0);
  /** Per line vertex: the directed link it belongs to. */
  private vLink = new Int32Array(0);
  private missing = 0;
  private hour = -1;
  private lastFill = 0;

  constructor(
    private readonly urls: { network?: string; macro?: string },
    private readonly ground: (x: number, z: number) => number,
  ) {
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, depthWrite: false });
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), mat);
    this.lines.visible = false;
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 5;
    this.lines.name = 'traffic-lens';
  }

  /** Called every frame: shows or hides the overlay, recolours on a new hour, fills in heights. */
  update(on: boolean, hour: number, now: number): void {
    if (!on) {
      this.lines.visible = false;
      return;
    }
    if (!this.net) {
      this.loading ??= this.load();
      return;
    }
    this.lines.visible = true;
    const h = Math.floor(hour) % 24;
    if (h !== this.hour) this.colour(h);
    if (this.missing > 0 && now - this.lastFill > 1000) this.fillHeights(now);
  }

  private async load(): Promise<void> {
    if (!this.urls.network) return;
    try {
      const net = decodeNetwork(await fetchBinary(this.urls.network));
      const E = net.edgeFrom.length;
      if (this.urls.macro) this.macro = decodeMacro(await fetchBinary(this.urls.macro), 2 * E);
      this.build(net);
      this.net = net;
    } catch (err) {
      console.warn('traffic lens data not loaded', err);
    }
  }

  private build(net: NetworkData): void {
    const E = net.edgeFrom.length;
    let segs = 0;
    for (let e = 0; e < E; e++) {
      if (net.edgeFlags[e]! & EDGE_TUNNEL) continue;
      const n = net.vertStart[e + 1]! - net.vertStart[e]! - 1;
      segs += n * (net.edgeFlags[e]! & EDGE_ONEWAY ? 1 : 2);
    }
    const V = segs * 2;
    this.vx = new Float32Array(V);
    this.vz = new Float32Array(V);
    this.vy = new Float32Array(V);
    this.vLink = new Int32Array(V);
    let k = 0;
    for (let e = 0; e < E; e++) {
      if (net.edgeFlags[e]! & EDGE_TUNNEL) continue;
      const oneway = (net.edgeFlags[e]! & EDGE_ONEWAY) !== 0;
      for (let d = 0; d < (oneway ? 1 : 2); d++) {
        const off = oneway ? 0 : SIDE_M;
        for (let i = net.vertStart[e]!; i + 1 < net.vertStart[e + 1]!; i++) {
          let dx = net.vx[i + 1]! - net.vx[i]!;
          let dz = net.vz[i + 1]! - net.vz[i]!;
          if (d) {
            dx = -dx;
            dz = -dz;
          }
          const len = Math.hypot(dx, dz) || 1;
          // right of the direction of travel: (−dz, dx)
          const ox = (-dz / len) * off;
          const oz = (dx / len) * off;
          for (const j of [i, i + 1]) {
            this.vx[k] = net.vx[j]! + ox;
            this.vz[k] = net.vz[j]! + oz;
            this.vy[k] = net.vy[j]!;
            this.vLink[k] = 2 * e + d;
            k++;
          }
        }
      }
    }
    const g = this.lines.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(V * 3), 3));
    this.missing = V;
    this.fillHeights(0);
    this.hour = -1;
  }

  /** Heights for vertices still without one (tiles load as the camera moves). */
  private fillHeights(now: number): void {
    this.lastFill = now;
    const pos = this.lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    let missing = 0;
    for (let k = 0; k < this.vx.length; k++) {
      if (a[k * 3 + 1] !== 0) continue;
      const x = this.vx[k]!;
      const z = this.vz[k]!;
      const y = Number.isNaN(this.vy[k]!) ? this.ground(x, z) : this.vy[k]!;
      if (Number.isNaN(y)) {
        missing++;
        continue;
      }
      a[k * 3] = x;
      a[k * 3 + 1] = y + LIFT_M;
      a[k * 3 + 2] = z;
    }
    this.missing = missing;
    pos.needsUpdate = true;
  }

  private colour(h: number): void {
    const net = this.net!;
    this.hour = h;
    const col = this.lines.geometry.getAttribute('color') as THREE.BufferAttribute;
    const a = col.array as Float32Array;
    const c = new THREE.Color();
    const pal = TRAFFIC_COLORS.map((hex) => new THREE.Color(hex));
    const grey = new THREE.Color('#8a8a8a');
    const L = 2 * net.edgeFrom.length;
    for (let k = 0; k < this.vLink.length; k++) {
      const l = this.vLink[k]!;
      const e = l >> 1;
      if (!this.macro) c.copy(grey);
      else {
        const lanes = Math.max(1, (l & 1 ? net.lanesBwd[e] : net.lanesFwd[e]) ?? 1);
        const cap = (LANE_CAPACITY[net.edgeCls[e]!] ?? 300) * lanes;
        const vc = this.macro.flow[h * L + l]! / cap;
        let b = 0;
        while (b < TRAFFIC_BINS.length && vc >= TRAFFIC_BINS[b]!) b++;
        c.copy(pal[b]!);
      }
      a[k * 3] = c.r;
      a[k * 3 + 1] = c.g;
      a[k * 3 + 2] = c.b;
    }
    col.needsUpdate = true;
  }

  dispose(): void {
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
  }
}
