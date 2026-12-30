// The kinds of trees (user 2026-12-29: "15-20 clearly different types"). The number of a kind is what the tiles
// store (pipeline tree_kinds.py KINDS: keep the order). Shapes and colours are drawn after how the species look in
// general; they are estimates, no single tree was measured.

type RGB = readonly [number, number, number];

/** How the crown is built (tree-build.ts). */
export type Habit = 'clumps' | 'tiers' | 'weeping' | 'bush';

/** Pictures on the leaf cards (leaf-sheet.ts), by layer. */
export const SPRITES = [
  'round', // lime, beech, alder
  'lobed', // oak
  'palmate', // maple, plane
  'fingered', // horse chestnut
  'feather', // ash, locust
  'fine', // birch, poplar, shrubs
  'strand', // weeping willow
  'spray', // spruce, yew
  'tuft', // pine
  'plume', // dawn redwood, bald cypress, thuja
] as const;
export type Sprite = (typeof SPRITES)[number];

export interface TreeKind {
  id: string;
  habit: Habit;
  sprite: Sprite;
  /** Crown width over tree height. */
  aspect: number;
  /** Share of the height below the crown. */
  bole: number;
  /** Crown radius (0-1) at heights 0, ¼, ½, ¾, 1 of the crown. */
  profile: readonly [number, number, number, number, number];
  /** Leaf groups, their radius as a share of the crown's, and how flat they are (1 = balls). */
  clumps: number;
  clump: number;
  flat: number;
  /** Size of a leaf card as a share of the height. */
  card: number;
  /** Trunk radius over height; how much the main branches rise (-1 … 1). */
  trunk: number;
  rise: number;
  bark: RGB;
  /** Its thin twigs, where they are not as the bark: a birch is white on trunk and boughs only. */
  twig?: RGB;
  leaf: RGB;
  fresh: RGB;
  /** The two colours its leaves turn to; evergreens keep theirs. */
  autumn: readonly [RGB, RGB];
  evergreen?: true;
  /** Days its year runs behind (+) or ahead of (-) the average tree. */
  late: number;
  /** Blossom colour, and the share of the crown it covers. */
  flower?: readonly [RGB, number];
}

const GOLD: RGB = [0.62, 0.44, 0.07];
const RUST: RGB = [0.42, 0.2, 0.06];
const DULL: RGB = [0.38, 0.33, 0.12];
const BARK: RGB = [0.17, 0.135, 0.105];

