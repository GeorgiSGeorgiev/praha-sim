// A person, low-poly but readable: shoes, legs with knees, hips, waist and chest, arms with elbows and hands, neck,
// head and hair; skirts, dresses, long coats, long hair (wardrobe.ts) and optional accessories (dog, pram, backpack, shopping bags, briefcase, camera, hat,
// police cap). Animation groups (aPart, see person-pose.ts): 0 body, 1–2 legs, 3–4 arms, 5 head,
// 6 a tool in the right hand. Accessories hide unless the instance's mask (aPose.z) has their bit.
import type * as THREE from 'three';
import { GRIP } from '../../core/acting/held';
import { fixed, GeoBuilder } from './geo-builder';
import { COAT, DRESS, GOWN, LONG_HAIR, SKIRT, TIED_HAIR } from './wardrobe';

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

/** Skin and hair take the colours of the person's look (batch.ts LOOK_SHIFT); told apart by their shade. */
export const SKIN_SHADE = 0.8;
export const HAIR_SHADE = 0.7;
const SKIN = fixed(0xc9977c);
const HAIR = fixed(0x3a2a20);
const SHOE = fixed(0x1e1c1b);
const BAG_A = fixed(0xe8e1d0);
const BAG_B = fixed(0xb73a35);
const LEATHER = fixed(0x3b2a1e);
const CAP = fixed(0x182338);

/**
 * Built in metres for a 1.72 m person (the kind's look scales it to its own height). `companion`
 * builds only a busker's guitar, a separate small batch drawn for the few who have one,
 * so everyone else does not run their vertices. `crew` dresses people at work (fx/fire-crews.ts,
 * fx/works-layer.ts): a helmet and reflective bands, and a shovel for the works. `robes`: with the gown to the
 * ground, for those who dress up (street/kit.ts).
 */
export function personShape(
  length: number,
  width: number,
  companion = false,
  crew: 'fire' | 'works' | null = null,
  robes = false,
): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const H = 1.72;
  if (companion) {
    guitar(b);
    return b.build(length, H, width);
  }
  limbs(b);
  trunk(b);
  headOf(b);
  skirt(b, SKIRT | DRESS);
  longCoat(b, COAT);
  if (robes) gown(b, GOWN);
  if (crew) dressed(b, crew);
  // accessories
  carried(b);
  b.optional = 0;
  // plan in metres; heights as a share of 1.72 m, so each kind's height scales the whole person
  return b.build(length, H, width);
}

/**
 * The same person for those farther off (people-batch.ts): same outline, colours, joints and things
 * carried, fewer sides, a third of the faces.
 */
export function plainPersonShape(length: number, width: number, robes = false): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const [s, leg, arm] of [
    [-1, 1, 3],
    [1, 2, 4],
  ] as const) {
    b.set(0.6, null, 0, leg);
    b.loft([[0.84, 0.095, 0.085], [0.46, 0.068, 0.062], [0.07, 0.057, 0.052]], 4, s * 0.1); // prettier-ignore
    b.set(1, SHOE, 0, leg);
    b.prism([[-0.075, 0], [0.175, 0], [0.05, 0.1], [-0.07, 0.1]], s * 0.1 - 0.05, s * 0.1 + 0.05); // prettier-ignore
    b.set(0.92, null, 0, arm);
    b.loft(
      [
        [1.425, 0.05, 0.042],
        [1.1, 0.055, 0.048],
        [0.83, 0.04, 0.038],
      ],
      3,
      s * 0.225,
    );
    b.set(SKIN_SHADE, SKIN, 0, arm);
    b.loft([[0.84, 0.03, 0.026], [0.735, 0.034, 0.026]], 3, s * 0.225); // prettier-ignore
  }
  b.set(0.6, null, 0, 0);
  b.loft([[0.77, 0.1, 0.165], [0.96, 0.102, 0.158]], 6); // prettier-ignore
  b.set(1, null, 0, 0);
  b.loft([[0.93, 0.108, 0.168], [1.07, 0.1, 0.155], [1.3, 0.116, 0.195], [1.465, 0.05, 0.08]], 6); // prettier-ignore
  b.set(SKIN_SHADE, SKIN, 0, 5);
  b.lathe(0.01, 0, 0.095, 0.085, [[0.5, 1.42], [1, 1.55], [0.6, 1.69]], 5); // prettier-ignore
  b.set(HAIR_SHADE, HAIR, 0, 5);
  b.lathe(-0.012, 0, 0.1, 0.093, [[0.99, 1.6], [0.55, 1.725]], 5); // prettier-ignore
  b.set(HAIR_SHADE, HAIR, LONG_HAIR, 5);
  b.loft([[1.68, 0.08, 0.082, -0.012], [1.38, 0.122, 0.125, -0.03]], 3, 0, 68, 292, HAIR_SHADE); // prettier-ignore
  b.groupAt = clothGroup;
  b.set(0.96, null, SKIRT | DRESS, 0);
  b.loft([[1.04, 0.106, 0.152], [0.86, 0.142, 0.196], [0.52, 0.2, 0.245]], 6); // prettier-ignore
  b.groupAt = null;
  b.set(1, null, COAT, 0);
  b.loft([[1.47, 0.066, 0.11], [1.37, 0.12, 0.21], [1.05, 0.124, 0.18]], 5, 0, 24, 336); // prettier-ignore
  b.groupAt = clothGroup;
  b.loft([[1.05, 0.124, 0.18], [0.85, 0.152, 0.21], [0.36, 0.192, 0.244]], 5, 0, 22, 338, 0.7); // prettier-ignore
  b.groupAt = null;
  if (robes) gown(b, GOWN);
  carried(b, true);
  b.optional = 0;
  return b.build(length, 1.72, width);
}

