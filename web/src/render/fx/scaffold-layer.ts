// Scaffolding while a burnt building is repaired (M6b Part 4b, user 2026-12-18: "repair with
// scaffolding"): standards along its outline a metre out from the walls, ledgers at every lift, and a
// work light; it goes up storey by storey as the repair starts and comes down the same way at its end,
// so it never pops (blend-detail rule). One instanced mesh of thin boxes (one draw while any repair
// runs). The repair progress comes with the fire event (item value 9: -1 before the fire is out, then
// 0–1); the soot fades with it in materials.ts (record flag bit 2 off at the end).
import * as THREE from 'three';
import { EVENT, FIRE_ITEM, type SimEvent } from '../../sim/protocol';
import type { TileManager } from '../tiles/tile-manager';
import { outlines } from './spray-layer';

/** Buildings scaffolded at once; tubes per building (standards plus ledgers). */
const MAX_SITES = 6;
const PER_SITE = 160;
const CAP = MAX_SITES * PER_SITE;
/** Standards this far apart along the wall, lifts this high, the scaffold this far out (m). */
const BAY_M = 2.6;
const LIFT_M = 2;
const OUT_M = 1.1;
const TUBE_M = 0.06;
/** Share of the repair over which it goes up (and, at the end, comes down). */
const RISE = 0.08;
/** Grown share eases at this rate (1/s). */
const EASE = 0.8;
/** The work light: on a pole this high, this far out from the scaffold's first corner (m). */
const LAMP_POLE_M = 4.5;
const LAMP_OUT_M = 2.5;

interface Site {
  id: number;
  slot: number;
  ring: number[];
  height: number;
  y: number;
  /** 0–1 target and eased share of its height standing. */
  target: number;
  cur: number;
  /** Tubes laid out for this site (at full height). */
  tubes: number;
  /** Where its work light stands (x, z) and the way it faces (yaw, towards the building). */
  lx: number;
  lz: number;
  lyaw: number;
}

