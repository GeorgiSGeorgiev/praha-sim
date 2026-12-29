// The small things of the streets that come as one file each: stops, benches with bins and lamps, staircases.
import type * as THREE from 'three';
import type { StairsFile } from '../../core/staircases';
import { Furniture, type FurnitureFile } from './furniture';
import { StairLayer } from './staircases';
import { Stops, type StopsFile } from './stops';

type Load = <T>(name: 'stops' | 'furniture' | 'staircases') => Promise<T | null>;

export class CityProps {
  private stops: Stops | null = null;
  private furniture: Furniture | null = null;
  private stairs: StairLayer | null = null;
  private gone = false;

  /** `near`: the furniture round the camera, for the first picture; `later`: the city can be used now. */
  constructor(
    private readonly scene: THREE.Scene,
    load: Load,
    near: Promise<FurnitureFile | null>,
    later: Promise<void>,
  ) {
    void load<StopsFile>('stops').then((f) => {
      if (f && !this.gone) scene.add(...(this.stops = new Stops(f)).meshes);
    });
    void near.then(async (f) => {
      if (f) this.furnish(f);
      if (f) await later;
      const all = await load<FurnitureFile>('furniture');
      if (all) this.furnish(all);
    });
    void load<StairsFile>('staircases').then((f) => {
      if (f && !this.gone) scene.add((this.stairs = new StairLayer(f)).group);
    });
  }

  private furnish(f: FurnitureFile): void {
    if (this.gone) return;
    this.furniture?.dispose();
    this.scene.add((this.furniture = new Furniture(f)).group);
  }

  /** What one stands on at (x, z) where the ground is at y: the tread of a staircase over it. */
  footing(x: number, z: number, y: number): number {
    const top = this.stairs ? this.stairs.stairs.heightAt(x, z) : NaN;
    return top > y || Number.isNaN(y) ? top : y;
  }

  update(eye: THREE.Vector3): void {
    this.stops?.update(eye);
    this.furniture?.update(eye);
    this.stairs?.update(eye);
  }

  dispose(): void {
    this.gone = true;
    this.stops?.dispose();
    this.furniture?.dispose();
    this.stairs?.dispose();
  }
}