export const KINDS: readonly TreeKind[] = [
  // prettier-ignore
  { id: 'lime', habit: 'clumps', sprite: 'round', aspect: 0.6, bole: 0.16, profile: [0.62, 0.98, 1, 0.76, 0.2], clumps: 19, clump: 0.36, flat: 0.85, card: 0.1, trunk: 0.021, rise: 0.5, bark: BARK, leaf: [0.13, 0.25, 0.055], fresh: [0.3, 0.45, 0.1], autumn: [GOLD, [0.55, 0.5, 0.1]], late: -6, flower: [[0.44, 0.47, 0.16], 0.12] },
  // prettier-ignore
  { id: 'oak', habit: 'clumps', sprite: 'lobed', aspect: 0.92, bole: 0.17, profile: [0.7, 1, 0.98, 0.78, 0.35], clumps: 18, clump: 0.31, flat: 0.75, card: 0.11, trunk: 0.03, rise: 0.12, bark: [0.13, 0.115, 0.095], leaf: [0.12, 0.215, 0.05], fresh: [0.33, 0.4, 0.1], autumn: [RUST, [0.45, 0.3, 0.09]], late: 12 },
  // prettier-ignore
  { id: 'maple', habit: 'clumps', sprite: 'palmate', aspect: 0.72, bole: 0.17, profile: [0.6, 0.95, 1, 0.82, 0.3], clumps: 18, clump: 0.36, flat: 0.9, card: 0.11, trunk: 0.022, rise: 0.45, bark: [0.2, 0.17, 0.14], leaf: [0.13, 0.255, 0.05], fresh: [0.36, 0.48, 0.1], autumn: [[0.72, 0.46, 0.05], [0.68, 0.24, 0.05]], late: -3, flower: [[0.5, 0.55, 0.14], 0.3] },
  // prettier-ignore
  { id: 'chestnut', habit: 'clumps', sprite: 'fingered', aspect: 0.74, bole: 0.15, profile: [0.78, 1, 0.97, 0.76, 0.28], clumps: 17, clump: 0.38, flat: 0.85, card: 0.125, trunk: 0.026, rise: 0.3, bark: BARK, leaf: [0.095, 0.205, 0.045], fresh: [0.25, 0.42, 0.09], autumn: [[0.5, 0.3, 0.07], RUST], late: -14, flower: [[0.8, 0.76, 0.68], 0.3] },
  // prettier-ignore
  { id: 'beech', habit: 'clumps', sprite: 'round', aspect: 0.72, bole: 0.13, profile: [0.72, 1, 0.96, 0.74, 0.25], clumps: 19, clump: 0.35, flat: 0.7, card: 0.1, trunk: 0.025, rise: 0.4, bark: [0.3, 0.29, 0.27], leaf: [0.1, 0.215, 0.05], fresh: [0.32, 0.5, 0.12], autumn: [[0.6, 0.33, 0.06], RUST], late: 3 },
  // prettier-ignore
  { id: 'purple', habit: 'clumps', sprite: 'round', aspect: 0.74, bole: 0.12, profile: [0.74, 1, 0.96, 0.74, 0.25], clumps: 19, clump: 0.35, flat: 0.75, card: 0.1, trunk: 0.025, rise: 0.4, bark: [0.27, 0.25, 0.24], leaf: [0.105, 0.032, 0.04], fresh: [0.27, 0.07, 0.06], autumn: [[0.42, 0.14, 0.06], RUST], late: 3 },
  // prettier-ignore
  { id: 'ash', habit: 'clumps', sprite: 'feather', aspect: 0.6, bole: 0.24, profile: [0.5, 0.88, 1, 0.84, 0.35], clumps: 15, clump: 0.36, flat: 0.95, card: 0.125, trunk: 0.02, rise: 0.6, bark: [0.24, 0.22, 0.18], leaf: [0.13, 0.25, 0.07], fresh: [0.27, 0.42, 0.11], autumn: [[0.5, 0.47, 0.12], DULL], late: 14 },
  // prettier-ignore
  { id: 'plane', habit: 'clumps', sprite: 'palmate', aspect: 0.8, bole: 0.2, profile: [0.66, 0.98, 1, 0.84, 0.4], clumps: 17, clump: 0.35, flat: 0.9, card: 0.115, trunk: 0.028, rise: 0.3, bark: [0.42, 0.39, 0.29], twig: [0.19, 0.155, 0.11], leaf: [0.155, 0.27, 0.075], fresh: [0.35, 0.46, 0.14], autumn: [[0.52, 0.36, 0.09], RUST], late: 12 },
  // prettier-ignore
  { id: 'birch', habit: 'clumps', sprite: 'fine', aspect: 0.44, bole: 0.2, profile: [0.62, 1, 0.86, 0.55, 0.12], clumps: 17, clump: 0.36, flat: 1.25, card: 0.1, trunk: 0.013, rise: 0.55, bark: [0.66, 0.64, 0.6], twig: [0.12, 0.075, 0.062], leaf: [0.18, 0.31, 0.075], fresh: [0.38, 0.52, 0.12], autumn: [[0.74, 0.56, 0.07], GOLD], late: -9 },
  // prettier-ignore
  { id: 'poplar', habit: 'clumps', sprite: 'fine', aspect: 0.2, bole: 0.06, profile: [0.55, 0.92, 1, 0.8, 0.15], clumps: 20, clump: 0.62, flat: 1.5, card: 0.075, trunk: 0.016, rise: 0.95, bark: [0.22, 0.2, 0.16], leaf: [0.15, 0.26, 0.06], fresh: [0.33, 0.46, 0.11], autumn: [[0.68, 0.52, 0.07], GOLD], late: -4 },
  // prettier-ignore
  { id: 'alder', habit: 'clumps', sprite: 'round', aspect: 0.46, bole: 0.15, profile: [0.74, 1, 0.84, 0.54, 0.12], clumps: 17, clump: 0.38, flat: 0.8, card: 0.09, trunk: 0.017, rise: 0.3, bark: [0.13, 0.11, 0.095], leaf: [0.085, 0.185, 0.05], fresh: [0.21, 0.35, 0.09], autumn: [[0.2, 0.24, 0.08], DULL], late: 0 },
  // prettier-ignore
  { id: 'willow', habit: 'weeping', sprite: 'strand', aspect: 1.05, bole: 0.2, profile: [0.95, 1, 0.96, 0.75, 0.3], clumps: 13, clump: 0.34, flat: 0.7, card: 0.17, trunk: 0.034, rise: 0.55, bark: [0.2, 0.17, 0.12], leaf: [0.24, 0.35, 0.09], fresh: [0.46, 0.52, 0.12], autumn: [[0.62, 0.56, 0.12], [0.5, 0.48, 0.13]], late: -16 },
  // prettier-ignore
  { id: 'spruce', habit: 'tiers', sprite: 'spray', aspect: 0.34, bole: 0.05, profile: [1, 0.8, 0.54, 0.28, 0.02], clumps: 15, clump: 0, flat: 0, card: 0.085, trunk: 0.014, rise: -0.28, bark: [0.17, 0.12, 0.09], leaf: [0.045, 0.115, 0.055], fresh: [0.08, 0.17, 0.065], autumn: [DULL, DULL], evergreen: true, late: 0 },
  // prettier-ignore
  { id: 'pine', habit: 'clumps', sprite: 'tuft', aspect: 0.5, bole: 0.46, profile: [0.6, 1, 0.98, 0.74, 0.3], clumps: 13, clump: 0.4, flat: 0.5, card: 0.09, trunk: 0.017, rise: 0.15, bark: [0.33, 0.18, 0.1], leaf: [0.075, 0.15, 0.075], fresh: [0.11, 0.2, 0.08], autumn: [DULL, DULL], evergreen: true, late: 0 },
  // prettier-ignore
  { id: 'redwood', habit: 'clumps', sprite: 'plume', aspect: 0.42, bole: 0.03, profile: [0.98, 0.92, 0.72, 0.44, 0.1], clumps: 27, clump: 0.27, flat: 0.5, card: 0.08, trunk: 0.021, rise: 0.05, bark: [0.29, 0.16, 0.1], leaf: [0.14, 0.235, 0.06], fresh: [0.29, 0.42, 0.11], autumn: [[0.5, 0.25, 0.06], [0.44, 0.33, 0.07]], late: 9 },
  // prettier-ignore
  { id: 'yew', habit: 'bush', sprite: 'spray', aspect: 0.85, bole: 0.02, profile: [0.86, 1, 0.9, 0.66, 0.2], clumps: 17, clump: 0.38, flat: 1, card: 0.12, trunk: 0.03, rise: 0.5, bark: [0.22, 0.12, 0.08], leaf: [0.035, 0.085, 0.032], fresh: [0.09, 0.16, 0.04], autumn: [DULL, DULL], evergreen: true, late: 0 },
  // prettier-ignore
  { id: 'cherry', habit: 'clumps', sprite: 'round', aspect: 0.95, bole: 0.2, profile: [0.6, 0.96, 1, 0.76, 0.35], clumps: 15, clump: 0.35, flat: 0.8, card: 0.125, trunk: 0.026, rise: 0.4, bark: [0.2, 0.12, 0.1], leaf: [0.13, 0.22, 0.06], fresh: [0.28, 0.27, 0.1], autumn: [[0.66, 0.25, 0.05], [0.66, 0.4, 0.07]], late: -7, flower: [[0.9, 0.62, 0.7], 0.95] },
  // prettier-ignore
  { id: 'magnolia', habit: 'clumps', sprite: 'round', aspect: 0.95, bole: 0.1, profile: [0.7, 1, 0.95, 0.7, 0.3], clumps: 13, clump: 0.36, flat: 0.9, card: 0.15, trunk: 0.026, rise: 0.45, bark: [0.32, 0.3, 0.27], leaf: [0.13, 0.26, 0.06], fresh: [0.27, 0.42, 0.11], autumn: [[0.45, 0.37, 0.1], RUST], late: -10, flower: [[0.9, 0.76, 0.8], 0.9] },
  // prettier-ignore
  { id: 'fruit', habit: 'clumps', sprite: 'round', aspect: 0.9, bole: 0.22, profile: [0.6, 0.95, 1, 0.8, 0.45], clumps: 13, clump: 0.36, flat: 0.85, card: 0.14, trunk: 0.026, rise: 0.4, bark: [0.2, 0.16, 0.13], leaf: [0.14, 0.24, 0.065], fresh: [0.29, 0.42, 0.11], autumn: [[0.56, 0.42, 0.08], DULL], late: -4, flower: [[0.88, 0.85, 0.83], 0.9] },
  // prettier-ignore
  { id: 'locust', habit: 'clumps', sprite: 'feather', aspect: 0.56, bole: 0.3, profile: [0.5, 0.84, 1, 0.86, 0.4], clumps: 13, clump: 0.36, flat: 0.75, card: 0.12, trunk: 0.018, rise: 0.6, bark: [0.19, 0.155, 0.115], leaf: [0.17, 0.295, 0.095], fresh: [0.33, 0.46, 0.14], autumn: [[0.52, 0.48, 0.12], DULL], late: 17, flower: [[0.82, 0.82, 0.72], 0.3] },
  // prettier-ignore
  { id: 'shrub', habit: 'bush', sprite: 'fine', aspect: 1.25, bole: 0.02, profile: [0.88, 1, 0.92, 0.7, 0.35], clumps: 12, clump: 0.36, flat: 0.9, card: 0.26, trunk: 0.018, rise: 0.6, bark: [0.18, 0.14, 0.11], leaf: [0.12, 0.215, 0.055], fresh: [0.29, 0.43, 0.11], autumn: [[0.5, 0.3, 0.07], DULL], late: -8, flower: [[0.84, 0.83, 0.78], 0.25] },
  // prettier-ignore
  { id: 'young', habit: 'clumps', sprite: 'fine', aspect: 0.5, bole: 0.14, profile: [0.6, 0.95, 1, 0.74, 0.2], clumps: 12, clump: 0.42, flat: 1.1, card: 0.15, trunk: 0.012, rise: 0.65, bark: [0.23, 0.2, 0.16], leaf: [0.145, 0.265, 0.065], fresh: [0.33, 0.48, 0.12], autumn: [GOLD, DULL], late: -5 },
  // prettier-ignore
  { id: 'thuja', habit: 'bush', sprite: 'plume', aspect: 0.3, bole: 0.01, profile: [0.86, 1, 0.86, 0.56, 0.06], clumps: 18, clump: 0.55, flat: 1.3, card: 0.1, trunk: 0.016, rise: 0.9, bark: [0.24, 0.15, 0.1], leaf: [0.065, 0.14, 0.045], fresh: [0.11, 0.2, 0.06], autumn: [DULL, DULL], evergreen: true, late: 0 },
];

