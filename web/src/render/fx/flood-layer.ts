// The flood on screen (M6 Part 5): floodwater from flood.bin (the 5 m cells that can get wet, each
// with the discharge that wets it without and with the barriers; its surface: flood-water.ts). The mobile
// flood barriers are instanced panels along their lines that rise section by section with the deployment's
// progress. Both fade in and out (blend-detail rule). 2 draws while there is a flood, none otherwise,
// and one for the mud it leaves (mud-layer.ts).
import * as THREE from 'three';
import { fetchBinary } from '../../data/decode';
import { decodeFlood, wseAt, type FloodData } from '../../sim/data/flood';
import { floodPanels, PANEL_M } from '../../sim/data/flood-panels';
import { builtShare, floodSections, type FloodSections } from '../../sim/data/flood-sections';
import { EVENT, FLOOD_ITEM, type SimEvent } from '../../sim/protocol';
import type { TileManager } from '../tiles/tile-manager';
import { panelShape } from './flood-panel';
import { FloodWater } from './flood-water';
import { MudLayer, type Washers } from './mud-layer';

/** Fades at this rate (1/s). */
const EASE = 1.2;
/** A panel stands at least this high over the street (m), its foot this far down in it. */
const LEAST_M = 1.1;
const FOOT_M = 0.3;
const CHECK_N = 40;

