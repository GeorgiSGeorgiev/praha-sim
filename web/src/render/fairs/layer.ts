// The Christmas and Easter markets, farmers' markets and festivals on their squares, by the calendar
// (core/fairs.ts): stalls, trees with lights, stages, beer tables and the people there. Only fairs near the
// camera are laid out, and laying out happens when something changes, not every frame. All fades in and out.
import * as THREE from 'three';
import { fetchJson } from '../../data/decode';
import { busyAt, fairAt, type Fair, type FairsFile, type FairState } from '../../core/fairs';
import { pragueParts } from '../../core/clock';
import { shared } from '../materials';
import { ModelBatch, LIGHTS_OFF } from '../agents/batch';
import { palette } from '../agents/ped-look';
import { hash } from '../fx/crowd-util';
import type { KindLook } from '../../sim/kinds';
import { Bulbs, LIGHT_VIEW, Pools, treeLights } from './lights';
import * as shapes from './shapes';
import { METRES, PART } from './shapes';
import { StreetLights } from './street-lights';
import { Visitors } from './visitors';

/** Fairs this near the camera are laid out (m); their trees with lights are seen from further. */
const NEAR_M = 850;
const FAR_M = 1050;
const FADE_S = 1.6;
const FADE_EVERY_S = 0.06;
const LOOK_S = 0.4;
/** People are laid out again when the camera has moved this far (m, and per metre of height). */
const MOVED_M = 8;

/** Roof and canopy colours by kind (seasonal.*.yaml, estimates). */
const ROOFS: Record<string, Float32Array> = {
  xmas: palette([0x9e2b25, 0x9e2b25, 0x7f2a24, 0x2f5d3a]),
  green: palette([0x2f5d3a, 0x2f5d3a, 0x3c6b45, 0x9e2b25]),
  easter: palette([0xb9a4d6, 0xe9a66b, 0xd99aa5, 0xe8b7c4]),
  market: palette([0xf1ede2, 0xf1ede2, 0xe9e2cf, 0xb9cfa8]),
  beer: palette([0xe3c25a, 0xf1ede2, 0x3f6f4a, 0xb2452f]),
  wine: palette([0xf1ede2, 0xf3e3e2, 0x7a2a3f, 0xf1ede2]),
  food: palette([0xd9534f, 0xf0a04b, 0xf1ede2, 0x3f8f8a]),
  garden: palette([0x3f6f4a, 0x3f6f4a, 0x5a4a2f, 0xb2452f]),
  circus: palette([0xb2322b, 0x2f5fa0, 0xd8a13a, 0x3f7f52]),
  carp: palette([0x2f6fa0, 0x2f6fa0, 0x2f6fa0, 0x2f6fa0]),
};
const GREEN = new Set(['event-xmas-market-namesti-miru', 'event-xmas-market-kampa']);
const MAIN_TREE = 'event-xmas-market-staromestske';
const SNOW = [0.86, 0.89, 0.93] as const;

interface Stand {
  f: Fair;
  st: FairState;
  roofs: Float32Array;
  /** 0–1: how far it has faded in; how far its lamps are lit. */
  up: number;
  lit: number;
  busy: number;
  /** How far its tree's lights are on. */
  glow: number;
  near: boolean;
  bulbs: Bulbs | null;
  points: THREE.Points | null;
}

export class FairsLayer {
  private stands: Stand[] = [];
  private streets: StreetLights | null = null;
  private garlands: FairsFile['garlands'] = null;
  private readonly gst: FairState = { stands: false, open: false, since: 0, left: 0 };
  private batches: { hut: ModelBatch; tent: ModelBatch; carp: ModelBatch; table: ModelBatch; stage: ModelBatch; top: ModelBatch; spruce: ModelBatch; birch: ModelBatch } | null = null; // prettier-ignore
  private pools: Pools | null = null;
  private people: Visitors | null = null;
  private moving = false;
  private lookT = 0;
  private lay = false;
  private wait = 0;
  private hour = 12;
  private month = 1;
  private showing = 0;
  private readonly eye = new THREE.Vector3();
  private readonly laid = new THREE.Vector3(Infinity, 0, 0);
  /** Snow on the roofs (0–1), and how many stay out in this weather. */
  private snowLaid = 0;
  private outdoorsLaid = 1;
  private outdoors = 1;
  private outdoorsAim = 1;
  private readonly roof = new Float32Array(3);
  private readonly treeLook: KindLook = { ...METRES };

  constructor(
    private readonly scene: THREE.Scene,
    private readonly ground: (x: number, z: number) => number,
    private readonly changed: () => void,
    url: string | undefined,
  ) {
    if (url)
      void fetchJson<FairsFile>(url)
        .then((d) => this.setData(d))
        .catch((e: unknown) => console.warn('fairs not loaded', e));
  }

