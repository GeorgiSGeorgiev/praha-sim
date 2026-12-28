// Bicycles, shared bicycles and motorcycles standing where OSM maps a stand (cycling.json `parking`,
// pack/cycling.py). They are props, not agents: nobody comes to fetch one. How many places are taken
// follows the season (an estimate, two_wheelers.yaml) and each one dissolves in or out on its own.
import type * as THREE from 'three';
import { bicycleLevel, type CyclingData, fetchCycling, STAND, type StandRow } from '../../sim/data/cycling';
import { KIND, kindLook } from '../../sim/kinds';
import { ModelBatch, LIGHTS_OFF } from '../agents/batch';
import { modelShare } from '../agents/blend';
import {
  bikeShape,
  motoShape,
  OPT_BICYCLE,
  OPT_HOOP,
  OPT_MOPED,
  OPT_MOTORCYCLE,
} from '../agents/bike-shapes';
import { palette } from '../agents/ped-look';

const CAP = 1536;
/** Metres from one place to the next along the stand. */
const STEP_M = { [STAND.bicycle]: 0.5, [STAND.shared]: 0.6, [STAND.motorcycle]: 1.1 } as Record<
  number,
  number
>;
/** They dissolve by this share of the agents' model distance. */
const DIST = 0.6;
const BAND_M = 25;
/** Season change: share of the places per second. */
const EASE = 0.15;
const CELL_M = 200;
const BIKE = kindLook(KIND.bicycle);
const MOTO = kindLook(KIND.motorcycle);
const FRAMES = palette([0x23262b, 0x2f4d6b, 0x7a1f22, 0xc9ccd0, 0x3f6b4a, 0x23262b, 0x8a6d2f, 0x4b4f57]);
/** Shared bicycles look alike; no operator's colours are copied. */
const SHARED = palette([0x5f8f86]);

export class ParkedBikes {
  private readonly bikes = new ModelBatch(CAP, 'parked-bikes', bikeShape(BIKE), { still: true });
  private readonly motos = new ModelBatch(CAP / 4, 'parked-motorcycles', motoShape(MOTO), { still: true });
  private readonly cells = new Map<number, StandRow[]>();
  private data: CyclingData | null = null;
  private readonly dist: number;
  /** Share of the places taken now. */
  private use = -1;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    private readonly ground: (x: number, z: number) => number,
    url: string | undefined,
    modelDist: number,
  ) {
    this.dist = modelDist * DIST;
    scene.add(this.bikes.mesh, this.motos.mesh);
    if (!url) return;
    void fetchCycling(url)
      .then((d) => {
        if (this.disposed) return;
        this.data = d;
        for (const r of d.parking) {
          const k = cellOf(Math.floor(r[0] / CELL_M), Math.floor(r[1] / CELL_M));
          const list = this.cells.get(k);
          if (list) list.push(r);
          else this.cells.set(k, [r]);
        }
      })
      .catch((err) => console.warn('bicycle stands not loaded', err));
  }

  /** `month` 1–12; `dt` real seconds. */
  update(camera: THREE.PerspectiveCamera, month: number, dt: number): void {
    this.bikes.n = this.motos.n = 0;
    const d = this.data;
    if (d) {
      const s = d.shares;
      // (bicycles are left standing in winter too: the stands empty less than the paths)
      const want = s.standUse * (0.4 + 0.6 * Math.min(1, bicycleLevel(s, month, 16)));
      this.use = this.use < 0 ? want : this.use + clamp(want - this.use, EASE * dt);
      const p = camera.position;
      const reach = this.dist + BAND_M + 10;
      const c1 = Math.floor((p.x + reach) / CELL_M);
      const r1 = Math.floor((p.z + reach) / CELL_M);
      for (let c = Math.floor((p.x - reach) / CELL_M); c <= c1; c++)
        for (let r = Math.floor((p.z - reach) / CELL_M); r <= r1; r++) {
          const list = this.cells.get(cellOf(c, r));
          if (list) for (let i = 0; i < list.length; i++) this.stand(list[i]!, p);
        }
    }
    this.bikes.commit();
    this.motos.commit();
  }

  private stand(row: StandRow, p: THREE.Vector3): void {
    const [x, z, h, kind, n] = row;
    const y = this.ground(x, z);
    if (Number.isNaN(y)) return;
    const share = modelShare(Math.hypot(x - p.x, y - p.y, z - p.z), this.dist, BAND_M);
    if (share <= 0.001) return;
    const moto = kind === STAND.motorcycle;
    const b = moto ? this.motos : this.bikes;
    const step = STEP_M[kind] ?? 0.6;
    const ux = Math.cos(h);
    const uz = Math.sin(h);
    const seed = Math.imul(Math.round(x * 10) ^ Math.imul(Math.round(z * 10), 40503), 2654435761);
    for (let i = 0; i < n && b.n + 2 < b.capacity; i++) {
      const r = (Math.imul(seed ^ (i * 7919), 1597334677) >>> 8) / 16777216;
      // taken places; around the edge of the share a bicycle is half dissolved, so none pops
      const there = clamp01((this.use - r) / 0.03 + 0.5) * share;
      const off = (i - (n - 1) / 2) * step;
      const px = x + ux * off;
      const pz = z + uz * off;
      const a = h + Math.PI / 2 + (i % 2 ? Math.PI : 0);
      if (!moto && kind === STAND.bicycle && i % 2 === 0)
        b.push(BIKE, px, y, pz, h + Math.PI / 2, FRAMES, 0, 0, share, OPT_HOOP);
      if (there <= 0.001) continue;
      const opt = moto ? ((r * 1000) % 1 < 0.35 ? OPT_MOPED : OPT_MOTORCYCLE) : OPT_BICYCLE;
      const col = kind === STAND.shared ? SHARED : FRAMES;
      const ci = kind === STAND.shared ? 0 : Math.floor(r * 4096) & 7;
      b.push(moto ? MOTO : BIKE, px, y, pz, a, col, ci, 0, there, opt | LIGHTS_OFF);
    }
  }

  /** Two-wheelers drawn now (tools). */
  get drawn(): number {
    return this.bikes.n + this.motos.n;
  }

  dispose(): void {
    this.disposed = true;
    for (const b of [this.bikes, this.motos]) {
      b.mesh.removeFromParent();
      b.dispose();
    }
  }
}

function cellOf(c: number, r: number): number {
  return (c + 4096) * 8192 + (r + 4096);
}
function clamp(v: number, m: number): number {
  return Math.max(-m, Math.min(m, v));
}
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
