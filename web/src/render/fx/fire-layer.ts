// Fires on screen (M6 Part 4; flames anew 2026-12-22, user: "fire needs to be more satisfying and scary
// at the same time"): two instanced meshes (2 draws while anything burns or smoulders, none otherwise) and
// the charred tint of the buildings in a fire (record flag bit 2, materials.ts). The worker sends the
// active events (sim/events/board.ts). Each burning building gets fixed slots at its real windows and on
// its real roof (fire-spots.ts): the fire starts in one window, takes those above and beside it as the
// heat grows, and breaks through the roof. At each window the room glows, tongues lean out and balls of
// fire roll up from them; embers fly and the light falls on the street (flame-material.ts). Strengths are
// eased, so everything fades in and out (blend-detail rule); the CPU touches a site's slots only while they change.
import * as THREE from 'three';
import { EVENT, FIRE_ITEM, JET_ROW, type SimEvent } from '../../sim/protocol';
import type { TileManager } from '../tiles/tile-manager';
import type { TileView } from '../tiles/tile-view';
import { FLAME, flameMaterial, smokeMaterial } from './flame-material';
import { fract, roofSpots, windowSpots, type FireSpot } from './fire-spots';
import { outlines } from './spray-layer';

/** Windows and roof spots a building burns at, and the quads at each. */
const WINDOWS = 14;
const ROOFS = 7;
const AT_WINDOW = [FLAME.window, FLAME.tongue, FLAME.tongue, FLAME.ball, FLAME.ball, FLAME.ball] as const;
const AT_ROOF = [FLAME.tongue, FLAME.tongue, FLAME.ball, FLAME.ball, FLAME.ball] as const;
const EMBERS = 24;
const LIGHTS = 2;
const ROOF0 = WINDOWS * AT_WINDOW.length;
const EMBER0 = ROOF0 + ROOFS * AT_ROOF.length;
const LIGHT0 = EMBER0 + EMBERS;
const FLAME_PER = LIGHT0 + LIGHTS;
/** Smoke: the first ones out of the windows, the rest over the roof. */
const SMOKE_PER = 24;
const SMOKE_WINDOWS = 10;
/** Burning buildings drawn at once (the rest still tint). */
const MAX_SITES = 14;
/** Strength eases towards its target at this rate (1/s): about 1.5 s to fade. */
const EASE = 2;
/** Wind until M7 weather: a fixed westerly drift (towards +x, east), m per metre risen. */
const WIND = new THREE.Vector2(0.35, -0.08);
const FLAG_DAMAGE = 2;
/** The fire is through the roof from this heat, all over it at the second. */
const ROOF_HEAT = 0.35;
const ROOF_FULL = 0.75;
/** A window with water on it burns this much weaker; it recovers over this long (s). */
const WET_CUT = 0.6;
const WET_S = 3;

interface Pool {
  mesh: THREE.InstancedMesh;
  per: number;
  base: Float32Array;
  param: Float32Array;
  dir: Float32Array;
  attrs: THREE.InstancedBufferAttribute[];
  /** Eased and target strength per quad. */
  cur: Float32Array;
  target: Float32Array;
}

interface Site {
  id: number;
  slot: number;
  heat: number;
  smoke: number;
  x: number;
  z: number;
  height: number;
  /** Half the footprint's side (m), as if square. */
  half: number;
  /** Ground under it (NaN: not placed yet). */
  y: number;
  live: boolean;
  /** Outline (x, z pairs; may be empty). */
  ring: number[];
  windows: FireSpot[];
  /** How wet each window is (1: a jet is on it now). */
  wet: Float32Array;
  /** Water on it (a jet aims at it): its smoke turns from black to grey and white. */
  water: boolean;
}

function pool(per: number, name: string, mat: THREE.Material): Pool {
  const cap = per * MAX_SITES;
  const geo = new THREE.PlaneGeometry(1, 1);
  const base = new Float32Array(cap * 4);
  const param = new Float32Array(cap * 4);
  const dir = new Float32Array(cap * 3);
  const attrs = [
    new THREE.InstancedBufferAttribute(base, 4),
    new THREE.InstancedBufferAttribute(param, 4),
    new THREE.InstancedBufferAttribute(dir, 3),
  ];
  ['aBase', 'aParam', 'aDir'].forEach((n, i) => {
    attrs[i]!.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(n, attrs[i]!);
  });
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  return { mesh, per, base, param, dir, attrs, cur: new Float32Array(cap), target: new Float32Array(cap) };
}

