// What each species looks like: its body's proportions (by `form` of zoo.json, changed where the species differs)
// and its colours, in our own words from the zoo's descriptions and Wikimedia Commons photos.
import type { Bird, Plumage } from './birds';
import type { Coat, Quad } from './mammals';
import type { Crawler } from './others';

/** Drawn on the coat by the shader: see animal-look.ts. */
export const COAT = { fur: 0, zebra: 1, giraffe: 2, tiger: 3, spots: 4, rosettes: 5, whiteLines: 6, rings: 7, scutes: 8, scales: 9, feathers: 10, saddle: 11, patches: 12, skin: 13, wool: 14, belt: 15 } as const; // prettier-ignore

const ung: Quad = { bl: 0.72, bh: 0.55, w: 0.17, nl: 0.42, na: 0.85, nb: 0.17, nt: 0.095, hl: 0.33, hh: 0.17, hw: 0.13, muz: 0.55, ha: 0.55, ear: [0.15, 0.04, 0.7], lt: 0.085, lb: 0.028, ft: 0.03, tail: [0.3, 0.022, 0.014, 1.35] }; // prettier-ignore
const cat: Quad = { bl: 0.72, bh: 0.5, w: 0.165, nl: 0.24, na: 0.35, nb: 0.18, nt: 0.15, hl: 0.275, hh: 0.27, hw: 0.25, muz: 0.12, ha: 0.25, ear: [0.08, 0.04, 0.5], lt: 0.1, lb: 0.055, ft: 0.05, paw: 0.09, tail: [0.85, 0.04, 0.032, 0.95], tuck: 0.2 }; // prettier-ignore
const low: Quad = { bl: 0.72, bh: 0.3, w: 0.3, rump: 1, nl: 0.3, na: 0.2, nb: 0.26, nt: 0.2, hl: 0.5, hh: 0.36, hw: 0.32, muz: 0.6, ha: 0.3, ear: [0.1, 0.05, 0.6], lt: 0.13, lb: 0.075, ft: 0.06, paw: 0.1, tail: [0.6, 0.06, 0.04, 0.4], tuck: 0.05 }; // prettier-ignore
const monkey: Quad = { bl: 0.68, bh: 0.5, w: 0.17, rump: 0.98, nl: 0.16, na: 0.6, nb: 0.17, nt: 0.13, hl: 0.27, hh: 0.3, hw: 0.27, muz: 0.45, ha: 0.45, ear: [0.06, 0.04, 1], lt: 0.09, lb: 0.045, ft: 0.035, paw: 0.1, tail: [1.5, 0.035, 0.03, 0.3], tuck: 0.2 }; // prettier-ignore

