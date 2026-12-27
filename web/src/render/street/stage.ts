// What the parts of a street event draw with (layer.ts gives it to them).
import type * as THREE from 'three';
import type { Glow } from './glow';
import type { Kit } from './kit';
import type { Signs } from './film/signs';
import type { Soft } from './soft';

/** A sign, a flag, a megaphone (looks.ts RAISE). */
export type Raise = 1 | 2 | 3;

export interface Stage {
  kit: Kit;
  glow: Glow;
  soft: Soft;
  signs: Signs;
  eye: THREE.Vector3;
  /** The middle of the event on the ground. */
  at: THREE.Vector3;
  /** Height of the street, or of the deck `y` (NaN: none). */
  ground(x: number, z: number, y?: number): number;
  raise(what: Raise, x: number, y: number, z: number, h: number, seed: number, high: number): void;
  /** The ground there gives a jolt: the camera feels it when it is near. */
  shakes(x: number, z: number, much: number): void;
  /** Something is heard there now. */
  bang(what: 'shot' | 'boom' | 'crash', x: number, y: number, z: number, loud: number): void;
  fence(x: number, y: number, z: number, h: number, high: number): void;
}
