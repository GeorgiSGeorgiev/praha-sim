// Prague Zoo (docs/schemas.md "zoo.json"): its enclosures, furniture, animals, visitors and chairlift. This file is a
// chunk of its own, loaded with its data when the camera first comes near (gate.ts), so that who never goes there
// never waits for it.
import * as THREE from 'three';
import type { TileManager } from '../tiles/tile-manager';
import type { ZooFile } from './data';
import { clearGround, paintGround, ZOO_GROUND } from './ground';
import { uZooIn, uZooTime } from './look';
import { Signs } from './signs';
import { Still } from './still';
import { Wildlife } from './wildlife';

export interface ZooWorld {
  scene: THREE.Scene;
  tiles: TileManager;
  /** What still things cast shadows on has changed. */
  shadows: () => void;
}

export interface ZooNow {
  /** Real seconds and seconds as agents move (0 while paused). */
  dt: number;
  pace: number;
  /** Seconds that animals and people have moved so far (layer.ts keeps it). */
  clock?: number;
  /** Prague local time, ms, and hours of the day. */
  time: number;
  hour: number;
  month: number;
  day: number;
  rain: number;
  temp: number;
  camera: THREE.PerspectiveCamera;
  height: number;
}

const NOBODY: ReadonlySet<string> = new Set();

export class ZooLayer {
  readonly still: Still;
  readonly wild: Wildlife;
  private readonly signs: Signs;
  private clock = 0;

  constructor(
    readonly zoo: ZooFile,
    world: ZooWorld,
  ) {
    paintGround(zoo);
    this.signs = new Signs(zoo);
    this.still = new Still(zoo, world.tiles, this.signs, world.shadows);
    world.scene.add(this.still.root);
    this.wild = new Wildlife(zoo, world.tiles, world.scene);
  }

  update(now: ZooNow): void {
    uZooTime.value = (uZooTime.value + Math.min(now.dt, 0.1)) % 1000;
    this.still.update(now.camera.position, now.dt);
    ZOO_GROUND.uZooOn.value = uZooIn.value;
    now.clock = this.clock = (this.clock + Math.min(now.pace, 1)) % 6283.1853;
    this.wild.update(now, NOBODY);
  }

  get idle(): boolean {
    return this.still.stats().ready;
  }

  stats(): Record<string, unknown> {
    return { ...this.still.stats(), ...this.wild.stats() };
  }

  dispose(): void {
    this.still.dispose();
    this.wild.dispose();
    this.signs.dispose();
    clearGround();
  }
}
