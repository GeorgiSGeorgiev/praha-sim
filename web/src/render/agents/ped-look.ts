// How each kind of person looks: clothing palettes (tops and trousers), and the accessories by
// archetype (peds/archetypes.ts), chosen from the agent id so everyone keeps their look. Tourists
// wear lighter, brighter clothes and carry backpacks and cameras; shoppers carry bags; office workers
// briefcases; police wear dark blue with a cap. Colours are linear RGB, 8 per palette.
import * as THREE from 'three';
import {
  ACC_BACKPACK,
  ACC_BAGS,
  ACC_BOX,
  ACC_BRIEFCASE,
  ACC_CAMERA,
  ACC_CAP,
  ACC_DOG,
  ACC_GUITAR,
  ACC_HAT,
  ACC_HELMET,
  ACC_PRAM,
} from './person-shape';
import { bodyOf, clothesOf } from './wardrobe';

export function palette(hex: number[]): Float32Array {
  const out = new Float32Array(hex.length * 3);
  const c = new THREE.Color();
  hex.forEach((h, i) => {
    c.setHex(h);
    out.set([c.r, c.g, c.b], i * 3);
  });
  return out;
}

const EVERYDAY = palette([0x2b3a55, 0x6b6f75, 0x8c3b32, 0x3d5a45, 0xb9ab92, 0x1f2124, 0x5a4a6e, 0xc7c2b8]);
const TOURIST = palette([0xe8d9b5, 0x6fa8d6, 0xd9534f, 0xf2efe6, 0x7fb069, 0xf0a04b, 0x9b8ec4, 0x3f8f8a]);
const OFFICE = palette([0x23272d, 0x2c3e50, 0x4a4f57, 0x1b1d21, 0xdfe3e6, 0x2e3440, 0x3b3f45, 0xcdd3d8]);
const POLICE = palette([0x1d2a44, 0x1d2a44, 0x1d2a44, 0x1d2a44, 0x1d2a44, 0x1d2a44, 0x1d2a44, 0x1d2a44]);
const MOTO = palette([0x1c1d20, 0x1c1d20, 0x2a2c30, 0x3a3d42, 0x5c1f1c, 0x23304a, 0x1c1d20, 0x4a4438]);
const JOGGER = palette([0xd2553a, 0x2a9d8f, 0xe9c46a, 0x4361ee, 0xf72585, 0x90be6d, 0xff7f11, 0x9b5de5]);
const TROUSERS = palette([0x2b3442, 0x3d5a80, 0x1d1f22, 0x6b6f75, 0xb9ab92, 0x4a3b2e, 0x2f3e46, 0x8a8f96]);
const TOURIST_LEGS = palette([
  0xd8c8a0, 0x3d5a80, 0x5b7fa3, 0xe6e0d0, 0x2b3442, 0x8a7f6a, 0x6b6f75, 0x3d5a45,
]);
const DARK_LEGS = palette([0x1d1f22, 0x23272d, 0x2c3e50, 0x1b1d21, 0x1d1f22, 0x2e3440, 0x1d2a44, 0x23272d]);

const A_TOURIST = 0;
const A_STUDENT = 1;
const A_OFFICE = 2;
export const A_POLICE = 3;
export const A_JOGGER = 4;
const A_DOG = 5;
const A_PRAM = 6;
const A_ELDERLY = 7;
const A_SHOPPER = 8;
export const A_CYCLIST = 9;
/** Riders in the traffic look up their clothes by these (agent-layer.ts). */
export const A_MOTO = 40;
const A_HOMELESS = 10;
export const A_DRUNK = 11;
export const A_BUSKER = 12;
const A_PUPIL = 13;

export function pedLook() {
  return {
    top(a: number): Float32Array {
      return a === A_TOURIST || a === A_PUPIL
        ? TOURIST
        : a === A_OFFICE
          ? OFFICE
          : a === A_POLICE
            ? POLICE
            : a === A_MOTO
              ? MOTO
              : a === A_JOGGER || a === A_CYCLIST
                ? JOGGER
                : EVERYDAY;
    },
    topIndex(_a: number, id: number): number {
      return id & 7;
    },
    trousers(a: number): Float32Array {
      return a === A_TOURIST
        ? TOURIST_LEGS
        : a === A_OFFICE || a === A_POLICE || a === A_JOGGER || a === A_MOTO
          ? DARK_LEGS
          : TROUSERS;
    },
    trousersIndex(_a: number, id: number): number {
      return (id >> 3) & 7;
    },
    /** Accessory bits (person-shape.ts ACC_*) for archetype a and agent id, and the look of skin and hair. */
    mask(a: number, id: number): number {
      const uniform = a === A_POLICE || a === A_JOGGER || a === A_CYCLIST || a === A_MOTO;
      return (
        this.things(a, id) | bodyOf(id, a === A_TOURIST, a === A_ELDERLY) | (uniform ? 0 : clothesOf(id))
      );
    },
    things(a: number, id: number): number {
      const r = Math.imul(id, 2654435761) >>> 24; // 0–255, stable per id
      switch (a) {
        case A_TOURIST:
          return (r < 180 ? ACC_BACKPACK : 0) | (r % 3 === 0 ? ACC_CAMERA : 0) | (r % 5 < 2 ? ACC_HAT : 0);
        case A_STUDENT:
          return r < 150 ? ACC_BACKPACK : 0;
        case A_OFFICE:
          return r < 128 ? ACC_BRIEFCASE : 0;
        case A_POLICE:
          return ACC_CAP;
        case A_DOG:
          return ACC_DOG;
        case A_PRAM:
          return ACC_PRAM;
        case A_ELDERLY:
          return r < 80 ? ACC_HAT : 0;
        case A_SHOPPER:
          return ACC_BAGS;
        case A_CYCLIST: // helmets: about half of them, and some backpacks (estimates)
          if (r < 26) return ACC_BOX | ACC_HELMET; // a tenth of them carry food (estimate)
          return (r < 128 ? ACC_HELMET : 0) | (r % 5 < 2 ? ACC_BACKPACK : 0);
        case A_MOTO:
          return ACC_HELMET;
        case A_HOMELESS: // their things in a backpack and a bag; clothes like anybody's
          return ACC_BACKPACK | (r < 110 ? ACC_BAGS : 0);
        case A_PUPIL:
          return r < 200 ? ACC_BACKPACK : 0;
        case A_BUSKER:
          return ACC_GUITAR | (r < 90 ? ACC_HAT : 0);
        default:
          return 0;
      }
    },
  };
}