  /** For the panels. */
  fairs: readonly Fair[] = [];
  onData: (() => void) | null = null;

  setData(d: FairsFile): void {
    if (d.version !== 1) return;
    this.fairs = d.fairs;
    this.stands = d.fairs.map((f) => ({
      f,
      st: { stands: false, open: false, since: 0, left: 0 },
      roofs: ROOFS[GREEN.has(f.id) ? 'green' : f.kind] ?? ROOFS.market!,
      up: 0,
      lit: 0,
      busy: 0,
      glow: 0,
      near: false,
      bulbs: null,
      points: null,
    }));
    this.garlands = d.garlands;
    if (d.garlands) this.streets = new StreetLights(this.scene, d.garlands, this.ground);
    this.lookT = 0;
    this.onData?.();
  }

  /** Every frame: snow lying on roofs (0–1), and people come and go with the weather. */
  private weather(dt: number): void {
    const d = this.outdoorsAim - this.outdoors;
    this.outdoors += Math.sign(d) * Math.min(Math.abs(d), dt * 0.08);
    const snow = shared.uSnow.value;
    if (Math.abs(snow - this.snowLaid) > 0.03 || Math.abs(this.outdoors - this.outdoorsLaid) > 0.02) {
      this.snowLaid = snow;
      this.outdoorsLaid = this.outdoors;
      this.lay = true;
    }
  }

  /** The share of people who stay outdoors in this weather. */
  setOutdoors(share: number): void {
    this.outdoorsAim = Math.min(1, share);
  }

  /** `dt`: seconds since the last frame; `pace`: agent seconds (0 while paused). */
  update(dt: number, pace: number, epochMs: number, camera: THREE.PerspectiveCamera, height: number): void {
    if (!this.stands.length) return;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.weather(dt);
    LIGHT_VIEW.scale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    LIGHT_VIEW.time.value = (LIGHT_VIEW.time.value + dt) % 3600;
    this.lookT -= dt;
    if (this.lookT <= 0) this.look(epochMs);
    let moving = false;
    for (const s of this.stands) {
      const to = s.near && s.st.stands ? 1 : 0;
      const lit = s.st.open ? 1 : 0;
      if (s.up === to && s.lit === lit) continue;
      const step = dt / FADE_S;
      const up = s.up + Math.sign(to - s.up) * Math.min(Math.abs(to - s.up), step);
      if (up !== s.up) moving = true;
      const shut = s.lit <= 0.5;
      s.up = up;
      s.lit += Math.sign(lit - s.lit) * Math.min(Math.abs(lit - s.lit), step);
      if (shut !== s.lit <= 0.5 && s.up > 0) this.lay = true;
    }
    this.streets?.update(dt, this.gst.stands, this.gst.open, this.eye);
    // a fade is laid out some times a second (it is dithered in small steps), its end at once
    this.wait -= dt;
    const ended = this.moving && !moving;
    this.moving = moving;
    if (this.lay || ended || (moving && this.wait <= 0)) {
      this.lay = false;
      this.layAll();
      this.wait = FADE_EVERY_S;
      if (!moving) this.changed();
    } else if (!moving) {
      const far = Math.max(MOVED_M, (this.eye.y - 190) * 0.08);
      if (this.people && this.wait <= 0 && this.eye.distanceToSquared(this.laid) > far * far)
        this.layPeople();
    }
    if (this.people) this.people.batch.uTime.value = (this.people.batch.uTime.value + pace) % 3600;
    this.lights(dt);
  }

  private look(epochMs: number): void {
    this.lookT = LOOK_S;
    const p = pragueParts(epochMs);
    this.hour = p.hours;
    this.month = p.month;
    for (const s of this.stands) {
      const f = s.f;
      const was = s.st.stands;
      fairAt(f, epochMs, s.st);
      const d = Math.hypot(this.eye.x - f.x, this.eye.z - f.z);
      const near = d < (s.near ? FAR_M : NEAR_M);
      if (near !== s.near || was !== s.st.stands) s.near = near;
      const busy = busyAt(f, s.st, p.hours);
      if (s.near && Math.abs(busy - s.busy) > 0.04) this.lay = true;
      if (Math.abs(busy - s.busy) > 0.04 || busy === 0) s.busy = busy;
    }
    if (this.garlands) fairAt(this.garlands, epochMs, this.gst);
    // the light show of the big tree: 16:30, 17:30 … 21:30 (seasonal.C1.yaml); how long: an estimate
    this.showing = p.hours >= 16.5 && p.hours < 22 && p.hours % 1 >= 0.5 && p.hours % 1 < 0.67 ? 1 : 0;
  }