export class FloodLayer {
  private d: FloodData | null = null;
  private mud: MudLayer | null = null;
  private water: FloodWater | null = null;
  private panels: THREE.InstancedMesh | null = null;
  private shownQ = -1;
  private shownUp = -1;
  private sec: FloodSections | null = null;
  private alpha = 0;
  private q = 0;
  private progress = 0;
  /** Per section: the share built when the water came over it. */
  private readonly lostAt: number[] = [];
  /** Bits of the barrier sections that stand, and of those the water beat. */
  private secUp = 0;
  private secLost = 0;
  private rev = -1;
  /** Panels: centre x, z, direction, and ground (NaN until its tile is in), per panel. */
  private px: Float32Array = new Float32Array(0);
  private pz: Float32Array = new Float32Array(0);
  private pa: Float32Array = new Float32Array(0);
  private pSec: Int8Array = new Int8Array(0);
  /** Where along its section a panel stands (0–1): they rise in this order. */
  private pAt: Float32Array = new Float32Array(0);
  private pTop: Float32Array = new Float32Array(0);
  private pGround = new Float32Array(0);
  private pShown = new Float32Array(0);
  /** The ground under the panels is looked up again all the time, a few per frame: a finer tile came in. */
  private pNext = 0;
  private pKey = '';
  private pMoving = false;
  private readonly m = new THREE.Matrix4();
  private readonly qt = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private disposed = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly url: string | undefined,
  ) {}

  private asked = false;
  /** Reads the flood's file: once a flood begins, or the lens of the floods is chosen. */
  private load(): void {
    if (!this.url || this.asked) return;
    this.asked = true;
    void fetchBinary(this.url)
      .then((buf) => {
        if (!this.disposed) this.build(decodeFlood(buf));
      })
      .catch((err) => console.warn('flood layer not loaded', err));
  }

  /** The flood model, once loaded (area-lens.ts). */
  get data(): FloodData | null {
    this.load();
    return this.d;
  }

  /** Builds the water cells and the barrier panels once the data is in. */
  private build(d: FloodData): void {
    this.d = d;
    this.sec = floodSections(d);
    this.mud = new MudLayer(this.scene, this.tiles, d);
    const mud = this.mud;
    this.water = new FloodWater(this.scene, d, this.sec, (i) => mud.reach(i));

    // the mobile barrier's panels (sim/data/flood-panels.ts)
    const F = floodPanels(d, this.sec);
    const P = F.n;
    if (P) {
      this.px = F.x;
      this.pz = F.z;
      this.pa = F.a;
      this.pTop = F.top;
      this.pSec = F.sec;
      this.pAt = F.at;
      this.pGround = new Float32Array(P).fill(NaN);
      this.pShown = new Float32Array(P);
      const box = panelShape();
      const pm = new THREE.MeshLambertMaterial({ vertexColors: true });
      const panels = new THREE.InstancedMesh(box, pm, P);
      panels.name = 'fx-barriers';
      panels.count = 0;
      panels.visible = false;
      this.panels = panels;
      this.scene.add(panels);
    }
    this.rev = -1;
  }

  /** `time`: the game clock (ms); x, z: where the camera looks (the mud near it is drawn). */
  update(
    now: number,
    dt: number,
    events: readonly SimEvent[],
    rev: number,
    time: number,
    x: number,
    z: number,
    washers: Washers,
  ): void {
    if (!this.asked && events.some((e) => e.kind === EVENT.flood)) this.load();
    if (!this.d || !this.water) return;
    if (rev !== this.rev) {
      this.rev = rev;
      let q = 0;
      let progress = 0;
      let up = false;
      let secUp = 0;
      let secLost = 0;
      for (const e of events) {
        if (e.kind !== EVENT.flood) continue;
        q = e.items[0] ?? 0;
        progress = e.items[1] ?? 0;
        up = (e.items[2] ?? 0) > 0;
        secUp = e.items[FLOOD_ITEM.up] ?? 0;
        secLost = e.items[FLOOD_ITEM.lost] ?? 0;
      }
      this.q = q;
      this.progress = progress;
      this.secUp = secUp;
      this.secLost = secLost;
      if (q > 0 && (q !== this.shownQ || secUp !== this.shownUp)) {
        this.shownQ = q;
        this.shownUp = secUp;
        this.water.set(q, secUp, up);
      }
    }
    const target = this.q >= this.d.q[0]! * 0.8 ? 1 : 0;
    this.alpha += Math.sign(target - this.alpha) * Math.min(Math.abs(target - this.alpha), EASE * dt);
    this.water.update(now, dt, this.alpha);
    this.mud!.update(target > 0, time, x, z, washers);
    this.updatePanels(dt);
  }

  /** The discharge shown (m³/s, 0: no flood). */
  get discharge(): number {
    return this.q;
  }

  /** How far the flood lifts the river at (x, z), whose usual level is y (m). */
  riseAt(x: number, y: number, z: number): number {
    const d = this.d;
    if (!d || this.alpha <= 0) return 0;
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < d.chainX.length; c++) {
      const e = (d.chainX[c]! - x) ** 2 + (d.chainZ[c]! - z) ** 2;
      if (e < bestD) {
        bestD = e;
        best = c;
      }
    }
    return this.alpha * Math.max(0, wseAt(d, best, this.shownQ) - y);
  }

  /** Panels rise in order along each section as it is built (and sink when it is taken down or given up). */
  private updatePanels(dt: number): void {
    const panels = this.panels;
    if (!panels) return;
    const P = this.px.length;
    this.checkGround();
    const key = `${this.progress}|${this.secLost}|${this.secUp}`;
    if (key === this.pKey && !this.pMoving) return;
    this.pKey = key;
    const S = this.sec!;
    const share = Array.from({ length: S.n }, (_, k) =>
      this.secUp & (1 << k) ? 1 : builtShare(S, k, this.progress),
    );
    // a section the water beat keeps the panels it had: they stand in the water (they used to sink, and a
    // big flood showed no barriers at all)
    for (let k = 0; k < S.n; k++)
      if (!(this.secLost & (1 << k))) this.lostAt[k] = share[k]!;
      else share[k] = this.lostAt[k] = Math.min(this.lostAt[k] ?? 0, share[k]!);
    this.pMoving = false;
    let count = 0;
    for (let i = 0; i < P; i++) {
      const target = this.pAt[i]! <= (share[this.pSec[i]!] ?? 0) ? 1 : 0;
      const sh = this.pShown[i]!;
      if (sh === 0 && target === 0) continue;
      const ns = sh + Math.sign(target - sh) * Math.min(Math.abs(target - sh), EASE * dt);
      if (ns !== target) this.pMoving = true;
      this.pShown[i] = ns;
      if (ns <= 0) continue;
      let g = this.pGround[i]!;
      if (Number.isNaN(g)) {
        g = this.groundAt(i);
        if (Number.isNaN(g)) {
          this.pMoving = true;
          continue;
        }
        this.pGround[i] = g;
      }
      const h = Math.max(LEAST_M, this.pTop[i]! - g);
      this.qt.setFromAxisAngle(this.up, this.pa[i]!);
      this.v.set(this.px[i]!, g - FOOT_M, this.pz[i]!);
      this.s.set(1, (h + FOOT_M) * ns, 1);
      this.m.compose(this.v, this.qt, this.s);
      panels.setMatrixAt(count++, this.m);
    }
    panels.count = count;
    panels.visible = count > 0;
    if (count) panels.instanceMatrix.needsUpdate = true;
  }

  /** The highest ground under panel i, its middle or an end (it sank into a street that slopes), or NaN. */
  private groundAt(i: number): number {
    const c = (Math.cos(this.pa[i]!) * PANEL_M) / 2;
    const s = (-Math.sin(this.pa[i]!) * PANEL_M) / 2;
    const x = this.px[i]!;
    const z = this.pz[i]!;
    const T = this.tiles;
    return Math.max(T.heightAt(x, z), T.heightAt(x - c, z - s), T.heightAt(x + c, z + s));
  }

  private checkGround(): void {
    const P = this.px.length;
    for (let k = 0; k < Math.min(CHECK_N, P); k++) {
      const i = (this.pNext = (this.pNext + 1) % P);
      const was = this.pGround[i]!;
      if (Number.isNaN(was)) continue;
      const g = this.groundAt(i);
      if (Number.isNaN(g) || Math.abs(g - was) < 0.03) continue;
      this.pGround[i] = g;
      this.pMoving = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.mud?.dispose();
    this.water?.dispose();
    for (const m of [this.panels]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
