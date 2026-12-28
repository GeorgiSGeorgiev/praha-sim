// Draws the railway signals (core/rail-signals.ts): masts with their lamps and low shunting signals, one
// instanced draw, faded in by distance. They stand where OpenStreetMap has them; the shape is a plain one.
import * as THREE from 'three';
import { RailSignals, type RailSignalsFile } from '../../core/rail-signals';
import { fetchJson } from '../../data/decode';
import type { KindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { fixed, GeoBuilder, lamp } from '../agents/geo-builder';
import { palette } from '../agents/ped-look';

const MAST = 1;
const LOW = 2;
const RED = 4;
const GREEN = 8;
const YELLOW = 16;
const BLUE = 32;
/** Seen to this distance, faded over the last part of it (m). */
const SEEN_M = { mast: 700, low: 250 } as const;
/** Trains are looked at this often (s). */
const LOOK_S = 0.5;
const WHITE = palette([0xffffff, 0xffffff, 0xffffff, 0xffffff]);

/** Metres, the lamps towards -x (to the trains coming along +x). */
export function signalShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const [grey, black, white, red] = [fixed(0x8d9296), fixed(0x17191b), fixed(0xe4e4de), fixed(0xb5342c)];
  // the mast with its red and white bands, the board with a white edge
  b.set(1, fixed(0x77736b), MAST).box(-0.25, 0.25, -0.3, 0.12, -0.25, 0.25);
  for (let k = 0; k < 6; k++) b.set(1, k & 1 ? white : red, MAST).box(-0.07, 0.07, 0.12 + k * 0.55, 0.67 + k * 0.55, -0.07, 0.07); // prettier-ignore
  b.set(1, white, MAST).box(-0.09, 0.02, 3.35, 5.05, -0.31, 0.31);
  b.set(1, black, MAST).box(-0.14, -0.09, 3.4, 5, -0.26, 0.26);
  b.set(1, grey, MAST).box(0.07, 0.12, 0.3, 3.5, -0.18, 0.18); // the ladder behind it
  b.set(1, fixed(0x77736b), LOW).box(-0.15, 0.15, -0.3, 0.15, -0.15, 0.15);
  b.set(1, black, LOW).box(-0.14, 0.1, 0.15, 0.85, -0.17, 0.17);
  const eye = (y: number, r: number, c: number, bit: number): void => {
    b.set(1, lamp(c), bit);
    b.quad([-0.16, y - r, -r], [-0.16, y - r, r], [-0.16, y + r, r], [-0.16, y + r, -r], [0, y, 0]);
  };
  eye(4.7, 0.11, 0xffb020, YELLOW);
  eye(4.3, 0.11, 0x25d366, GREEN);
  eye(3.9, 0.11, 0xff2a1c, RED);
  eye(0.62, 0.08, 0x3a6cff, BLUE);
  return b.build(1, 1, 1);
}

export class RailSignalsLayer {
  logic: RailSignals | null = null;
  private batch: ModelBatch | null = null;
  private ground = new Float32Array(0);
  private wait = 0;
  private asked = false;
  /** Trains in the window at the last look. */
  private running = 0;
  private readonly look: KindLook = { length: 1, width: 1, height: 1, lift: 0, color: 0xffffff, sprite: 1 };

  constructor(
    private readonly scene: THREE.Scene,
    private readonly ways: () => Promise<unknown>,
    private readonly groundAt: (x: number, z: number) => number,
    url: string | undefined,
  ) {
    if (url)
      void fetchJson<RailSignalsFile>(url)
        .then((d) => this.setData(d))
        .catch((e: unknown) => console.warn('railway signals not loaded', e));
  }

  setData(d: RailSignalsFile): void {
    if (d.version !== 1 || !d.signals.length) return;
    this.logic = new RailSignals(d.signals);
    this.ground = new Float32Array(d.signals.length).fill(NaN);
    this.batch = new ModelBatch(d.signals.length, 'rail-signals', signalShape(), { still: true });
    this.scene.add(this.batch.mesh);
  }

  update(dt: number, cam: THREE.PerspectiveCamera): void {
    const { logic, batch } = this;
    if (!logic || !batch) return;
    const e = cam.matrixWorld.elements;
    const [ex, ey, ez] = [e[12]!, e[13]!, e[14]!];
    this.wait -= dt;
    const tick = this.wait <= 0;
    if (tick) {
      this.wait = LOOK_S;
      if (batch.n) void this.trains(logic); // (only while signals are in view)
    }
    batch.n = 0;
    for (let k = 0; k < logic.rows.length; k++) {
      const r = logic.rows[k]!;
      const far = r[3] ? SEEN_M.mast : SEEN_M.low;
      const [dx, dz] = [r[0] - ex, r[1] - ez];
      if (dx * dx + dz * dz > far * far) continue;
      if (tick || Number.isNaN(this.ground[k]!)) this.ground[k] = this.groundAt(r[0], r[1]);
      const y = this.ground[k]!;
      if (Number.isNaN(y)) continue;
      const on = Math.min(1, Math.max(0, (far - Math.hypot(dx, y - ey, dz)) / (far * 0.2)));
      if (on <= 0) continue;
      const mask = r[3] === 0 ? LOW | BLUE : MAST | (r[3] === 2 ? YELLOW : logic.clear[k] ? GREEN : RED);
      batch.push(this.look, r[0], y, r[1], ((r[2] - 90) * Math.PI) / 180, WHITE, 0, 0, on, mask);
    }
    batch.commit();
  }

  private async trains(logic: RailSignals): Promise<void> {
    if (this.asked) return;
    this.asked = true;
    try {
      const ways = (await this.ways()) as number[][];
      this.running = ways.length;
      logic.look(ways);
    } finally {
      this.asked = false;
    }
  }

  /** For the tests. */
  stats(): Record<string, number> {
    const L = this.logic;
    return { signals: L?.rows.length ?? 0, drawn: this.batch?.n ?? 0, clear: L?.clear.reduce((a, b) => a + b, 0) ?? 0, trains: this.running }; // prettier-ignore
  }

  dispose(): void {
    this.batch?.dispose();
  }
}
