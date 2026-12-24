// A person, low-poly but readable: shoes, legs, hips, a tapered torso, arms with hands, neck, head
// and hair, plus optional accessories (dog, pram, backpack, shopping bags, briefcase, camera, hat,
// police cap). Animation groups (aPart, see batch.ts POSE_VERTEX): 0 body, 1–2 legs, 3–4 arms, 5 head,
// 6 dog, 7 pram. Accessories hide unless the instance's mask (aPose.z) has their bit.
import type * as THREE from 'three';
import { fixed, GeoBuilder } from './geo-builder';

export const ACC_DOG = 1;
export const ACC_PRAM = 2;
export const ACC_BACKPACK = 4;
export const ACC_BAGS = 8;
export const ACC_BRIEFCASE = 16;
export const ACC_CAMERA = 32;
export const ACC_HAT = 64;
export const ACC_CAP = 128;
/** A rider's helmet. */
export const ACC_HELMET = 256;
/** A guitar held before the body, and its open case on the ground. */
export const ACC_GUITAR = 512;
/** The square box of a food courier (plain, no name on it). */
export const ACC_BOX = 1024;

const SKIN = fixed(0xc9977c);
const HAIR = fixed(0x3a2a20);
const SHOE = fixed(0x1e1c1b);
const DOG = fixed(0x5b4128);
const PRAM = fixed(0x23272d);
const BAG_A = fixed(0xe8e1d0);
const BAG_B = fixed(0xb73a35);
const LEATHER = fixed(0x3b2a1e);
const CAP = fixed(0x182338);

/**
 * Built in metres for a 1.72 m person (the kind's look scales it to its own height). `companion`
 * builds only the dog and the pram, a separate small batch drawn for the few people who have one,
 * so everyone else does not run their vertices. `crew` dresses people at work (fx/fire-crews.ts,
 * fx/works-layer.ts): a helmet and reflective bands, and a shovel for the works.
 */
export function personShape(
  length: number,
  width: number,
  companion = false,
  crew: 'fire' | 'works' | null = null,
): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const H = 1.72;
  if (companion) {
    companions(b);
    return b.build(length, H, width);
  }
  // legs (trousers: shade 0.6 of the instance colour, the batch re-tints them per instance)
  for (const [side, grp] of [
    [-1, 1],
    [1, 2],
  ] as const) {
    const z = side * 0.1;
    b.set(0.6, null, 0, grp);
    b.taper(-0.08, 0.08, 0.08, 0.82, z - 0.075, z + 0.075, 1.25);
    b.set(1, SHOE, 0, grp);
    b.box(-0.08, 0.15, 0, 0.08, z - 0.06, z + 0.06);
  }
  // hips and torso (shirt / jacket in the instance colour)
  b.set(0.6, null, 0, 0);
  b.box(-0.1, 0.1, 0.8, 0.92, -0.18, 0.18);
  b.set(1, null, 0, 0);
  b.taper(-0.11, 0.11, 0.9, 1.42, -0.17, 0.17, 1.05, 1.28);
  // arms (sleeves) and hands
  for (const [side, grp] of [
    [-1, 3],
    [1, 4],
  ] as const) {
    const z = side * 0.25;
    b.set(0.92, null, 0, grp);
    b.taper(-0.05, 0.05, 0.85, 1.4, z - 0.045, z + 0.045, 1.2);
    b.set(1, SKIN, 0, grp);
    b.box(-0.04, 0.04, 0.74, 0.85, z - 0.03, z + 0.03);
  }
  // neck, head, hair
  b.set(1, SKIN, 0, 5);
  b.box(-0.04, 0.04, 1.4, 1.48, -0.045, 0.045);
  b.lathe(0.01, 0, 0.095, 0.085, [
    [0.75, 1.47],
    [1, 1.55],
    [0.95, 1.64],
    [0.6, 1.7],
  ]);
  b.set(1, HAIR, 0, 5);
  b.lathe(-0.01, 0, 0.1, 0.09, [
    [0.97, 1.6],
    [0.92, 1.66],
    [0.55, 1.72],
  ]);
  if (crew) dressed(b, crew);
  // accessories
  carried(b);
  b.optional = 0;
  // plan in metres; heights as a share of 1.72 m, so each kind's height scales the whole person
  return b.build(length, H, width);
}