export class FireLayer {
  private readonly time = { value: 0 };
  private readonly flames = pool(FLAME_PER, 'fx-flames', flameMaterial(this.time, WIND));
  private readonly smoke = pool(SMOKE_PER, 'fx-smoke', smokeMaterial(this.time, WIND));
  private readonly sites: (Site | null)[] = new Array<Site | null>(MAX_SITES).fill(null);
  /** Buildings tinted (id → still in an event this update). */
  private readonly tinted = new Map<number, boolean>();
  /** Per site: eased whiteness of its smoke (0 black, 1 white steam). */
  private readonly white = new Float32Array(MAX_SITES);
  private rev = -1;

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
  ) {
    // the smoke first: the fire shines through it
    this.smoke.mesh.renderOrder = 2;
    this.flames.mesh.renderOrder = 3;
    scene.add(this.flames.mesh, this.smoke.mesh);
  }

  /** A tile (re)loaded: the tint again, and its fires at the windows drawn now. */
  onTile(v: TileView): void {
    for (const id of this.tinted.keys()) v.setFlag(v.indexOf(id), FLAG_DAMAGE, true);
    for (const s of this.sites) if (s && v.indexOf(s.id) >= 0) s.y = NaN;
  }

  update(now: number, dt: number, events: readonly SimEvent[], rev: number): void {
    if (rev !== this.rev) {
      this.rev = rev;
      this.apply(events);
    }
    let last = -1;
    this.time.value = (now / 1000) % 3600;
    const k = 1 - Math.exp(-EASE * dt);
    for (let i = 0; i < MAX_SITES; i++) {
      const s = this.sites[i];
      if (!s) continue;
      last = i;
      if (Number.isNaN(s.y)) {
        const y = this.tiles.heightAt(s.x, s.z);
        if (!Number.isNaN(y)) this.place(s, y);
      }
      let wet = false;
      for (let q = 0; q < s.wet.length; q++)
        if (s.wet[q]! > 0) {
          s.wet[q] = Math.max(0, s.wet[q]! - dt / WET_S);
          wet = true;
        }
      if (wet) this.targets(s);
      let live = this.ease(this.flames, i, k) || s.live;
      live = this.ease(this.smoke, i, k) || live;
      const was = this.white[i]!;
      this.white[i] = was + ((s.water ? 1 : 0) - was) * k * 0.3;
      if (Math.abs(this.white[i]! - was) > 1e-4) {
        for (let q = i * SMOKE_PER; q < (i + 1) * SMOKE_PER; q++)
          this.smoke.param[q * 4 + 3] = this.white[i]!;
        this.smoke.attrs[1]!.needsUpdate = true;
      }
      if (!live) this.sites[i] = null;
    }
    for (const p of [this.flames, this.smoke]) {
      p.mesh.count = (last + 1) * p.per;
      p.mesh.visible = last >= 0;
    }
  }

  /**
   * The burning window of building `id` a jet from the street plays on: of those within `off` m of the
   * stretch (ax, az)–(bx, bz) of its wall and no higher than `top` m over the ground, the `n`th strongest
   * (they take turns). Null: none burns there. `douse` it while water lands on it.
   */
  windowNear(
    id: number,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    off: number,
    top: number,
    n: number,
  ): number {
    const s = this.sites.find((q) => q?.id === id);
    if (!s || Number.isNaN(s.y)) return -1;
    const ex = bx - ax;
    const ez = bz - az;
    const l2 = ex * ex + ez * ez;
    let count = 0;
    let first = -1;
    for (let k = 0; k < s.windows.length; k++) {
      const w = s.windows[k]!;
      if (w.y - s.y > top || this.flames.target[s.slot * FLAME_PER + k * AT_WINDOW.length]! < 0.05) continue;
      const g = l2 > 0 ? Math.min(Math.max(((w.x - ax) * ex + (w.z - az) * ez) / l2, 0), 1) : 0;
      if (Math.hypot(w.x - ax - ex * g, w.z - az - ez * g) > off) continue;
      if (first < 0) first = k;
      if (count++ === n) return k;
    }
    return count ? this.windowNear(id, ax, az, bx, bz, off, top, n % count) : first;
  }

  windowOf(id: number, k: number): FireSpot | null {
    return this.sites.find((q) => q?.id === id)?.windows[k] ?? null;
  }

  douse(id: number, k: number): void {
    const s = this.sites.find((q) => q?.id === id);
    if (s && k < s.wet.length) s.wet[k] = 1;
  }

  /** New events: sites follow the buildings in fires, the tint follows the buildings in events. */
  private apply(events: readonly SimEvent[]): void {
    for (const id of this.tinted.keys()) this.tinted.set(id, false);
    for (const s of this.sites) if (s) s.live = false;
    for (const e of events) {
      if (e.kind !== EVENT.fire) continue;
      const it = e.items;
      const rings = outlines(e);
      const wet = new Set<number>();
      const J = e.jets ?? [];
      for (let q = 0; q + JET_ROW <= J.length; q += JET_ROW) if (J[q + 3]) wet.add(J[q + 2]!);
      for (let j = 0, item = 0; j + FIRE_ITEM <= it.length; j += FIRE_ITEM, item++) {
        const id = it[j]!;
        if (!this.tinted.has(id)) this.tint(id, true);
        this.tinted.set(id, true);
        const heat = it[j + 1]!;
        const smoke = it[j + 2]!;
        let s = this.sites.find((q) => q?.id === id) ?? null;
        if (!s && heat + smoke > 0) {
          const slot = this.sites.indexOf(null);
          if (slot < 0) continue;
          s = {
            id,
            slot,
            heat,
            smoke,
            x: it[j + 4]!,
            z: it[j + 5]!,
            height: it[j + 3]! || 12,
            half: Math.min(Math.sqrt(it[j + 7]! || 150) / 2, 22),
            y: NaN,
            live: true,
            ring: rings[item] ?? [],
            windows: [],
            wet: new Float32Array(WINDOWS),
            water: false,
          };
          this.white[slot] = 0;
          this.sites[slot] = s;
          for (const p of [this.flames, this.smoke]) {
            p.cur.fill(0, slot * p.per, (slot + 1) * p.per);
            p.target.fill(0, slot * p.per, (slot + 1) * p.per);
          }
        }
        if (!s) continue;
        s.live = heat + smoke > 0;
        s.heat = heat;
        s.smoke = smoke;
        s.water = wet.has(item);
      }
    }
    for (const [id, still] of this.tinted) {
      if (still) continue;
      this.tint(id, false);
      this.tinted.delete(id);
    }
    for (const s of this.sites) if (s) this.targets(s);
  }

  private tint(id: number, on: boolean): void {
    for (const v of this.tiles.views()) {
      const i = v.indexOf(id);
      if (i >= 0) v.setFlag(i, FLAG_DAMAGE, on);
    }
  }

  /** The quads of a site, at the windows and roof spots of its building as drawn; `y` is its ground. */
  private place(s: Site, y: number): void {
    s.y = y;
    s.windows = windowSpots(this.tiles, s.id, s.ring, y, s.height, WINDOWS);
    const roofs = roofSpots(this.tiles, s.id, s.x, s.z, s.half, y, s.height, ROOFS);
    const F = this.flames;
    const at = (i: number): number => fract(Math.sin((s.id % 9973) * 12.9898 + i * 78.233) * 43758.5453);
    const set = (
      p: Pool,
      q: number,
      o: FireSpot,
      py: number,
      a: number,
      b: number,
      c: number,
      lean: number,
    ) => {
      const i = s.slot * p.per + q;
      p.base.set([o.x, py, o.z, at(q)], i * 4);
      p.param[i * 4] = a;
      p.param[i * 4 + 1] = b;
      p.param[i * 4 + 3] = c;
      p.dir.set([o.nx, o.nz, lean], i * 3);
    };
    s.windows.forEach((w, k) => {
      AT_WINDOW.forEach((kind, j) => {
        const q = k * AT_WINDOW.length + j;
        const r = at(q + 500);
        const sill = w.y - w.h / 2;
        if (kind === FLAME.window) set(F, q, w, w.y, w.w, w.h, kind, 0);
        else if (kind === FLAME.tongue)
          set(
            F,
            q,
            w,
            sill + 0.15,
            w.w * (j === 1 ? 2.6 : 1.7),
            w.h * (j === 1 ? 2.7 : 1.6) + 2 * r,
            kind,
            0.7 + 0.5 * r,
          );
        else set(F, q, w, w.y + w.h * 0.25, w.w * (1.6 + 0.7 * r), 3.2 + 2.6 * r, kind, 1.2 + 0.6 * r);
      });
    });
    roofs.forEach((o, k) => {
      const big = Math.min(1.3, 0.75 + s.half / 25);
      AT_ROOF.forEach((kind, j) => {
        const q = ROOF0 + k * AT_ROOF.length + j;
        const r = at(q + 500);
        if (kind === FLAME.tongue) set(F, q, o, o.y - 0.4, (3 + 2 * r) * big, (4.5 + 3.5 * r) * big, kind, 0);
        else set(F, q, o, o.y + 0.8, (2.8 + 1.8 * r) * big, (6 + 4 * r) * big, kind, 0);
      });
    });
    for (let k = 0; k < EMBERS; k++) {
      const o = k % 3 && s.windows.length ? s.windows[k % Math.min(s.windows.length, 8)]! : roofs[k % ROOFS]!;
      set(F, EMBER0 + k, o, o.y, 0.13 + 0.1 * at(k), 9 + 13 * at(k + 70), FLAME.ember, 0);
    }
    const w0 = s.windows[0] ?? roofs[0]!;
    set(F, LIGHT0, w0, w0.y, 16, 16, FLAME.light, 0);
    set(F, LIGHT0 + 1, roofs[0]!, roofs[0]!.y + 2, 12 + s.half * 1.5, 1, FLAME.light, 0);
    for (let k = 0; k < SMOKE_PER; k++) {
      const win = k < SMOKE_WINDOWS && s.windows.length > 0;
      const o = win ? s.windows[k % s.windows.length]! : roofs[k % ROOFS]!;
      const r = at(k + 900);
      set(
        this.smoke,
        k,
        o,
        win ? o.y + 0.8 : o.y + 0.5,
        win ? 4.5 + 3 * r : 9 + 6 * r,
        win ? 16 + 10 * r : 30 + 26 * r,
        this.white[s.slot]!,
        0,
      );
    }
    for (const p of [this.flames, this.smoke]) for (const a of p.attrs) a.needsUpdate = true;
    this.targets(s);
  }

  /** Strengths: the first window burns from the start, the others and then the roof as the heat grows. */
  private targets(s: Site): void {
    const ok = !Number.isNaN(s.y) && s.live;
    const T = this.flames.target;
    const i0 = s.slot * FLAME_PER;
    const v = ok && s.heat > 0 ? Math.min(1, 1.15 * Math.pow(s.heat, 0.55)) : 0;
    for (let k = 0; k < WINDOWS; k++) {
      const on = k < s.windows.length ? clamp01((v * 1.15 - k / WINDOWS) * 5) : 0;
      const g = on * (0.4 + 0.6 * v) * (1 - WET_CUT * s.wet[k]!);
      T.fill(g, i0 + k * AT_WINDOW.length, i0 + (k + 1) * AT_WINDOW.length);
    }
    const vr = ok ? clamp01((s.heat - ROOF_HEAT) / (ROOF_FULL - ROOF_HEAT)) : 0;
    for (let k = 0; k < ROOFS; k++)
      T.fill(
        clamp01((vr * 1.2 - k / ROOFS) * 4) * (0.5 + 0.5 * vr),
        i0 + ROOF0 + k * AT_ROOF.length,
        i0 + ROOF0 + (k + 1) * AT_ROOF.length,
      );
    for (let k = 0; k < EMBERS; k++) T[i0 + EMBER0 + k] = clamp01(v * 1.3 - (k % 3 ? 0.15 : 0.6 - vr));
    T[i0 + LIGHT0] = v;
    T[i0 + LIGHT0 + 1] = vr;
    const heat = ok ? v : 0;
    const j0 = s.slot * SMOKE_PER;
    const D = this.smoke.dir;
    for (let k = 0; k < SMOKE_PER; k++) {
      this.smoke.target[j0 + k] = ok
        ? clamp01(s.smoke * SMOKE_PER * 1.6 - (k % 12) * 2) * (0.45 + 0.55 * s.smoke)
        : 0;
      D[(j0 + k) * 3 + 2] = k < SMOKE_WINDOWS ? heat : vr;
    }
    this.smoke.attrs[2]!.needsUpdate = true;
  }

  /** Eases a site's quads; true while any is still visible. */
  private ease(p: Pool, slot: number, k: number): boolean {
    let any = false;
    let moved = false;
    for (let i = slot * p.per; i < (slot + 1) * p.per; i++) {
      const c0 = p.cur[i]!;
      const t = p.target[i]!;
      if (c0 > 0 || t > 0) any = true;
      if (c0 === t) continue;
      const c = c0 + (t - c0) * k;
      p.cur[i] = Math.abs(c - t) < 0.004 ? t : c;
      p.param[i * 4 + 2] = p.cur[i]!;
      moved = true;
    }
    if (moved) p.attrs[1]!.needsUpdate = true;
    return any;
  }

  dispose(): void {
    for (const p of [this.flames, this.smoke]) {
      p.mesh.removeFromParent();
      p.mesh.geometry.dispose();
      (p.mesh.material as THREE.Material).dispose();
    }
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