export const QUADS: Record<string, Quad> = {
  elephant: { bl: 0.56, bh: 0.42, w: 0.235, rump: 0.93, hump: 0.05, sag: -0.02, tuck: 0.04, nl: 0.1, na: 0.6, nb: 0.25, nt: 0.2, hl: 0.31, hh: 0.4, hw: 0.31, muz: 0.2, ha: 1.05, ear: [0, 0, 0], lt: 0.12, lb: 0.092, ft: 0.085, paw: 0.02, tail: [0.5, 0.025, 0.014, 1.5], trunk: true }, // prettier-ignore
  giraffe: { bl: 0.42, bh: 0.64, w: 0.088, rump: 0.82, nl: 0.64, na: 1.1, nb: 0.1, nt: 0.04, hl: 0.145, hh: 0.07, hw: 0.055, muz: 0.6, ha: 0.5, ear: [0.045, 0.016, 0.9], lt: 0.045, lb: 0.017, ft: 0.02, tail: [0.24, 0.01, 0.012, 1.45], horns: 'ossicone', horn: 0.045, mane: 'erect' }, // prettier-ignore
  hippo: { bl: 0.7, bh: 0.27, w: 0.3, rump: 0.98, sag: 0.01, tuck: -0.03, nl: 0.14, na: 0.05, nb: 0.34, nt: 0.27, hl: 0.52, hh: 0.4, hw: 0.42, muz: -0.1, ha: 0.3, ear: [0.05, 0.03, 0.4], lt: 0.13, lb: 0.085, ft: 0.08, paw: 0.03, tail: [0.2, 0.035, 0.02, 1.4] }, // prettier-ignore
  antelope: ung,
  deer: { ...ung, nl: 0.46, nt: 0.09, tail: [0.12, 0.03, 0.025, 1.2], horns: 'antler', horn: 0.6 },
  moose: { ...ung, bl: 0.66, bh: 0.6, hump: 0.06, rump: 0.92, nl: 0.28, na: 0.5, nb: 0.17, nt: 0.13, hl: 0.38, hh: 0.16, hw: 0.12, muz: 0.15, ha: 0.75, tail: [0.05, 0.02, 0.02, 1], horns: 'palm', horn: 0.42, mane: 'beard' }, // prettier-ignore
  goat: { ...ung, bh: 0.48, w: 0.2, nl: 0.34, na: 0.75, nb: 0.18, nt: 0.12, hl: 0.3, lt: 0.1, lb: 0.036, ft: 0.036, tail: [0.14, 0.03, 0.02, 0.9], horns: 'back', horn: 0.55 }, // prettier-ignore
  sheep: { ...ung, bh: 0.42, w: 0.22, nl: 0.3, na: 0.6, nb: 0.18, nt: 0.13, hl: 0.33, muz: 0.4, ear: [0.13, 0.05, 1.1], lb: 0.038, tail: [0.28, 0.05, 0.04, 1.4], mane: 'wool' }, // prettier-ignore
  takin: { ...ung, bh: 0.42, w: 0.21, hump: 0.04, rump: 0.9, nl: 0.24, na: 0.35, nb: 0.23, nt: 0.18, hl: 0.4, hh: 0.24, hw: 0.17, muz: 0.15, ha: 0.7, lt: 0.12, lb: 0.055, ft: 0.05, tail: [0.12, 0.04, 0.03, 1.2], horns: 'bovine', horn: 0.3 }, // prettier-ignore
  bovine: { ...ung, bh: 0.44, w: 0.21, nl: 0.27, na: 0.35, nb: 0.23, nt: 0.16, hl: 0.37, hh: 0.225, hw: 0.17, muz: 0.08, ha: 0.75, ear: [0.15, 0.06, 1], lt: 0.12, lb: 0.045, ft: 0.045, tail: [0.62, 0.025, 0.022, 1.5], horns: 'back', horn: 0.3 }, // prettier-ignore
  bison: { ...ung, bl: 0.68, bh: 0.4, w: 0.18, hump: 0.1, rump: 0.78, tuck: 0.22, nl: 0.14, na: 0, nb: 0.25, nt: 0.19, hl: 0.34, hh: 0.26, hw: 0.22, muz: 0.25, ha: 1.0, ear: [0.07, 0.03, 1], lt: 0.1, lb: 0.04, ft: 0.04, tail: [0.34, 0.02, 0.018, 1.45], horns: 'bovine', horn: 0.2, mane: 'chest' }, // prettier-ignore
  camel: { ...ung, bl: 0.56, bh: 0.55, w: 0.15, nl: 0.5, na: 0.45, nb: 0.13, nt: 0.08, hl: 0.24, hh: 0.12, hw: 0.1, muz: 0.4, ha: 0.25, ear: [0.05, 0.02, 0.4], lt: 0.075, lb: 0.032, ft: 0.05, tail: [0.28, 0.018, 0.016, 1.4], camel: true, mane: 'beard' }, // prettier-ignore
  horse: { ...ung, bl: 0.68, bh: 0.5, w: 0.165, nl: 0.4, na: 0.75, nb: 0.18, nt: 0.115, hl: 0.42, hh: 0.19, hw: 0.14, muz: 0.45, ha: 0.75, ear: [0.12, 0.034, 0.15], lt: 0.105, lb: 0.036, ft: 0.042, tail: [0.6, 0.03, 0.05, 1.45], mane: 'erect' }, // prettier-ignore
  llama: { ...ung, bl: 0.62, bh: 0.5, w: 0.17, nl: 0.58, na: 1.15, nb: 0.14, nt: 0.085, hl: 0.24, hh: 0.14, hw: 0.11, muz: 0.55, ha: 0.25, ear: [0.12, 0.03, 0.15], tail: [0.18, 0.04, 0.035, 0.9] }, // prettier-ignore
  tapir: { ...ung, bl: 0.72, bh: 0.4, w: 0.23, nl: 0.24, na: 0.35, nb: 0.24, nt: 0.19, hl: 0.4, hh: 0.25, hw: 0.17, muz: 0.5, ha: 0.5, ear: [0.1, 0.05, 0.6], lt: 0.13, lb: 0.055, ft: 0.055, tail: [0.07, 0.03, 0.02, 1.2], snout: 'tapir' }, // prettier-ignore
  pig: { ...ung, bl: 0.68, bh: 0.38, w: 0.2, nl: 0.1, na: 0.2, nb: 0.28, nt: 0.24, hl: 0.52, hh: 0.34, hw: 0.24, muz: 0.6, ha: 0.45, ear: [0.16, 0.06, 0.8], lt: 0.12, lb: 0.045, ft: 0.045, tail: [0.3, 0.02, 0.015, 1.3], snout: 'pig' }, // prettier-ignore
  lion: { ...cat, tail: [0.85, 0.032, 0.045, 1.1] },
  tiger: cat,
  leopard: { ...cat, bl: 0.7, hl: 0.265, hh: 0.24, hw: 0.23, tail: [1.15, 0.05, 0.045, 0.9] },
  cheetah: { ...cat, bl: 0.68, bh: 0.56, w: 0.13, nl: 0.26, na: 0.5, nb: 0.14, nt: 0.11, hl: 0.2, hh: 0.2, hw: 0.18, lt: 0.085, lb: 0.036, ft: 0.034, tail: [0.95, 0.034, 0.034, 0.9], tuck: 0.35 }, // prettier-ignore
  smallcat: { ...cat, bh: 0.42, w: 0.22, hl: 0.35, hh: 0.36, hw: 0.36, ear: [0.12, 0.08, 0.7], tail: [0.95, 0.075, 0.07, 0.6] }, // prettier-ignore
  bear: { bl: 0.72, bh: 0.44, w: 0.22, rump: 1.02, nl: 0.36, na: 0.2, nb: 0.25, nt: 0.145, hl: 0.27, hh: 0.27, hw: 0.25, muz: 0.25, ha: 0.25, ear: [0.06, 0.05, 0.5], lt: 0.13, lb: 0.085, ft: 0.08, paw: 0.13, tail: [0.08, 0.04, 0.03, 1.1], tuck: 0.02 }, // prettier-ignore
  dog: { ...cat, bl: 0.68, bh: 0.54, w: 0.15, nl: 0.28, na: 0.5, nb: 0.19, nt: 0.125, hl: 0.27, hh: 0.225, hw: 0.21, muz: 0.4, ha: 0.25, ear: [0.13, 0.05, 0.25], lt: 0.095, lb: 0.036, ft: 0.034, tail: [0.55, 0.06, 0.05, 1.05], tuck: 0.3 }, // prettier-ignore
  hyena: { ...cat, bl: 0.68, bh: 0.54, w: 0.17, rump: 0.84, nl: 0.32, na: 0.45, nb: 0.2, nt: 0.16, hl: 0.29, hh: 0.24, hw: 0.21, muz: 0.45, ha: 0.3, ear: [0.17, 0.06, 0.3], lt: 0.1, lb: 0.042, ft: 0.04, tail: [0.38, 0.06, 0.05, 1.2], mane: 'long' }, // prettier-ignore
  coati: { ...low, bh: 0.36, w: 0.22, hl: 0.5, hh: 0.26, hw: 0.22, muz: 0.8, tail: [1.6, 0.07, 0.05, -0.9] },
  wombat: { ...low, bl: 0.74, w: 0.36, nl: 0.1, nb: 0.36, nt: 0.32, hl: 0.52, hh: 0.46, hw: 0.44, muz: 0.25, ear: [0.12, 0.06, 0.4], tail: [0.03, 0.03, 0.02, 1] }, // prettier-ignore
  devil: { ...low, bh: 0.36, w: 0.26, hl: 0.58, hh: 0.42, hw: 0.4, muz: 0.45, ear: [0.17, 0.09, 0.5], tail: [0.85, 0.08, 0.04, 0.5] }, // prettier-ignore
  otter: { ...low, bl: 0.74, bh: 0.26, w: 0.26, hl: 0.42, hh: 0.3, hw: 0.32, muz: 0.35, ear: [0.05, 0.04, 0.8], tail: [1.4, 0.13, 0.05, 0.25] }, // prettier-ignore
  marten: {
    ...low,
    bl: 0.74,
    bh: 0.36,
    w: 0.2,
    nl: 0.36,
    hl: 0.42,
    hh: 0.27,
    hw: 0.26,
    tail: [1.45, 0.08, 0.07, 0.45],
  },
  badger: {
    ...low,
    bh: 0.32,
    w: 0.3,
    hl: 0.46,
    hh: 0.34,
    hw: 0.3,
    ear: [0, 0, 0],
    tail: [0.7, 0.08, 0.06, 0.3],
  },
  mongoose: {
    ...low,
    bh: 0.35,
    w: 0.22,
    hl: 0.46,
    hh: 0.27,
    hw: 0.24,
    muz: 0.7,
    tail: [1.6, 0.09, 0.05, 0.2],
  },
  rodent: { ...low, bl: 0.78, bh: 0.26, w: 0.32, nl: 0.1, nb: 0.36, nt: 0.3, hl: 0.52, hh: 0.42, hw: 0.38, muz: 0.45, ear: [0.07, 0.06, 0.8], tail: [0.55, 0.06, 0.05, 0.2] }, // prettier-ignore
  capybara: { ...low, bl: 0.72, bh: 0.32, w: 0.25, nl: 0.12, nb: 0.3, nt: 0.26, hl: 0.46, hh: 0.33, hw: 0.23, muz: -0.1, ha: 0.12, ear: [0.07, 0.05, 0.6], lt: 0.12, lb: 0.055, ft: 0.05, tail: [0, 0, 0, 0] }, // prettier-ignore
  porcupine: { ...low, bh: 0.28, w: 0.34, hl: 0.42, hh: 0.36, hw: 0.32, muz: 0.25, ear: [0.06, 0.06, 0.8], tail: [0.2, 0.06, 0.05, 0.6], mane: 'quills' }, // prettier-ignore
  anteater: { ...low, bl: 0.66, bh: 0.42, w: 0.2, nl: 0.3, na: 0, nb: 0.2, nt: 0.12, hl: 0.72, hh: 0.17, hw: 0.13, muz: 0.72, ha: 0.45, ear: [0.05, 0.04, 0.8], lt: 0.13, lb: 0.075, ft: 0.06, tail: [1.5, 0.12, 0.16, 0.3], mane: 'erect' }, // prettier-ignore
  aardvark: { ...low, bl: 0.68, bh: 0.4, w: 0.23, rump: 1.02, hump: 0.0, nl: 0.24, nb: 0.22, nt: 0.15, hl: 0.52, hh: 0.24, hw: 0.17, muz: 0.72, ha: 0.55, ear: [0.36, 0.07, 0.25], lt: 0.14, lb: 0.07, ft: 0.055, tail: [0.95, 0.14, 0.03, 0.7], snout: 'pig' }, // prettier-ignore
  redpanda: { ...low, bh: 0.38, w: 0.27, nl: 0.16, hl: 0.4, hh: 0.4, hw: 0.42, muz: 0.45, ear: [0.17, 0.12, 0.6], tail: [1.6, 0.13, 0.12, 0.5] }, // prettier-ignore
  pangolin: {
    ...low,
    w: 0.36,
    hl: 0.5,
    hh: 0.24,
    hw: 0.22,
    muz: 0.75,
    ear: [0, 0, 0],
    tail: [1.7, 0.2, 0.06, 0.3],
  },
  monkey,
  lemur: { ...monkey, bh: 0.48, rump: 1.05, hl: 0.33, hh: 0.27, hw: 0.25, muz: 0.7, ear: [0.12, 0.08, 0.6], tail: [1.75, 0.06, 0.055, -0.85] }, // prettier-ignore
  macaque: { ...monkey, bh: 0.47, w: 0.19, hl: 0.32, hh: 0.3, hw: 0.26, tail: [0, 0, 0, 0] },
  gorilla: { bl: 0.62, bh: 0.42, w: 0.25, rump: 0.72, nl: 0.13, na: 0.75, nb: 0.23, nt: 0.18, hl: 0.27, hh: 0.33, hw: 0.23, muz: 0.25, ha: 0.7, ear: [0, 0, 0], lt: 0.115, lb: 0.075, ft: 0.055, paw: 0.08, tail: [0, 0, 0, 0], tuck: -0.02 }, // prettier-ignore
  orangutan: { bl: 0.62, bh: 0.42, w: 0.22, rump: 0.7, nl: 0.1, na: 0.7, nb: 0.2, nt: 0.16, hl: 0.27, hh: 0.31, hw: 0.23, muz: 0.25, ha: 0.7, ear: [0, 0, 0], lt: 0.095, lb: 0.06, ft: 0.045, paw: 0.1, tail: [0, 0, 0, 0], mane: 'long' }, // prettier-ignore
  tortoise: { bl: 0.6, bh: 0.32, w: 0.42, nl: 0.42, na: 0.25, nb: 0.14, nt: 0.1, hl: 0.25, hh: 0.18, hw: 0.17, muz: 0.25, ha: 0.15, ear: [0, 0, 0], lt: 0.13, lb: 0.11, ft: 0.11, paw: 0.02, tail: [0.12, 0.05, 0.02, 0.8], shell: true }, // prettier-ignore
};

