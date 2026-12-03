// Editor: the graphs the simulation moves on, drawn as lines around the view target. Vehicles
// (network.bin): roads by direction (one-way in orange, two-way in yellow), tram tracks red, tunnels
// purple, bridges blue. People (peds.bin): sidewalks and paths cyan, crossings white, steps green.
// The lines are drawn through buildings and terrain (no depth test), so tunnels and hidden paths show.
import * as THREE from 'three';
import { fetchBinary } from '../../data/decode';
import {
  decodeNetwork,
  EDGE_BRIDGE,
  EDGE_ONEWAY,
  EDGE_TRAM,
  EDGE_TUNNEL,
  type NetworkData,
} from '../../sim/data/network';
import { decodePeds, WALK } from '../../sim/data/peds';
import { EDGE_REMOVED, editNetwork } from '../../sim/data/edit-network';
import type { LineEdit } from '../../edits/lines';

export interface GraphUrls {
  network?: string;
  peds?: string;
}

const RADIUS_M = 700;
/** Rebuild when the target moved this far from the last build (m). */
const REBUILD_M = 250;
const LIFT_M = 0.6;

const C_ONEWAY = new THREE.Color(0xff9a2e);
const C_TWOWAY = new THREE.Color(0xffe04a);
const C_TRAM = new THREE.Color(0xff3b3b);
const C_TUNNEL = new THREE.Color(0xb36bff);
const C_BRIDGE = new THREE.Color(0x4aa8ff);
const C_WALK = new THREE.Color(0x3fe0e0);
const C_CROSS = new THREE.Color(0xffffff);
const C_STEPS = new THREE.Color(0x5fe36a);

export class GraphOverlay {
  readonly group = new THREE.Group();
  /** The car network with the road edits applied (base: as published). */
  private net: NetworkData | null = null;
  private base: NetworkData | null = null;
  private lineEdits: readonly LineEdit[] = [];
  private peds: NetworkData | null = null;
  private loading: Promise<void> | null = null;
  private lastX = NaN;
  private lastZ = NaN;
  private lines: THREE.LineSegments | null = null;
  showVehicles = true;
  showPeople = true;

  constructor(
    private readonly urls: GraphUrls,
    private readonly heightAt: (x: number, z: number) => number,
  ) {
    this.group.visible = false;
    this.group.renderOrder = 10;
  }

  get visible(): boolean {
    return this.group.visible;
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
    if (on) this.lastX = NaN; // rebuild at the next update
  }

  /** Rebuild the lines around (x, z) when needed (call each frame while visible). */
  update(x: number, z: number): void {
    if (!this.group.visible) return;
    if (!this.net && !this.peds) {
      this.loading ??= this.load();
      return;
    }
    if (Math.hypot(x - this.lastX, z - this.lastZ) < REBUILD_M) return;
    this.lastX = x;
    this.lastZ = z;
    this.rebuild(x, z);
  }

  /** The car network with the road edits (loaded on first use). */
  async network(): Promise<NetworkData | null> {
    this.loading ??= this.load();
    await this.loading;
    return this.net;
  }

  /** The road edits changed: the drawn graph and network() follow them. */
  setLineEdits(lines: readonly LineEdit[]): void {
    this.lineEdits = lines;
    if (this.base) this.net = editNetwork(this.base, lines);
    this.lastX = NaN;
  }

  /** Force a rebuild (the terrain under the lines changed, or a layer was switched). */
  refresh(): void {
    this.lastX = NaN;
  }

  private async load(): Promise<void> {
    const [n, p] = await Promise.all([
      this.urls.network ? fetchBinary(this.urls.network).then(decodeNetwork) : null,
      this.urls.peds ? fetchBinary(this.urls.peds).then((b) => decodePeds(b).net) : null,
    ]);
    this.base = n;
    this.net = n ? editNetwork(n, this.lineEdits) : null;
    this.peds = p;
    this.lastX = NaN;
  }

  private rebuild(cx: number, cz: number): void {
    const pos: number[] = [];
    const col: number[] = [];
    const add = (g: NetworkData, colour: (e: number) => THREE.Color) => {
      for (let e = 0; e < g.edgeFrom.length; e++) {
        const a = g.vertStart[e]!;
        const b = g.vertStart[e + 1]!;
        // skip edges whose first vertex is far (edges are short)
        if (Math.hypot(g.vx[a]! - cx, g.vz[a]! - cz) > RADIUS_M) continue;
        if (g === this.net && g.edgeFlags[e]! & EDGE_REMOVED) continue;
        const c = colour(e);
        for (let k = a; k < b - 1; k++) {
          for (const v of [k, k + 1]) {
            const y = Number.isNaN(g.vy[v]!) ? this.heightAt(g.vx[v]!, g.vz[v]!) : g.vy[v]!;
            pos.push(g.vx[v]!, (Number.isNaN(y) ? 0 : y) + LIFT_M, g.vz[v]!);
            col.push(c.r, c.g, c.b);
          }
        }
      }
    };
    const net = this.net;
    if (net && this.showVehicles)
      add(net, (e) => {
        const f = net.edgeFlags[e]!;
        if (f & EDGE_TUNNEL) return C_TUNNEL;
        if (f & EDGE_BRIDGE) return C_BRIDGE;
        if (f & EDGE_TRAM) return C_TRAM;
        return f & EDGE_ONEWAY ? C_ONEWAY : C_TWOWAY;
      });
    const peds = this.peds;
    if (peds && this.showPeople)
      add(peds, (e) => {
        const t = peds.edgeCls[e]!;
        if (t === WALK.crossing) return C_CROSS;
        if (t === WALK.steps) return C_STEPS;
        return C_WALK;
      });
    if (this.lines) {
      this.group.remove(this.lines);
      this.lines.geometry.dispose();
      (this.lines.material as THREE.Material).dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.LineBasicMaterial({
      vertexColors: true,
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    this.lines = new THREE.LineSegments(g, m);
    this.lines.renderOrder = 10;
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
  }

  dispose(): void {
    if (this.lines) {
      this.lines.geometry.dispose();
      (this.lines.material as THREE.Material).dispose();
    }
  }
}