/**
 * The same person from so far that they are some 18 pixels high (people-batch.ts): the outline, the colours and the
 * joints, three sides to a limb; of what they wear or carry only what one still makes out.
 */
export function tinyPersonShape(length: number, width: number, robes = false): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const [s, leg, arm] of [
    [-1, 1, 3],
    [1, 2, 4],
  ] as const) {
    b.set(0.6, null, 0, leg);
    b.loft([[0.84, 0.1, 0.09], [0.46, 0.075, 0.068], [0.05, 0.07, 0.06]], 3, s * 0.1); // prettier-ignore
    b.set(0.92, null, 0, arm);
    b.loft([[1.425, 0.055, 0.046], [1.1, 0.058, 0.05], [0.76, 0.042, 0.038]], 3, s * 0.225); // prettier-ignore
  }
  b.set(0.6, null, 0, 0);
  b.loft([[0.77, 0.1, 0.165], [0.96, 0.102, 0.158]], 4); // prettier-ignore
  b.set(1, null, 0, 0);
  b.loft([[0.93, 0.112, 0.172], [1.3, 0.122, 0.2], [1.465, 0.05, 0.08]], 4); // prettier-ignore
  b.set(SKIN_SHADE, SKIN, 0, 5);
  b.loft([[1.44, 0.05, 0.05], [1.62, 0.1, 0.09]], 4); // prettier-ignore
  b.set(HAIR_SHADE, HAIR, 0, 5);
  b.loft([[1.6, 0.108, 0.1], [1.725, 0.05, 0.05]], 4); // prettier-ignore
  b.lid([1.725, 0.05, 0.05], 4, true);
  b.groupAt = clothGroup;
  b.set(0.96, null, SKIRT | DRESS, 0);
  b.loft([[1.04, 0.106, 0.152], [0.52, 0.2, 0.245]], 4); // prettier-ignore
  b.set(1, null, COAT, 0);
  b.loft([[1.4, 0.12, 0.2], [1.05, 0.13, 0.19], [0.36, 0.195, 0.25]], 4); // prettier-ignore
  b.groupAt = null;
  if (robes) gown(b, GOWN);
  b.set(1, fixed(0x2f5d7c), ACC_BACKPACK, 0);
  b.box(-0.26, -0.11, 0.98, 1.38, -0.15, 0.15);
  b.set(1, fixed(0x1f9e8f), ACC_BOX, 0);
  b.box(-0.52, -0.12, 0.96, 1.4, -0.22, 0.22);
  b.set(1, fixed(0xe7dcc0), ACC_HAT, 5);
  b.lathe(0, 0, 0.19, 0.19, [[1, 1.67], [0.5, 1.78]], 4); // prettier-ignore
  b.optional = 0;
  return b.build(length, 1.72, width);
}

/** The group of cloth over both legs: how far it belongs to the right one. From the hips up it is the body's. */
export const clothGroup = (_x: number, y: number, z: number): number =>
  y > 0.86 ? 0 : 1 + Math.min(1, Math.max(0, 0.5 + z / 0.2));

