// Where trees stand round the camera, as a soft picture for the mirror of the water (water-look.ts): one for all
// tiles, so that no seam runs over a pond on the border of two. Filled a few rows a frame, shown when it is whole.
import * as THREE from 'three';

const N = 256;
const CELL = 5; // m
const ROWS = 8; // a frame
const MOVED_M = 60;
const CANOPY = 128;
/** The picture reaches this far from the camera at least (m). */
export const SHORE_TREES_M = (N * CELL) / 2 - MOVED_M;

export const uShoreTrees = { value: null as THREE.DataTexture | null };
/** Corner x, z and one over its size. */
export const uShoreAt = { value: new THREE.Vector3(0, 0, 1 / (N * CELL)) };

export class ShoreTrees {
  private readonly shown: THREE.DataTexture;
  private readonly next = new Uint8Array(N * N);
  private readonly at = new THREE.Vector2(NaN, NaN);
  private row = N;
  private age = 0;
  private changed = false;

  /** `classAt`: class of the ground with the flag of the crowns; 255 none. */
  constructor(private readonly classAt: (x: number, z: number) => number) {
    const t = new THREE.DataTexture(new Uint8Array(N * N), N, N, THREE.RedFormat, THREE.UnsignedByteType);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    this.shown = uShoreTrees.value = t;
  }

  update(x: number, z: number, dt: number): void {
    this.age += dt;
    if (this.row === N) {
      // anew when the camera has moved, and now and then, as tiles come in
      const moved = !(Math.hypot(this.at.x - x, this.at.y - z) < MOVED_M);
      if (!moved && this.age < 3) return;
      this.at.set(Math.round(x / CELL) * CELL, Math.round(z / CELL) * CELL);
      this.row = this.age = 0;
    }
    const x0 = this.at.x - (N * CELL) / 2;
    const z0 = this.at.y - (N * CELL) / 2;
    const shown = this.shown.image.data as Uint8Array;
    for (const end = this.row + ROWS; this.row < end; this.row++)
      for (let i = 0; i < N; i++) {
        const c = this.classAt(x0 + (i + 0.5) * CELL, z0 + (this.row + 0.5) * CELL);
        const k = this.row * N + i;
        this.next[k] = c !== 255 && c & CANOPY ? 255 : 0;
        if (this.next[k] !== shown[k]) this.changed = true;
      }
    if (this.row < N) return;
    if (this.changed) {
      shown.set(this.next);
      this.shown.needsUpdate = true;
      this.changed = false;
    }
    uShoreAt.value.set(x0, z0, 1 / (N * CELL));
  }

  dispose(): void {
    this.shown.dispose();
    uShoreTrees.value = null;
  }
}
