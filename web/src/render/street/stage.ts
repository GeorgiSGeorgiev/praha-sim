// What the parts of a street event draw with (layer.ts gives it to them).
import type * as THREE from 'three';
import type { Glow } from './glow';
import type { Kit } from './kit';

/** A sign, a flag, a megaphone (looks.ts RAISE). */
export type Raise = 1 | 2 | 3;

export interface Stage {
  kit: Kit;
  glow: Glow;
  eye: THREE.Vector3;
  /** The middle of the event on the ground. */
  at: THREE.Vector3;
  /** Height of the street, or of the deck `y` (NaN: none). */
  ground(x: number, z: number, y?: number): number;
  raise(what: Raise, x: number, y: number, z: number, h: number, seed: number, high: number): void;
  fence(x: number, y: number, z: number, h: number, high: number): void;
}
