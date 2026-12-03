// The in-browser world editor (opened with ?edit; user request 2026-12-03): terrain brushes, building
// removal and scaling, vehicles spawned on the nearest road, and the movement graphs drawn over the
// city. Edits go to the edits store (edits/store.ts), which re-meshes the touched tiles. A tool that
// uses the left button takes it from the camera (left-drag pans otherwise); right-drag still rotates.
import * as THREE from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { EditStore } from '../../edits/store';
import type { TerrainOp } from '../../edits/model';
import type { Interaction } from '../interaction';
import type { TileManager } from '../tiles/tile-manager';
import { GraphOverlay, type GraphUrls } from './graph-overlay';
import { LINE_TOOLS, LineTools, type LineToolId } from './line-tool';
import { BUILDING_TOOLS, BuildingTools, type BuildingEvent, type BuildingToolId } from './building-tools';

export type Tool =
  | 'inspect'
  | 'raise'
  | 'lower'
  | 'smooth'
  | 'level'
  | 'delete'
  | 'restore'
  | 'wider'
  | 'narrower'
  | 'taller'
  | 'shorter'
  | 'spawn'
  | LineToolId
  | BuildingToolId;

const BRUSHES: readonly Tool[] = ['raise', 'lower', 'smooth', 'level'];
/** A held brush adds a dab this often (ms), and the touched tiles are meshed again this often. */
const DAB_MS = 90;
const FLUSH_MS = 400;
const SCALE_STEP = 1.1;
const HEIGHT_STEP = 1.15;
const RING_SEGMENTS = 64;

export interface InspectInfo {
  x: number;
  z: number;
  ground: number;
  building: number | null;
}

