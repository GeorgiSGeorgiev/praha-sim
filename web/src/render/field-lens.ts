// The air and noise lenses: the field of core/air-noise.ts as a small texture that colours the ground and
// the houses (ground-look.ts, materials.ts read it while uLens is 2). Loaded on first use; worked out in
// slices of a frame, and a new hour fades into the old one.
import * as THREE from 'three';
import { dispersion, StreetField, UNKNOWN } from '../core/air-noise';
import type { CityFlows } from './city-flows';

/** The field's colours and where it lies: west edge, north edge, 1/width, 1/depth. */
export const FIELD = {
  uField: { value: null as THREE.Texture | null },
  uFieldBox: { value: new THREE.Vector4(0, 0, 1, 1) },
};
export const FIELD_DECL = /* glsl */ `
uniform sampler2D uField;
uniform vec4 uFieldBox;
vec3 fieldAt(vec2 xz) { return pow(textureLod(uField, (xz - uFieldBox.xy) * uFieldBox.zw, 0.0).rgb, vec3(2.2)); }
`;

/** Until a view has something to show. */
const BLANK = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255]), 1, 1);
BLANK.needsUpdate = true;

/** Time for it in a frame: 2 ms, or this share of a slow frame. */
const BUDGET_MS = 2;
const SHARE = 0.12;
const FADE_S = 0.8;
/** Weather and month are looked at again this often (s). */
const LOOK_S = 1;

export type FieldKind = 'air' | 'noise';
export interface FieldNow {
  hour: number;
  month: number;
  wind: number;
  fog: number;
  rain: number;
}
export interface FieldReading {
  no2: number;
  pm: number;
  db: number;
}

export class FieldLens {
  private field: StreetField | null = null;
  private flowsRev = 0;
  private tex: THREE.DataTexture | null = null;
  private from = new Uint8Array(0);
  private to = new Uint8Array(0);
  private fade = 1;
  private shown = '';
  private lookT = 0;
  private month = 1;
  private spread = 1;

  private readonly box = new THREE.Vector4();

  constructor(private readonly flows: CityFlows) {
    FIELD.uField.value = BLANK;
  }

  update(kind: FieldKind | null, dt: number, now: FieldNow, x: number, z: number): void {
    if (!kind) return;
    FIELD.uField.value = this.tex ?? BLANK;
    if (this.tex) FIELD.uFieldBox.value.copy(this.box);
    const f = this.field;
    if (!f) {
      void this.flows.load();
      this.open(x, z);
      return;
    }
    // (the hour under way is finished first: a slow machine would start anew for ever)
    if (!f.busy) {
      f.aim(Math.floor(now.hour) % 24, this.flowsRev !== this.flows.rev);
      this.flowsRev = this.flows.rev;
    }
    const t0 = performance.now();
    const budget = Math.max(BUDGET_MS, dt * 1000 * SHARE);
    while (f.busy && performance.now() - t0 < budget) f.work(24);
    this.lookT -= dt;
    if (this.lookT <= 0) {
      this.lookT = LOOK_S;
      this.month = now.month;
      this.spread = Math.round(20 * dispersion(now.wind, now.fog, now.rain)) / 20;
    }
    const key = `${kind}|${f.rev}|${kind === 'air' ? `${this.month}|${this.spread}` : ''}`;
    if (f.rev > 0 && key !== this.shown && this.fade >= 1) {
      this.from.set(this.tex!.image.data as Uint8Array);
      f.paint(kind, this.month, this.spread, this.to);
      this.fade = this.shown ? 0 : 0.999;
      this.shown = key;
    }
    if (this.fade >= 1) return;
    this.fade = Math.min(1, this.fade + dt / FADE_S);
    const a = this.tex!.image.data as Uint8Array;
    for (let i = 0; i < a.length; i++) a[i] = this.from[i]! + (this.to[i]! - this.from[i]!) * this.fade;
    this.tex!.needsUpdate = true;
  }

  /** The field, once the streets are there, worked out from (x, z) outwards. */
  private open(x: number, z: number): void {
    const { net, macro } = this.flows;
    if (!net || !macro) return;
    const f = new StreetField(net, macro);
    f.from(x, z);
    this.flowsRev = this.flows.rev;
    const n = 4 * f.nx * f.nz;
    this.from = new Uint8Array(n).fill(UNKNOWN);
    this.to = new Uint8Array(n);
    this.tex = new THREE.DataTexture(new Uint8Array(n).fill(UNKNOWN), f.nx, f.nz);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
    const cell = 25;
    this.box.set(f.x0, f.z0, 1 / (f.nx * cell), 1 / (f.nz * cell));
    this.field = f;
  }

  /** What it is like at (x, z) now, or null while the field is not there yet. */
  read(x: number, z: number): FieldReading | null {
    const f = this.field;
    if (!f?.knows(x, z)) return null;
    return {
      no2: f.no2At(x, z, this.month, this.spread),
      pm: f.pmAt(x, z, this.month, this.spread),
      db: f.dbAt(x, z),
    };
  }

  dispose(): void {
    this.tex?.dispose();
  }
}