const water: Bird = { bl: 0.62, deep: 0.5, wide: 0.52, tilt: 0.08, leg: 0.24, thick: 0.016, nl: 0.42, nt: 0.045, bend: 0.5, lean: 0.12, hr: 0.075, beak: 'duck', bk: 0.13, tail: [0.12, 0.8, 0.15], span: 1.8 }; // prettier-ignore
const wader: Bird = { bl: 0.52, deep: 0.46, wide: 0.42, tilt: 0.25, leg: 0.46, thick: 0.011, nl: 0.4, nt: 0.024, bend: 0.8, lean: 0.15, hr: 0.034, beak: 'spear', bk: 0.17, tail: [0.12, 0.8, 0.4], span: 1.9 }; // prettier-ignore
const percher: Bird = { bl: 0.52, deep: 0.5, wide: 0.48, tilt: 0.75, leg: 0.16, thick: 0.03, nl: 0.1, nt: 0.13, bend: 0, lean: 0.35, hr: 0.17, beak: 'cone', bk: 0.12, tail: [0.42, 0.3, 0.1], span: 1.5 }; // prettier-ignore

export const BIRDS: Record<string, Bird> = {
  goose: water,
  duck: { ...water, leg: 0.16, nl: 0.36, nt: 0.075, hr: 0.13, bk: 0.2, deep: 0.46 },
  pelican: {
    ...water,
    bl: 0.58,
    leg: 0.2,
    nl: 0.44,
    nt: 0.04,
    bend: 1,
    hr: 0.055,
    beak: 'pouch',
    bk: 0.38,
    span: 1.9,
  },
  flamingo: { ...wader, bl: 0.42, deep: 0.44, leg: 0.5, thick: 0.009, nl: 0.46, nt: 0.019, bend: 1.15, hr: 0.032, beak: 'flamingo', bk: 0.075, tail: [0.08, 0.8, 0.5] }, // prettier-ignore
  stork: { ...wader, bl: 0.55, leg: 0.42, nl: 0.36, nt: 0.032, bend: 0.6, hr: 0.045, bk: 0.24 },
  crane: {
    ...wader,
    bl: 0.52,
    leg: 0.46,
    nl: 0.42,
    nt: 0.02,
    bend: 0.5,
    hr: 0.03,
    bk: 0.11,
    tail: [0.2, 0.7, 0.75],
  },
  ibis: {
    ...wader,
    leg: 0.34,
    nl: 0.36,
    nt: 0.035,
    hr: 0.055,
    beak: 'down',
    bk: 0.24,
    tail: [0.14, 0.7, 0.3],
  },
  shoebill: { ...wader, bl: 0.56, deep: 0.5, leg: 0.4, thick: 0.014, nl: 0.3, nt: 0.045, bend: 0.5, hr: 0.07, beak: 'shoe', bk: 0.16 }, // prettier-ignore
  secretary: { ...wader, bl: 0.5, leg: 0.5, nl: 0.3, nt: 0.035, bend: 0.2, hr: 0.04, beak: 'hook', bk: 0.045, tail: [0.45, 0.16, 0.5], crest: 'tuft' }, // prettier-ignore
  ratite: { bl: 0.56, deep: 0.6, wide: 0.52, tilt: 0.05, leg: 0.44, thick: 0.02, nl: 0.44, nt: 0.024, bend: 0.35, lean: 0.12, hr: 0.03, beak: 'ratite', bk: 0.05, tail: [0.12, 0.9, 0.7] }, // prettier-ignore
  vulture: { bl: 0.52, deep: 0.5, wide: 0.5, tilt: 0.65, leg: 0.2, thick: 0.024, nl: 0.24, nt: 0.055, bend: 0.5, lean: 0.5, hr: 0.075, beak: 'hook', bk: 0.1, tail: [0.3, 0.5, 0.1], span: 2.5 }, // prettier-ignore
  raptor: { bl: 0.5, deep: 0.5, wide: 0.48, tilt: 0.8, leg: 0.15, thick: 0.034, nl: 0.12, nt: 0.1, bend: 0, lean: 0.4, hr: 0.09, beak: 'hook', bk: 0.12, tail: [0.3, 0.45, 0.1], span: 2.3 }, // prettier-ignore
  owl: { ...percher, bl: 0.62, deep: 0.56, wide: 0.6, tilt: 1.15, leg: 0.1, thick: 0.04, nl: 0.1, nt: 0.18, hr: 0.2, beak: 'hook', bk: 0.05, tail: [0.3, 0.45, 0.05], crest: 'ears', span: 2.1 }, // prettier-ignore
  parrot: { ...percher, beak: 'parrot', bk: 0.13, tail: [0.5, 0.2, 0.05] },
  songbird: percher,
  hornbill: { ...percher, bl: 0.45, tilt: 0.6, nl: 0.2, nt: 0.08, hr: 0.09, beak: 'casque', bk: 0.36, tail: [0.42, 0.35, 0.1] }, // prettier-ignore
  chicken: { bl: 0.6, deep: 0.62, wide: 0.55, tilt: 0.3, leg: 0.27, thick: 0.02, nl: 0.28, nt: 0.075, bend: 0.2, lean: 0.25, hr: 0.09, beak: 'cone', bk: 0.07, tail: [0.35, 0.45, -0.7], crest: 'comb' }, // prettier-ignore
  peafowl: { bl: 0.48, deep: 0.5, wide: 0.45, tilt: 0.15, leg: 0.34, thick: 0.014, nl: 0.4, nt: 0.04, bend: 0.4, lean: 0.15, hr: 0.045, beak: 'cone', bk: 0.06, tail: [0.35, 0.3, 0.3], crest: 'fan' }, // prettier-ignore
  penguin: { bl: 0.8, deep: 0.42, wide: 0.44, tilt: 1.42, leg: 0.05, thick: 0.03, nl: 0.16, nt: 0.13, bend: 0, lean: 0.05, hr: 0.1, beak: 'spear', bk: 0.12, tail: [0.12, 0.5, 0.2], upright: true }, // prettier-ignore
};

export const CRAWLERS: Record<string, Crawler> = {
  monitor: { bl: 0.34, w: 0.062, clear: 0.25, head: [0.12, 0.034, 0.35], leg: 0.11 },
  gharial: { bl: 0.36, w: 0.062, clear: 0.12, head: [0.2, 0.034, 0.95], leg: 0.075 },
  salamander: { bl: 0.44, w: 0.075, clear: 0.02, head: [0.14, 0.07, 0.1], leg: 0.05, flat: 0.85 },
};

export interface Look {
  c?: Coat;
  p?: Plumage;
  /** Pattern, its colour and size (m). */
  coat?: readonly [kind: number, colour: number, size: number];
  q?: Partial<Quad>;
  b?: Partial<Bird>;
  /** What only males have; without it both look alike. */
  male?: {
    c?: Partial<Coat>;
    p?: Partial<Plumage>;
    q?: Partial<Quad>;
    b?: Partial<Bird>;
    coat?: Look['coat'];
  };
}