export class EditorController {
  tool: Tool = 'inspect';
  /** Brush radius (m) and amount (m per dab for raise / lower; 0.05–1 strength for smooth / level). */
  radius = 25;
  amount = 0.5;
  spawnKind = 1;
  readonly graph: GraphOverlay;
  /** Called with what is under the cursor on a click with the inspect tool, and after each action. */
  onInfo: (info: InspectInfo, event: 'inspect' | 'spawn' | 'building' | 'line') => void = () => {};
  /** Called after a click with a building tool (look, passages, paintings). */
  onBuilding: (event: BuildingEvent) => void = () => {};
  /** Look, passage and painting tools (render/editor/building-tools.ts). */
  readonly buildings: BuildingTools;
  /** Road and rail tools (render/editor/line-tool.ts). */
  readonly lines: LineTools;
  private readonly ring: THREE.LineLoop;
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private held = false;
  private lastDab = 0;
  private lastFlush = 0;
  private levelY = 0;
  private cursor: { x: number; z: number } | null = null;
  private pointer = { x: 0, y: 0 };
  private readonly savedLeft: number | null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly controls: MapControls,
    private readonly tiles: TileManager,
    private readonly interaction: Interaction,
    private readonly store: EditStore,
    private readonly spawn: (kind: number, x: number, z: number) => void,
    scene: THREE.Scene,
    urls: GraphUrls,
  ) {
    this.savedLeft = (controls.mouseButtons.LEFT as number | null) ?? null;
    this.graph = new GraphOverlay(urls, (x, z) => tiles.heightAt(x, z));
    scene.add(this.graph.group);
    this.lines = new LineTools(scene, tiles, store, this.graph);
    this.buildings = new BuildingTools(camera, tiles, interaction, store);
    store.onLines((l) => this.graph.setLineEdits(l));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(RING_SEGMENTS * 3), 3));
    this.ring = new THREE.LineLoop(
      g,
      new THREE.LineBasicMaterial({ color: 0xffd34a, depthTest: false, transparent: true }),
    );
    this.ring.renderOrder = 11;
    this.ring.frustumCulled = false;
    this.ring.visible = false;
    scene.add(this.ring);
    canvas.addEventListener('pointerdown', this.onDown, { capture: true });
    canvas.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('dblclick', this.onDouble);
    window.addEventListener('keydown', this.onKey, { capture: true });
  }

  setTool(t: Tool): void {
    this.lines.cancel();
    this.tool = t;
    // tools that click or paint take the left button from the camera
    (this.controls.mouseButtons as { LEFT: number | null }).LEFT = t === 'inspect' ? this.savedLeft : null;
  }

  private isBrush(): boolean {
    return BRUSHES.includes(this.tool);
  }

  private lineTool(): LineToolId | null {
    return LINE_TOOLS.includes(this.tool) ? (this.tool as LineToolId) : null;
  }

  private readonly onDouble = (): void => {
    const t = this.lineTool();
    if (t && this.lines.finish(t)) this.edited();
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    const t = this.lineTool();
    const el = e.target as HTMLElement | null;
    if (!t || (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName))) return;
    if (e.key !== 'Enter' && e.key !== 'Escape' && e.key !== 'Backspace') return;
    // before the map's own keys (Enter selects the building at the centre, Esc clears it)
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Enter' && this.lines.finish(t)) this.edited();
    else if (e.key === 'Escape') this.lines.cancel();
    else this.lines.dropPoint();
  };

  private edited(): void {
    this.graph.refresh();
    this.onInfo({ x: NaN, z: NaN, ground: NaN, building: null }, 'line');
  }

  /** Per frame: graph lines around the view target, the brush ring under the cursor, held brushes. */
  frame(now: number, targetX: number, targetZ: number): void {
    this.graph.update(targetX, targetZ);
    const lt = this.lineTool();
    if (this.isBrush() || this.tool === 'spawn' || lt)
      this.cursor = this.groundAt(this.pointer.x, this.pointer.y);
    this.lines.frame(lt, now, this.cursor);
    this.ring.visible = this.isBrush() && this.cursor !== null;
    if (this.ring.visible) this.placeRing(this.cursor!.x, this.cursor!.z);
    if (this.held && this.isBrush() && this.cursor && now - this.lastDab >= DAB_MS) {
      this.lastDab = now;
      this.dab(this.cursor.x, this.cursor.z);
    }
    if (this.held && now - this.lastFlush >= FLUSH_MS) {
      this.lastFlush = now;
      this.store.flush();
    }
  }

  private readonly onMove = (e: PointerEvent): void => {
    const r = this.canvas.getBoundingClientRect();
    this.pointer = {
      x: ((e.clientX - r.left) / r.width) * 2 - 1,
      y: -((e.clientY - r.top) / r.height) * 2 + 1,
    };
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    if (this.tool === 'inspect') {
      this.onMove(e);
      this.inspect(e);
      return;
    }
    e.stopImmediatePropagation(); // no building selection, no camera pan
    this.onMove(e);
    const p = this.groundAt(this.pointer.x, this.pointer.y);
    if (this.isBrush()) {
      if (!p) return;
      this.store.begin();
      this.levelY = this.tiles.heightAt(p.x, p.z);
      this.held = true;
      this.lastDab = 0;
      return;
    }
    const lt = this.lineTool();
    if (lt) {
      if (p) this.lines.down(lt, p);
      if (p && lt === 'cut') this.edited();
      return;
    }
    if (BUILDING_TOOLS.includes(this.tool)) {
      this.onBuilding(this.buildings.click(this.tool as BuildingToolId, e, this.pointer.x, this.pointer.y));
      return;
    }
    if (this.tool === 'spawn') {
      if (p) {
        this.spawn(this.spawnKind, p.x, p.z);
        this.onInfo({ x: p.x, z: p.z, ground: this.tiles.heightAt(p.x, p.z), building: null }, 'spawn');
      }
      return;
    }
    const sel = this.interaction.pickAt(e.clientX, e.clientY);
    if (!sel || sel.id < 0) return;
    const cur = this.store.edits.buildings[String(sel.id)] ?? {};
    const patch =
      this.tool === 'delete'
        ? { del: true }
        : this.tool === 'restore'
          ? null
          : this.tool === 'wider' || this.tool === 'narrower'
            ? { s: (cur.s ?? 1) * (this.tool === 'wider' ? SCALE_STEP : 1 / SCALE_STEP) }
            : { h: (cur.h ?? 1) * (this.tool === 'taller' ? HEIGHT_STEP : 1 / HEIGHT_STEP) };
    this.store.setBuilding(sel.id, sel.tx, sel.tz, patch);
    this.onInfo({ x: NaN, z: NaN, ground: NaN, building: sel.id }, 'building');
  };

  private readonly onUp = (): void => {
    const lt = this.lineTool();
    if (lt && this.lines.up(lt, this.groundAt(this.pointer.x, this.pointer.y))) this.edited();
    if (!this.held) return;
    this.held = false;
    this.store.flush();
    this.graph.refresh();
  };

  private inspect(e: PointerEvent): void {
    const p = this.groundAt(this.pointer.x, this.pointer.y);
    const sel = this.interaction.pickAt(e.clientX, e.clientY);
    if (p)
      this.onInfo(
        { x: p.x, z: p.z, ground: this.tiles.heightAt(p.x, p.z), building: sel?.id ?? null },
        'inspect',
      );
  }

  private dab(x: number, z: number): void {
    const op = this.tool as TerrainOp;
    const r = this.radius;
    if (op === 'raise' || op === 'lower') {
      this.store.addStroke({ op, x: rnd(x), z: rnd(z), r, a: this.amount }, false);
      return;
    }
    const a = Math.min(1, Math.max(0.05, this.amount));
    if (op === 'level') {
      this.store.addStroke({ op, x: rnd(x), z: rnd(z), r, a, y: rnd(this.levelY) }, false);
      return;
    }
    // smooth: towards the plane fitted to the ground under the brush now
    let n = 0;
    let sy = 0;
    let sxy = 0;
    let szy = 0;
    let sxx = 0;
    let szz = 0;
    for (let j = -3; j <= 3; j++)
      for (let i = -3; i <= 3; i++) {
        const dx = (i / 3) * r * 0.9;
        const dz = (j / 3) * r * 0.9;
        if (dx * dx + dz * dz > r * r) continue;
        const y = this.tiles.heightAt(x + dx, z + dz);
        if (Number.isNaN(y)) continue;
        n++;
        sy += y;
        sxy += dx * y;
        szy += dz * y;
        sxx += dx * dx;
        szz += dz * dz;
      }
    if (!n) return;
    const my = sy / n;
    // the sample grid is symmetric about the centre, so the slopes decouple
    const gx = sxx ? sxy / sxx : 0;
    const gz = szz ? szy / szz : 0;
    this.store.addStroke({ op, x: rnd(x), z: rnd(z), r, a, y: rnd(my), gx: rnd4(gx), gz: rnd4(gz) }, false);
  }

  /** Ground point under normalised device coordinates (marching the view ray over the terrain). */
  groundAt(nx: number, ny: number): { x: number; z: number } | null {
    this.ndc.set(nx, ny);
    this.ray.setFromCamera(this.ndc, this.camera);
    const o = this.ray.ray.origin;
    const d = this.ray.ray.direction;
    let prev = 0;
    for (let t = 2; t < 8000; t += Math.max(2, t * 0.01)) {
      const x = o.x + d.x * t;
      const z = o.z + d.z * t;
      const h = this.tiles.heightAt(x, z);
      if (Number.isNaN(h)) {
        prev = t;
        continue;
      }
      if (o.y + d.y * t <= h) {
        let lo = prev;
        let hi = t;
        for (let k = 0; k < 10; k++) {
          const m = (lo + hi) / 2;
          const hm = this.tiles.heightAt(o.x + d.x * m, o.z + d.z * m);
          if (o.y + d.y * m <= hm) hi = m;
          else lo = m;
        }
        return { x: o.x + d.x * hi, z: o.z + d.z * hi };
      }
      prev = t;
    }
    return null;
  }

  private placeRing(x: number, z: number): void {
    const a = this.ring.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < RING_SEGMENTS; k++) {
      const t = (k / RING_SEGMENTS) * Math.PI * 2;
      const px = x + Math.cos(t) * this.radius;
      const pz = z + Math.sin(t) * this.radius;
      const h = this.tiles.heightAt(px, pz);
      a.setXYZ(k, px, (Number.isNaN(h) ? 0 : h) + 0.4, pz);
    }
    a.needsUpdate = true;
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onDown, { capture: true });
    this.canvas.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('dblclick', this.onDouble);
    window.removeEventListener('keydown', this.onKey, { capture: true });
    this.lines.dispose();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
    this.graph.dispose();
  }
}

const rnd = (v: number) => Math.round(v * 100) / 100;
const rnd4 = (v: number) => Math.round(v * 10000) / 10000;