/** Legs in trousers with a knee, shoes, arms with an elbow, hands. */
function limbs(b: GeoBuilder): void {
  for (const [s, leg, arm] of [
    [-1, 1, 3],
    [1, 2, 4],
  ] as const) {
    // (shade 0.6 of the instance colour: the batch gives it that of the trousers)
    b.set(0.6, null, 0, leg);
    b.loft([[0.84, 0.095, 0.085], [0.46, 0.066, 0.06], [0.075, 0.055, 0.05]], 6, s * 0.1); // prettier-ignore
    b.set(1, SHOE, 0, leg);
    b.prism([[-0.075, 0], [0.17, 0], [0.175, 0.04], [0.05, 0.1], [-0.07, 0.1]], s * 0.1 - 0.05, s * 0.1 + 0.05); // prettier-ignore
    b.set(0.92, null, 0, arm);
    b.loft([[1.425, 0.038, 0.034], [1.36, 0.058, 0.047], [1.1, 0.05, 0.044], [0.83, 0.037, 0.035]], 5, s * 0.225); // prettier-ignore
    b.lid([1.425, 0.038, 0.034], 5, true, s * 0.225);
    b.set(SKIN_SHADE, SKIN, 0, arm);
    b.loft([[0.84, 0.03, 0.026], [0.735, 0.036, 0.024]], 4, s * 0.225); // prettier-ignore
    b.lid([0.735, 0.036, 0.024], 4, false, s * 0.225);
  }
}

/** Hips in the colour of the trousers, a waist, a chest and round shoulders. */
function trunk(b: GeoBuilder): void {
  b.set(0.6, null, 0, 0);
  b.loft([[0.77, 0.1, 0.165], [0.96, 0.102, 0.158]], 8); // prettier-ignore
  b.lid([0.77, 0.1, 0.165], 8, false);
  b.set(1, null, 0, 0);
  b.loft([[0.93, 0.108, 0.168], [1.07, 0.1, 0.155], [1.27, 0.118, 0.185], [1.385, 0.092, 0.198], [1.43, 0.066, 0.14], [1.465, 0.048, 0.07]], 8); // prettier-ignore
  b.lid([1.465, 0.048, 0.07], 8, true);
  b.lid([0.93, 0.108, 0.168], 8, false);
}

/** Neck, head, short hair; long hair and a tail for those who have it. */
function headOf(b: GeoBuilder): void {
  b.set(SKIN_SHADE, SKIN, 0, 5);
  b.loft([[1.42, 0.045, 0.045], [1.5, 0.042, 0.042]], 5); // prettier-ignore
  b.lathe(0.01, 0, 0.095, 0.085, [
    [0.75, 1.47],
    [1, 1.55],
    [0.95, 1.64],
    [0.6, 1.7],
  ]);
  b.set(HAIR_SHADE, HAIR, 0, 5);
  b.lathe(-0.012, 0, 0.1, 0.093, [
    [0.97, 1.6],
    [0.93, 1.66],
    [0.55, 1.725],
  ]);
  b.set(HAIR_SHADE, HAIR, LONG_HAIR, 5);
  b.loft([[1.68, 0.08, 0.082, -0.012], [1.58, 0.112, 0.112, -0.016], [1.38, 0.122, 0.125, -0.03]], 5, 0, 68, 292, HAIR_SHADE); // prettier-ignore
  b.set(HAIR_SHADE, HAIR, TIED_HAIR, 5);
  b.taper(-0.17, -0.1, 1.36, 1.6, -0.03, 0.03, 1.1, 1.5);
}

/** A skirt to the knee, round, from a waist. */
function skirt(b: GeoBuilder, bits: number): void {
  b.groupAt = clothGroup;
  b.set(0.96, null, bits, 0);
  b.loft([[1.04, 0.106, 0.152], [0.86, 0.142, 0.196], [0.52, 0.2, 0.245]], 8); // prettier-ignore
  b.set(0.7);
  b.lid([0.53, 0.198, 0.243], 8, false);
  b.groupAt = null;
}

/** From a waist to the ground, in folds. */
function gown(b: GeoBuilder, bits: number): void {
  b.groupAt = clothGroup;
  b.set(0.96, null, bits, 0);
  b.loft([[1.06, 0.108, 0.158], [0.86, 0.146, 0.198], [0.46, 0.2, 0.25], [0.035, 0.27, 0.31]], 12); // prettier-ignore
  b.set(0.6);
  b.lid([0.05, 0.268, 0.308], 12, false);
  b.groupAt = null;
}

