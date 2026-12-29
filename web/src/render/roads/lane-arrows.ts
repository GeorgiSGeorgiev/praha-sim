// The arrows painted in the lanes before a junction, as the simulation uses them (traffic/movements.ts:
// OSM turn:lanes where mapped, else an estimate): asked from the worker once its network is laid.
import type * as THREE from 'three';
import type { TileManager } from '../tiles/tile-manager';
import { RoadMarks, type Mark } from './road-marks';

const WIDTH_M = 2.2;
/** Ask again after this many frames while the network is not there yet. */
const ASK_EVERY = 120;

export class LaneArrows {
  private readonly marks: RoadMarks;
  private asked = false;
  private done = false;
  private frame = 0;

  constructor(
    scene: THREE.Scene,
    tiles: TileManager,
    private readonly ask: () => Promise<unknown>,
  ) {
    this.marks = new RoadMarks(scene, tiles, 'lane-arrows');
  }

  get count(): number {
    return this.marks.count;
  }

  update(eye: THREE.Vector3): void {
    this.marks.update(eye);
    if (this.done || this.asked || this.frame++ % ASK_EVERY !== 0) return;
    this.asked = true;
    void this.ask()
      .then((r) => {
        this.asked = false;
        const rows = r as number[][] | null;
        if (!rows || this.done) return;
        this.done = true;
        this.marks.set(
          rows.map(([ax, az, bx, bz, y, kind]): Mark => ({
            ax: ax!,
            az: az!,
            bx: bx!,
            bz: bz!,
            ya: y ?? NaN,
            yb: y ?? NaN,
            width: WIDTH_M,
            kind: kind!,
          })),
        );
      })
      .catch(() => (this.asked = false));
  }

  dispose(): void {
    this.done = true;
    this.marks.dispose();
  }
}
