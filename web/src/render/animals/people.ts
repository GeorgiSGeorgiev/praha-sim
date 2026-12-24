// Where the people near the camera are, for the small animals that step aside for them.
import type { PerspectiveCamera } from 'three';
import { isPedKind } from '../../sim/kinds';

/** Animals are seen no farther than this (m). */
const REACH_M = 170;
const MOST = 400;

export class People {
  /** x, z per person; `n` of them. */
  readonly at = new Float32Array(2 * MOST);
  n = 0;

  look(A: { n: number; id: Uint32Array; kind: Uint8Array; pos: Float32Array }, cam: PerspectiveCamera): void {
    const e = cam.matrixWorld.elements;
    const [x, z] = [e[12]!, e[14]!];
    this.n = 0;
    if (e[13]! > 700) return;
    for (let s = 0; s < A.n && this.n < MOST; s++) {
      if (!A.id[s] || !isPedKind(A.kind[s]!)) continue;
      const [px, pz] = [A.pos[4 * s]!, A.pos[4 * s + 2]!];
      if (Math.abs(px - x) > REACH_M || Math.abs(pz - z) > REACH_M) continue;
      this.at[2 * this.n] = px;
      this.at[2 * this.n++ + 1] = pz;
    }
  }
}