/** A coat to below the knee, open in front, closed over the shoulders; the halves go with the legs. */
export function longCoat(b: GeoBuilder, bits: number, hem = 0.36): void {
  b.set(1, null, bits, 0);
  b.loft([[1.482, 0.062, 0.084], [1.44, 0.086, 0.158], [1.39, 0.112, 0.212], [1.27, 0.148, 0.203], [1.05, 0.124, 0.18]], 7, 0, 24, 336); // prettier-ignore
  b.groupAt = clothGroup;
  b.loft([[1.05, 0.124, 0.18], [0.85, 0.152, 0.21], [0.52, 0.18, 0.232], [hem, 0.192, 0.244]], 7, 0, 22, 338, 0.7); // prettier-ignore
  b.groupAt = null;
  // the lapels
  b.set(0.8);
  for (const s of [-1, 1]) b.quad([0.15, 1.1, s * 0.055], [0.158, 1.12, s * 0.082], [0.105, 1.44, s * 0.095], [0.098, 1.46, s * 0.055], [-1, 1.3, 0]); // prettier-ignore
}

/** What a busker has: the guitar and its case (companions.ts). */
function guitar(b: GeoBuilder): void {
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
    // (a shovel, both hands on it)
    b.set(1, fixed(0x8a6a42), 0, 6);
    b.beam([-0.05, 1.2, 0.2], [0.16, 0.25, 0.2], 0.04);
    b.set(1, fixed(0x4a4d50), 0, 6);
    b.beam([0.15, 0.27, 0.2], [0.21, 0.02, 0.2], 0.13);
  }
  b.optional = 0;
}

/** Things worn or carried, each shown by its accessory bit. `plain`: without what is a pixel wide from afar. */
function carried(b: GeoBuilder, plain = false): void {
  b.set(1, fixed(0x2f5d7c), ACC_BACKPACK, 0);
  b.box(-0.26, -0.11, 0.98, 1.38, -0.15, 0.15);
  b.set(1, fixed(0x1f9e8f), ACC_BOX, 0);
  // (without the faces nobody sees: against the back, and below)
  const c: [number, number, number] = [-0.32, 1.18, 0];
  b.quad([-0.52, 0.96, -0.22], [-0.52, 0.96, 0.22], [-0.52, 1.4, 0.22], [-0.52, 1.4, -0.22], c);
  b.quad([-0.52, 1.4, -0.22], [-0.52, 1.4, 0.22], [-0.12, 1.4, 0.22], [-0.12, 1.4, -0.22], c);
  for (const z of [-0.22, 0.22])
    b.quad([-0.52, 0.96, z], [-0.12, 0.96, z], [-0.12, 1.4, z], [-0.52, 1.4, z], c);
  // (these hang from the fist, their handles in it: person-pose.ts GRIP)
  const [gx, gy, gz] = GRIP;
  b.set(1, BAG_A, ACC_BAGS, 9);
  b.box(gx - 0.12, gx + 0.12, gy - 0.41, gy - 0.12, -gz - 0.04, -gz + 0.04);
  if (!plain) b.beam([gx, gy - 0.13, -gz], [gx, gy + 0.01, -gz], 0.03);
  b.set(1, BAG_B, ACC_BAGS, 7);
  b.box(gx - 0.11, gx + 0.11, gy - 0.38, gy - 0.12, gz - 0.04, gz + 0.04);
  if (!plain) b.beam([gx, gy - 0.13, gz], [gx, gy + 0.01, gz], 0.03);
  b.set(1, LEATHER, ACC_BRIEFCASE, 7);
  b.box(gx - 0.19, gx + 0.19, gy - 0.34, gy - 0.045, gz - 0.035, gz + 0.035);
  if (!plain) {
    b.box(gx - 0.07, gx + 0.07, gy - 0.047, gy + 0.01, gz - 0.011, gz + 0.011);
    // a phone, while they take a picture
    b.set(1, fixed(0x101114), 0, 10);
    b.box(gx - 0.006, gx + 0.006, gy - 0.04, gy + 0.04, gz - 0.08, gz + 0.08);
  }
  if (!plain) {
    b.set(1, fixed(0x111111), ACC_CAMERA, 0);
    b.box(0.11, 0.18, 1.12, 1.22, -0.07, 0.07);
  }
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
  if (!plain) b.box(0.08, 0.17, 1.64, 1.66, -0.08, 0.08); // visor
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
