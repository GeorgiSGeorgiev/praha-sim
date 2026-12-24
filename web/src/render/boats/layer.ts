// The boats on the river (core/boats.ts moves them), those at their berths, their wakes and the weirs. Only
// what the camera sees is drawn; everything fades in and out by distance and as it comes and goes.
import * as THREE from 'three';
import { BoatFleets, type BoatsFile, type Conditions } from '../../core/boats';
import { fetchJson } from '../../data/decode';
import type { KindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { palette } from '../agents/ped-look';
import { hash } from '../fx/crowd-util';
import { Foam } from './foam';
import * as shapes from './shapes';

const COLORS = {
  motor: palette([0x24476e, 0x7a2430, 0x2c5a48, 0x24476e]),
  canopy: palette([0x8f2424, 0x2f5d3a, 0x8f2424, 0x2f5d3a]),
  small: palette([0xc8342c, 0x2f6fb0, 0xe0b32c, 0x3f8f58]),
  rowing: palette([0x7a4a28, 0x2f5f8f, 0x7a4a28, 0x8a5a34]),
  open: palette([0x2f6fb0, 0x3f8f58, 0x24476e, 0x2f6fb0]),
  ferry: palette([0xb0302c, 0xb0302c, 0xb0302c, 0xb0302c]),
  hotel: palette([0xe9e4d6, 0xe9e4d6, 0xe9e4d6, 0xe9e4d6]),
  theatre: palette([0x5a3a2a, 0x5a3a2a, 0x5a3a2a, 0x5a3a2a]),
};
type Big = 'glass' | 'motor' | 'steamer' | 'barge' | 'open' | 'hotel';
const BIG_OF: Record<string, Big> = { glass: 'glass', motor: 'motor', steamer: 'steamer', barge: 'barge', electric: 'open', ferry: 'open', hotel: 'hotel', theatre: 'hotel' }; // prettier-ignore
const SMALL_COLORS: Record<string, Float32Array> = { venice: COLORS.canopy, rowing: COLORS.rowing };
/** Boats are seen to this distance: per metre of length, within these limits (m). */
const SEEN = { perM: 110, min: 700, max: 3200 } as const;

export class BoatsLayer {
  fleets: BoatFleets | null = null;
  private big: Record<Big, ModelBatch> | null = null;
  private small: ModelBatch | null = null;
  private foam: Foam | null = null;
  private time = 0;
  private lastMs = NaN;
  private readonly frustum = new THREE.Frustum();
  private readonly pv = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  private readonly look: KindLook = { length: 1, width: 1, height: 1, lift: 0, color: 0xffffff, sprite: 1 };

  /** `rise`: how far a flood lifts the river at a place (m). */
  constructor(
    private readonly scene: THREE.Scene,
    private readonly rise: (x: number, y: number, z: number) => number,
    url: string | undefined,
    private readonly onData: (d: BoatsFile) => void = () => {},
  ) {
    if (url)
      void fetchJson<BoatsFile>(url)
        .then((d) => this.setData(d))
        .catch((e: unknown) => console.warn('boats not loaded', e));
  }

  setData(d: BoatsFile): void {
    if (d.version !== 1 || !d.routes.length) return;
    this.fleets = new BoatFleets(d);
    this.onData(d);
    const batch = (n: number, name: string, g: THREE.BufferGeometry): ModelBatch => {
      const b = new ModelBatch(n, `boats-${name}`, g);
      this.scene.add(b.mesh);
      return b;
    };
    this.big = {
      glass: batch(8, 'glass', shapes.glassBoat()),
      motor: batch(12, 'motor', shapes.motorBoat()),
      steamer: batch(6, 'steamer', shapes.steamer()),
      barge: batch(4, 'barge', shapes.barge()),
      open: batch(12, 'open', shapes.openBoat()),
      hotel: batch(6, 'hotel', shapes.hotelBoat()),
    };
    this.small = batch(80, 'small', shapes.smallBoats());
    this.foam = new Foam(96);
    this.foam.setWeirs(d);
    this.scene.add(this.foam.wakes);
    if (this.foam.weirs) this.scene.add(this.foam.weirs);
  }

  /** `dt`: real seconds, `pace`: seconds as boats move (0 while paused). */
  update(dt: number, pace: number, epochMs: number, c: Conditions, cam: THREE.PerspectiveCamera): void {
    const F = this.fleets;
    if (!F || !this.big || !this.small || !this.foam) return;
    if (!(Math.abs(epochMs - this.lastMs) < 1_800_000)) F.jump();
    this.lastMs = epochMs;
    this.time = (this.time + pace) % 3600;
    const e = cam.matrixWorld.elements;
    const [ex, ey, ez] = [e[12]!, e[13]!, e[14]!];
    F.update(Math.min(pace, 1), dt, c, ex, ez);
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    for (const k in this.big) this.big[k as Big].n = 0;
    this.small.n = 0;
    this.foam.begin(pace);
    for (let i = 0; i < F.boats.length; i++) {
      const b = F.boats[i]!;
      const k = Math.floor(hash(b.f.id.length, Math.floor(b.speed * 997)) * 4);
      const y = b.y + this.rise(b.x, b.y, b.z) + 0.03 * Math.sin(this.time * 1.1 + b.speed * 50);
      const on = this.draw(b.f.model, b.x, y, b.z, b.h, b.f.size, k, b.up, ex, ey, ez);
      if (!on || b.v < 0.4) continue;
      const [L, B] = b.f.size;
      const fast = Math.min(1, b.v / 2.6);
      this.foam.push(
        b.x - Math.cos(b.h) * L * 0.46,
        y,
        b.z - Math.sin(b.h) * L * 0.46,
        b.h,
        (6 + L * 0.7) * (0.5 + fast),
        B * 1.5 + 1.2,
        on * fast * (L < 6 ? 0.6 : 1),
      );
    }
    for (let i = 0; i < F.file.moored.length; i++) {
      const m = F.file.moored[i]!;
      this.draw(m.model, m.x, m.y + this.rise(m.x, m.y, m.z), m.z, m.a, m.size, i & 3, 1, ex, ey, ez);
    }
    for (const k in this.big) this.big[k as Big].commit();
    this.small.commit();
    this.foam.commit();
  }

  /** Draws one if the camera sees it; returns how solid it is. */
  private draw(
    model: string,
    x: number,
    y: number,
    z: number,
    h: number,
    size: readonly [number, number, number],
    k: number,
    up: number,
    ex: number,
    ey: number,
    ez: number,
  ): number {
    const seen = Math.min(SEEN.max, Math.max(SEEN.min, size[0] * SEEN.perM));
    const d = Math.hypot(x - ex, y - ey, z - ez);
    const on = up * Math.min(1, Math.max(0, (seen - d) / (seen * 0.15)));
    if (on <= 0) return 0;
    this.ball.center.set(x, y + 2, z);
    this.ball.radius = size[0] * 0.9 + 6;
    if (!this.frustum.intersectsSphere(this.ball)) return 0;
    const L = this.look;
    const big = BIG_OF[model];
    if (big) {
      const b = this.big![big];
      if (b.n >= b.capacity) return 0;
      [L.length, L.width, L.height] = [size[0], size[1], size[2]];
      const c = model === 'ferry' ? COLORS.ferry : model === 'theatre' ? COLORS.theatre : big === 'open' ? COLORS.open : big === 'hotel' ? COLORS.hotel : COLORS.motor; // prettier-ignore
      b.push(L, x, y, z, h, c, k, 0, on);
    } else {
      const b = this.small!;
      if (b.n >= b.capacity) return 0;
      L.length = L.width = L.height = 1;
      b.push(L, x, y, z, h, SMALL_COLORS[model] ?? COLORS.small, k, 0, on, shapes.SMALL[model as keyof typeof shapes.SMALL] ?? 0); // prettier-ignore
    }
    return on;
  }

  /** For the tests: boats under way by fleet. */
  stats(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const b of this.fleets?.boats ?? []) out[b.f.id] = (out[b.f.id] ?? 0) + 1;
    return out;
  }

  dispose(): void {
    for (const k in this.big) this.big[k as Big].dispose();
    this.small?.dispose();
    this.foam?.dispose();
  }
}