  /** Bulbs of a tree are lit while its market's season lasts, from dusk on. */
  private lights(dt: number): void {
    if (this.pools) {
      let on = 0;
      for (const s of this.stands) if (s.near) on = Math.max(on, s.up * s.lit);
      this.pools.on.value = on;
    }
    for (const s of this.stands) {
      if (!s.points) continue;
      s.points.visible = s.up > 0;
      this.treeLit(s, dt);
      const show = s.f.id === MAIN_TREE ? this.showing : 0;
      const v = s.bulbs!.show;
      v.value += Math.sign(show - v.value) * Math.min(Math.abs(show - v.value), dt / 2);
    }
  }

  /** The trees are lit from 16:00 to midnight (an estimate: seasonal.C1.yaml tree_lit_hours). */
  private treeLit(s: Stand, dt: number): void {
    const to = this.hour >= 16 ? 1 : 0;
    s.glow += Math.sign(to - s.glow) * Math.min(Math.abs(to - s.glow), dt / FADE_S);
    s.bulbs!.on.value = s.up * s.glow;
  }

  private make(): NonNullable<FairsLayer['batches']> {
    const add = (n: number, name: string, g: THREE.BufferGeometry): ModelBatch => {
      const b = new ModelBatch(n, `fair-${name}`, g);
      b.mesh.castShadow = true;
      b.mesh.receiveShadow = true;
      this.scene.add(b.mesh);
      return b;
    };
    this.pools = new Pools(260);
    this.scene.add(this.pools.mesh);
    this.people = new Visitors(this.scene);
    return {
      hut: add(260, 'huts', shapes.hutShape()),
      tent: add(260, 'tents', shapes.gazeboShape()),
      carp: add(4, 'carp', shapes.carpShape()),
      table: add(140, 'tables', shapes.tableShape()),
      stage: add(8, 'stages', shapes.marketStageShape()),
      top: add(6, 'tops', shapes.bigTopShape()),
      spruce: add(16, 'spruces', shapes.spruceShape()),
      birch: add(4, 'birches', shapes.birchShape()),
    };
  }

  private layAll(): void {
    if (!this.batches && !this.stands.some((s) => s.up > 0)) return;
    const B = (this.batches ??= this.make());
    const P = this.pools!;
    for (const b of Object.values(B)) b.n = 0;
    P.clear();
    let missing = false;
    for (const s of this.stands) {
      if (s.up <= 0) continue;
      const f = s.f;
      const hut = f.kind === 'xmas' || f.kind === 'easter';
      const batch = f.kind === 'carp' ? B.carp : hut ? B.hut : B.tent;
      const S = f.stalls ?? [];
      for (let k = 0; k * 3 < S.length; k++) {
        const x = S[k * 3]!;
        const z = S[k * 3 + 1]!;
        const a = S[k * 3 + 2]!;
        const y = this.low(x, z, a);
        if (!Number.isFinite(y)) {
          missing = true;
          continue;
        }
        if (batch.n < batch.capacity)
          this.push(batch, METRES, x, y, z, a, s, k, this.parts(f, k, s.lit > 0.5));
        if (s.lit > 0) this.pool(x + Math.cos(a) * 2.2, z + Math.sin(a) * 2.2);
      }
      const T = f.tables ?? [];
      for (let k = 0; k * 3 < T.length; k++) {
        const y = this.ground(T[k * 3]!, T[k * 3 + 1]!);
        if (Number.isFinite(y) && B.table.n < B.table.capacity)
          this.push(B.table, METRES, T[k * 3]!, y, T[k * 3 + 1]!, T[k * 3 + 2]!, s, k, 0);
      }
      for (const [list, b] of [[f.stage, B.stage], [f.tops, B.top]] as const)
        list?.forEach(([x, z, a], k) => {
          const y = this.ground(x, z);
          if (Number.isFinite(y) && b.n < b.capacity) this.push(b, METRES, x, y - 0.1, z, a, s, k, 0);
        }); // prettier-ignore
      if (f.tree && !this.tree(B, s, f.tree)) missing = true;
    }
    for (const b of Object.values(B)) b.commit();
    P.commit();
    this.layPeople();
    if (missing) {
      this.lookT = Math.min(this.lookT, LOOK_S);
      this.lay = true; // tiles still coming
    }
  }

  /** How busy each fair is now (0: closed), for its sounds. */
  sounds(out: { id: string; kind: string; x: number; z: number; busy: number }[]): void {
    out.length = 0;
    for (const s of this.stands)
      if (s.near && s.st.open && s.up > 0.5)
        out.push({ id: s.f.id, kind: s.f.kind, x: s.f.x, z: s.f.z, busy: s.busy * this.outdoors });
  }