export const kindIndex = (id: string): number => KINDS.findIndex((k) => k.id === id);

/** Flag byte of a tree in a tile: its kind, and the two flags (docs/schemas.md section 6). */
export const TREE_KIND = 31;
export const TREE_ESTIMATED = 32;
export const TREE_PRUNED = 64;

/** Texels per kind in the table the shaders read (treeKindTable). */
export const KIND_TEXELS = 7;

/** Leaves in the sun are never as pure a green as the table's: this much of the colour is kept, and of its light. */
const tame = (c: RGB, keep: number, light: number): number[] => {
  const grey = 0.25 * c[0] + 0.6 * c[1] + 0.15 * c[2];
  return c.map((v) => (grey + (v - grey) * keep) * light);
};

/** One row of RGBA floats per kind; `treeKind` in tree-look.ts reads them back. */
export function treeKindTable(): Float32Array {
  const out = new Float32Array(KINDS.length * KIND_TEXELS * 4);
  KINDS.forEach((k, i) => {
    const [flower, share] = k.flower ?? [k.fresh, 0];
    const twig = k.twig ?? k.bark; // (in the free places of three texels)
    out.set(
      [
        [k.aspect, k.bole, k.evergreen ? 1 : 0, k.late],
        [...tame(k.leaf, 0.8, 0.88), share],
        [...tame(k.fresh, 0.76, 0.84), twig[0]],
        [...tame(k.autumn[0], 0.86, 0.9), twig[1]],
        [...tame(k.autumn[1], 0.86, 0.9), twig[2]],
        [...flower, 0],
        [...k.bark, 0],
      ].flat(),
      i * KIND_TEXELS * 4,
    );
  });
  return out;
}