export class ScaffoldLayer {
  private readonly mesh: THREE.InstancedMesh;
  /** Work-light heads: unlit warm white, so they read as lit by day and by night (1 draw). */
  private readonly lamps: THREE.InstancedMesh;
  private readonly sites: (Site | null)[] = new Array<Site | null>(MAX_SITES).fill(null);
  /** Per tube at full height: centre x, y over the ground, z, length, yaw, upright (1) or level (0). */
  private readonly tube = new Float32Array(CAP * 6);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private rev = -1;

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
  ) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0x9a9c9e });
    this.mesh = new THREE.InstancedMesh(geo, mat, CAP);
    this.mesh.name = 'fx-scaffold';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    const lg = new THREE.BoxGeometry(0.55, 0.4, 0.25);
    this.lamps = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: 0xfff1c4 }), MAX_SITES);
    this.lamps.name = 'fx-work-light';
    this.lamps.count = 0;
    this.lamps.visible = false;
    this.lamps.frustumCulled = false;
    scene.add(this.lamps);
  }

  update(dt: number, events: readonly SimEvent[], rev: number): void {
    if (rev !== this.rev) {
      this.rev = rev;
      this.apply(events);
    }
    const k = 1 - Math.exp(-EASE * dt);
    let n = 0;
    let nl = 0;
    let moved = false;
    for (let i = 0; i < MAX_SITES; i++) {
      const s = this.sites[i];
      if (!s) continue;
      // (every time: finer ground may have come in under it)
      const g = this.tiles.heightAt(s.ring[0]!, s.ring[1]!);
      if (!Number.isNaN(g) && g !== s.y) {
        s.y = g;
        moved = true;
      }
      if (Number.isNaN(s.y)) continue;
      const c = s.cur + (s.target - s.cur) * k;
      const next = Math.abs(c - s.target) < 0.002 ? s.target : c;
      if (next !== s.cur) moved = true;
      s.cur = next;
      if (s.cur <= 0 && s.target === 0) {
        this.sites[i] = null;
        moved = true;
        continue;
      }
      n = this.write(s, n);
      if (n < CAP) n = this.light(s, n, nl++);
    }
    if (!moved && n === this.mesh.count) return;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.lamps.count = nl;
    this.lamps.visible = nl > 0;
    this.lamps.instanceMatrix.needsUpdate = true;
  }

  /** Buildings under repair: up over the first RISE of it, down over the last. */
  private apply(events: readonly SimEvent[]): void {
    for (const s of this.sites) if (s) s.target = 0;
    for (const e of events) {
      if (e.kind !== EVENT.fire) continue;
      const rings = outlines(e);
      const it = e.items;
      for (let j = 0, item = 0; j + FIRE_ITEM <= it.length; j += FIRE_ITEM, item++) {
        const repair = it[j + 9]!;
        const ring = rings[item];
        if (repair < 0 || repair >= 1 || !ring || ring.length < 6) continue;
        const id = it[j]!;
        let s = this.sites.find((q) => q?.id === id) ?? null;
        if (!s) {
          const slot = this.sites.indexOf(null);
          if (slot < 0) continue;
          s = {
            id,
            slot,
            ring,
            height: it[j + 3]! || 12,
            y: NaN,
            target: 0,
            cur: 0,
            tubes: 0,
            lx: 0,
            lz: 0,
            lyaw: 0,
          };
          this.sites[slot] = s;
          this.layout(s);
        }
        s.target = Math.min(1, repair / RISE, (1 - repair) / RISE);
      }
    }
  }

  /** Standards and ledgers around the outline, offset OUT_M out of it (at full height). */
  private layout(s: Site): void {
    const r = s.ring;
    const n = r.length >> 1;
    // the outline's winding: offsets point away from its centre
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += r[2 * i]! * r[2 * j + 1]! - r[2 * j]! * r[2 * i + 1]!;
    }
    const sign = area > 0 ? -1 : 1;
    const lifts = Math.max(1, Math.round(s.height / LIFT_M));
    let t = s.slot * PER_SITE;
    const end = t + PER_SITE;
    for (let i = 0; i < n && t < end; i++) {
      const j = (i + 1) % n;
      const ax = r[2 * i]!;
      const az = r[2 * i + 1]!;
      const ex = r[2 * j]! - ax;
      const ez = r[2 * j + 1]! - az;
      const len = Math.hypot(ex, ez);
      if (len < 1) continue;
      const ox = (-ez / len) * OUT_M * sign;
      const oz = (ex / len) * OUT_M * sign;
      const yaw = Math.atan2(ez, ex);
      const bays = Math.max(1, Math.round(len / BAY_M));
      for (let b = 0; b <= bays && t < end; b++) {
        const f = b / bays;
        this.set(t++, ax + ex * f + ox, s.height / 2, az + ez * f + oz, s.height, 0, 1);
      }
      for (let l = 1; l <= lifts && t < end; l += Math.max(1, Math.floor(lifts / 6))) {
        this.set(t++, ax + ex / 2 + ox, l * LIFT_M, az + ez / 2 + oz, len, yaw, 0);
      }
    }
    s.tubes = t - s.slot * PER_SITE;
    // the work light stands out from the middle of the first wall, facing it
    const ex = r[2]! - r[0]!;
    const ez = r[3]! - r[1]!;
    const len = Math.hypot(ex, ez) || 1;
    const out = OUT_M + LAMP_OUT_M;
    s.lx = r[0]! + ex / 2 + (-ez / len) * out * sign;
    s.lz = r[1]! + ez / 2 + (ex / len) * out * sign;
    s.lyaw = Math.atan2(ez, ex);
  }

  /** Site s's work light: its pole (a tube, instance n) and its head (lamp instance k), grown with it. */
  private light(s: Site, n: number, k: number): number {
    const g = Math.min(1, s.cur * 3);
    const h = LAMP_POLE_M * g;
    this.e.set(0, -s.lyaw, 0);
    this.q.setFromEuler(this.e);
    this.p.set(s.lx, s.y + h / 2, s.lz);
    this.s.set(TUBE_M * 1.5, Math.max(h, 0.01), TUBE_M * 1.5);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(n, this.m);
    this.p.set(s.lx, s.y + h + 0.2 * g, s.lz);
    this.s.set(g, g, g);
    this.m.compose(this.p, this.q, this.s);
    this.lamps.setMatrixAt(k, this.m);
    return n + 1;
  }

  private set(t: number, x: number, y: number, z: number, len: number, yaw: number, up: number): void {
    const o = t * 6;
    this.tube[o] = x;
    this.tube[o + 1] = y;
    this.tube[o + 2] = z;
    this.tube[o + 3] = len;
    this.tube[o + 4] = yaw;
    this.tube[o + 5] = up;
  }

  /** Writes site s's tubes, cut at its standing share of the height, from instance n on. */
  private write(s: Site, n: number): number {
    const top = s.height * s.cur;
    for (let t = s.slot * PER_SITE; t < s.slot * PER_SITE + s.tubes; t++) {
      const o = t * 6;
      const up = this.tube[o + 5] === 1;
      if (!up && this.tube[o + 1]! > top) continue;
      const h = up ? top : TUBE_M;
      this.p.set(this.tube[o]!, s.y + (up ? top / 2 : this.tube[o + 1]!), this.tube[o + 2]!);
      this.e.set(0, -this.tube[o + 4]!, 0);
      this.q.setFromEuler(this.e);
      this.s.set(up ? TUBE_M : this.tube[o + 3]!, Math.max(h, 0.01), TUBE_M);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(n++, this.m);
    }
    return n;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.lamps.removeFromParent();
    this.lamps.geometry.dispose();
    (this.lamps.material as THREE.Material).dispose();
  }
}