  /** A stall or a table of any fair stands within `r` metres of (x, z), whenever it is there. */
  taken(x: number, z: number, r: number): boolean {
    for (const s of this.stands)
      for (const L of [s.f.stalls, s.f.tables])
        for (let k = 0; L && k < L.length; k += 3) if (Math.hypot(L[k]! - x, L[k + 1]! - z) < r) return true;
    return false;
  }

  /** The lowest ground under a stall: its floor stands on it, the rest a little in the slope. */
  private low(x: number, z: number, a: number): number {
    const c = Math.cos(a);
    const s = Math.sin(a);
    let y = this.ground(x, z);
    for (const v of [-1.2, 1.2]) y = Math.min(y, this.ground(x + c - s * v, z + s + c * v));
    return y;
  }

  private parts(f: Fair, k: number, open: boolean): number {
    if (!open) return PART.shut | LIGHTS_OFF;
    const r = hash(k, f.stalls!.length);
    const what =
      f.kind === 'market'
        ? r < 0.7
          ? PART.produce
          : PART.goods
        : f.kind === 'beer' || f.kind === 'garden'
          ? r < 0.72
            ? PART.taps
            : PART.sweets
          : f.kind === 'wine'
            ? r < 0.6
              ? PART.bottles
              : PART.sweets
            : f.kind === 'food' || f.kind === 'circus'
              ? r < 0.7
                ? PART.sweets
                : PART.taps
              : r < 0.45
                ? PART.sweets
                : PART.goods;
    return PART.open | what;
  }

  private push(b: ModelBatch, look: KindLook, x: number, y: number, z: number, a: number, s: Stand, k: number, mask: number): void {
    const c = Math.floor(hash(k, s.f.stalls?.length ?? 1) * 4) % 4;
    for (let q = 0; q < 3; q++) {
      const v = s.roofs[c * 3 + q]!;
      this.roof[q] = v + (SNOW[q]! - v) * this.snowLaid * 0.85;
    }
    b.push(look, x, y, z, a, this.roof, 0, 0, s.up, mask);
  } // prettier-ignore

  private pool(x: number, z: number): void {
    const y = this.ground(x, z);
    if (!Number.isFinite(y)) return;
    const gx = (this.ground(x + 2, z) - this.ground(x - 2, z)) / 4;
    const gz = (this.ground(x, z + 2) - this.ground(x, z - 2)) / 4;
    this.pools!.put(x, y, z, Math.abs(gx) < 0.2 ? gx : 0, Math.abs(gz) < 0.2 ? gz : 0);
  }

  private tree(
    B: NonNullable<FairsLayer['batches']>,
    s: Stand,
    [x, z, h]: [number, number, number],
  ): boolean {
    const y = this.ground(x, z);
    if (!Number.isFinite(y)) return false;
    const egg = s.f.kind === 'easter';
    const look = this.treeLook;
    look.length = look.width = look.height = h;
    this.push(egg ? B.birch : B.spruce, look, x, y - 0.1, z, hash(h, 7) * 6, s, 0, 0);
    if (!s.points && !egg) {
      s.bulbs = new Bulbs();
      treeLights(s.bulbs, x, y - 0.1, z, h);
      s.points = s.bulbs.build('fair-tree-lights');
      this.scene.add(s.points);
    }
    return true;
  }

  private layPeople(): void {
    const V = this.people;
    if (!V) return;
    this.wait = 0.25;
    this.laid.copy(this.eye);
    V.begin();
    const warm = this.month >= 5 && this.month <= 9;
    this.stands.forEach((s, k) => {
      if (s.up > 0 && s.busy > 0)
        V.put(s.f, k + 1, s.busy * this.outdoors, s.up, warm, this.eye, this.ground);
    });
    V.batch.commit();
  }

  /** Counts for the checks (tests/e2e). */
  stats(): Record<string, number> {
    const B = this.batches;
    return {
      fairs: this.stands.filter((s) => s.up > 0).length,
      open: this.stands.filter((s) => s.up > 0 && s.st.open).length,
      stalls: B ? B.hut.n + B.tent.n + B.carp.n : 0,
      people: this.people?.batch.n ?? 0,
      hour: Math.floor(this.hour),
    };
  }

  dispose(): void {
    for (const b of Object.values(this.batches ?? {})) {
      b.mesh.removeFromParent();
      b.dispose();
    }
    for (const s of this.stands) {
      s.points?.removeFromParent();
      s.points?.geometry.dispose();
      (s.points?.material as THREE.Material | undefined)?.dispose();
    }
    this.pools?.dispose();
    this.people?.dispose();
    this.streets?.dispose();
  }
}