/** A dog on the right and a pram pushed in front (person-shape companion batch). */
function companions(b: GeoBuilder): void {
  b.set(1, DOG, ACC_DOG, 6);
  b.box(0.45, 0.95, 0.2, 0.42, 0.25, 0.43); // body
  b.box(0.92, 1.1, 0.35, 0.52, 0.28, 0.4); // head
  b.box(0.48, 0.55, 0, 0.22, 0.27, 0.41);
  b.box(0.85, 0.92, 0, 0.22, 0.27, 0.41);
  b.set(1, PRAM, ACC_PRAM, 7);
  b.box(0.35, 1.05, 0.3, 0.8, -0.27, 0.27);
  b.box(0.3, 0.55, 0.8, 1.02, -0.27, 0.27); // hood
  b.set(1, fixed(0x101010), ACC_PRAM, 7);
  b.wheel(0.42, 0.12, 0.12, -0.3, -0.25, 5);
  b.wheel(0.42, 0.12, 0.12, 0.25, 0.3, 5);
  b.wheel(0.98, 0.12, 0.12, -0.3, -0.25, 5);
  b.wheel(0.98, 0.12, 0.12, 0.25, 0.3, 5);
  b.beam([0.35, 0.8, -0.22], [0.12, 1.0, -0.22], 0.03);
  b.beam([0.35, 0.8, 0.22], [0.12, 1.0, 0.22], 0.03);
  // guitar (body on the right hip, neck to the left hand) and its case, open for coins
  b.set(1, fixed(0xa8672f), ACC_GUITAR, 0);
  b.prism(
    [
      [0.16, 0.86],
      [0.26, 0.86],
      [0.26, 1.18],
      [0.16, 1.18],
    ],
    -0.06,
    0.24,
  );
  b.set(1, fixed(0x2a1c12), ACC_GUITAR, 0);
  b.beam([0.23, 1.04, -0.05], [0.24, 1.24, -0.52], 0.045);
  b.set(1, fixed(0x4a1c26), ACC_GUITAR, 0);
  b.box(0.75, 1.05, 0, 0.09, -0.5, 0.5);
  b.optional = 0;
}

/** Helmet, reflective bands and, for road works, a shovel in the right hand. */
function dressed(b: GeoBuilder, crew: 'fire' | 'works'): void {
  b.set(1, fixed(crew === 'fire' ? 0xe9e6d8 : 0xf0c020), 0, 5);
  b.lathe(0, 0, 0.135, 0.12, [
    [1.15, 1.6],
    [1, 1.64],
    [0.9, 1.72],
    [0.45, 1.78],
  ]);
  b.set(1, fixed(crew === 'fire' ? 0xd8dc4a : 0xe4e6e2), 0, 0);
  b.box(-0.125, 0.125, 1.02, 1.07, -0.185, 0.185);
  b.box(-0.135, 0.135, 1.2, 1.25, -0.2, 0.2);
  if (crew === 'works') {
    b.set(1, fixed(0x8a6a42), 0, 4);
    b.box(-0.02, 0.02, 0.3, 1.15, 0.2, 0.24);
    b.set(1, fixed(0x4a4d50), 0, 4);
    b.box(-0.015, 0.03, 0.02, 0.32, 0.12, 0.32);
  }
  b.optional = 0;
}

/** Things worn or carried, each shown by its accessory bit. */
function carried(b: GeoBuilder): void {
  b.set(1, fixed(0x2f5d7c), ACC_BACKPACK, 0);
  b.box(-0.26, -0.11, 0.98, 1.38, -0.15, 0.15);
  b.set(1, fixed(0x1f9e8f), ACC_BOX, 0);
  // (without the faces nobody sees: against the back, and below)
  const c: [number, number, number] = [-0.32, 1.18, 0];
  b.quad([-0.52, 0.96, -0.22], [-0.52, 0.96, 0.22], [-0.52, 1.4, 0.22], [-0.52, 1.4, -0.22], c);
  b.quad([-0.52, 1.4, -0.22], [-0.52, 1.4, 0.22], [-0.12, 1.4, 0.22], [-0.12, 1.4, -0.22], c);
  for (const z of [-0.22, 0.22])
    b.quad([-0.52, 0.96, z], [-0.12, 0.96, z], [-0.12, 1.4, z], [-0.52, 1.4, z], c);
  b.set(1, BAG_A, ACC_BAGS, 3);
  b.box(-0.08, 0.1, 0.42, 0.74, -0.33, -0.25);
  b.set(1, BAG_B, ACC_BAGS, 4);
  b.box(-0.07, 0.09, 0.46, 0.74, 0.25, 0.32);
  b.set(1, LEATHER, ACC_BRIEFCASE, 4);
  b.box(-0.17, 0.17, 0.5, 0.76, 0.27, 0.33);
  b.set(1, fixed(0x111111), ACC_CAMERA, 0);
  b.box(0.11, 0.18, 1.12, 1.22, -0.07, 0.07);
  b.set(1, fixed(0xe7dcc0), ACC_HAT, 5); // sun hat
  b.lathe(
    0,
    0,
    0.19,
    0.19,
    [
      [1, 1.66],
      [1, 1.68],
      [0.55, 1.68],
      [0.5, 1.78],
    ],
    5,
  );
  b.set(1, CAP, ACC_CAP, 5); // police cap
  b.lathe(
    0,
    0,
    0.11,
    0.105,
    [
      [1, 1.64],
      [1.1, 1.74],
      [1.05, 1.77],
    ],
    5,
  );
  b.box(0.08, 0.17, 1.64, 1.66, -0.08, 0.08); // visor
  b.set(1, fixed(0x2a2d33), ACC_HELMET, 5);
  b.lathe(
    0,
    0,
    0.135,
    0.125,
    [
      [0.92, 1.54],
      [1, 1.68],
      [0.55, 1.79],
    ],
    5,
  );
}
