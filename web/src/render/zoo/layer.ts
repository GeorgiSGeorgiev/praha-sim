// Prague Zoo (docs/schemas.md "zoo.json"): its enclosures, furniture, animals, visitors and chairlift. This file is a
// chunk of its own, loaded with its data when the camera first comes near (gate.ts), so that who never goes there
// never waits for it.
import * as THREE from 'three';
import type { TileManager } from '../tiles/tile-manager';
import { cardOf, type ZooCardNow } from './card';
import { inRing, type ZooFile } from './data';
import { clearGround, paintGround, ZOO_GROUND } from './ground';
import { uZooIn, uZooTime } from './look';
import { ZooPeople } from './people';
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

export class ZooLayer {
  readonly still: Still;
  readonly wild: Wildlife;
  readonly people: ZooPeople;
  private readonly signs: Signs;
  private clock = 0;

  constructor(
    readonly zoo: ZooFile,
    private readonly world: ZooWorld,
  ) {
    paintGround(zoo);
    this.signs = new Signs(zoo);
    this.still = new Still(zoo, world.tiles, this.signs, world.shadows);
    world.scene.add(this.still.root);
    this.wild = new Wildlife(zoo, world.tiles, world.scene);
    this.people = new ZooPeople(zoo, world.scene, this.wild, (x, z) => world.tiles.heightAt(x, z));
  }

  update(now: ZooNow): void {
    uZooTime.value = (uZooTime.value + Math.min(now.dt, 0.1)) % 1000;
    this.still.update(now.camera.position, now.dt);
    ZOO_GROUND.uZooOn.value = uZooIn.value;
    now.clock = this.clock = (this.clock + Math.min(now.pace, 1)) % 6283.1853;
    this.people.update(now, uZooIn.value);
    this.wild.update(now, this.people.fed);
  }

  readonly pickAnimal = (ray: THREE.Ray): { id: string; distance: number } | null => {
    const p = this.wild.pick(ray, 500);
    return p && { id: `zoo:${this.zoo.enclosures[p.enclosure]!.id}:${p.which}`, distance: p.d };
  };

  /** The enclosure whose ground the ray meets first. */
  readonly pickYard = (ray: THREE.Ray): { id: string; distance: number } | null => {
    const { origin: o, direction: d } = ray;
    const step = Math.max(0.4, 0.004 * (o.y - 180));
    let t = 0;
    for (; t < 900; t += step * (1 + t / 120)) {
      const [x, z] = [o.x + d.x * t, o.z + d.z * t];
      if (this.world.tiles.heightAt(x, z) > o.y + d.y * t) break;
    }
    if (t >= 900) return null;
    const [x, z] = [o.x + d.x * t, o.z + d.z * t];
    const e = this.zoo.enclosures.find((q) => inRing(q.ring, x, z));
    return e ? { id: `zoo:${e.id}`, distance: t } : null;
  };

  /** What the card of an enclosure or one of its animals says now. */
  readonly at = (id: string): ZooCardNow | null => cardOf(this.zoo, this.wild, id);

  get idle(): boolean {
    return this.still.stats().ready;
  }

  stats(): Record<string, unknown> {
    return { ...this.still.stats(), ...this.wild.stats(), ...this.people.stats() };
  }

  dispose(): void {
    this.still.dispose();
    this.wild.dispose();
    this.people.dispose();
    this.signs.dispose();
    clearGround();
  }
}
