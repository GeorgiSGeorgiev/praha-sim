// Lenses: data views that recolour the ground (palette swap) and buildings (one value per building
// looked up in a palette in the shader). Palettes are colour-blind safe (viridis, Okabe–Ito).
// The M2b era lens plugs in here as one more entry.
import type { I18nKey } from '../i18n';
import { GROUND_NATURAL } from './style';
import type { BuildingInfo } from './worker/protocol';

export type LensId = 'normal' | 'population' | 'landuse';
export const LENS_IDS: LensId[] = ['normal', 'population', 'landuse'];

export interface LegendItem {
  color: string;
  label: I18nKey;
}

export interface Lens {
  id: LensId;
  label: I18nKey;
  ground: Record<number, string>;
  /** Palette index (0..255) per building; null = natural colours. */
  building: ((info: BuildingInfo, i: number) => number) | null;
  buildingPalette: Record<number, string>;
  legend: LegendItem[];
  note?: I18nKey;
}

// Okabe–Ito groups shared by the ground classes and the building use classes
const G = {
  residential: '#F0E442',
  commercial: '#D55E00',
  civic: '#CC79A7',
  industrial: '#E69F00',
  green: '#009E73',
  water: '#0072B2',
  paved: '#9a9a9a',
  mixed: '#56B4E9',
  other: '#dddddd',
  outside: '#5a5f55',
};

const GROUND_LANDUSE: Record<number, string> = { 0: G.other, 255: G.outside };
for (const c of [1]) GROUND_LANDUSE[c] = G.residential;
for (const c of [2]) GROUND_LANDUSE[c] = G.commercial;
for (const c of [3, 4, 5]) GROUND_LANDUSE[c] = G.civic;
for (const c of [6, 7, 8, 9]) GROUND_LANDUSE[c] = G.industrial;
for (const c of [10, 11, 12, 13]) GROUND_LANDUSE[c] = G.paved;
GROUND_LANDUSE[14] = G.water;
for (let c = 15; c <= 25; c++) GROUND_LANDUSE[c] = G.green;
for (const c of [26, 27, 28, 29]) GROUND_LANDUSE[c] = G.other;

// building use classes (pack/classes.py): 0 unknown, 1 residential, 2 commercial, 3 civic,
// 4 industrial, 5 transport, 6 mixed, 7 other
const USE_PALETTE: Record<number, string> = {
  0: G.other,
  1: G.residential,
  2: G.commercial,
  3: G.civic,
  4: G.industrial,
  5: G.paved,
  6: G.mixed,
  7: G.other,
};

/** Desaturated natural ground, so building colours stand out. */
const GROUND_MUTED: Record<number, string> = {};
for (const [k, v] of Object.entries(GROUND_NATURAL)) {
  const n = parseInt(v.slice(1), 16);
  const grey = Math.round(0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255));
  const g = Math.round(grey * 0.85 + 30)
    .toString(16)
    .padStart(2, '0');
  GROUND_MUTED[Number(k)] = `#${g}${g}${g}`;
}

export const POP_BINS = [1, 10, 25, 50, 100, 200, 400]; // lower bounds of bins 1..7 (residents)
const VIRIDIS = ['#bdbdbd', '#440154', '#443983', '#31688e', '#21918c', '#35b779', '#90d743', '#fde725'];

export function populationBin(p: number): number {
  let b = 0;
  for (let i = 0; i < POP_BINS.length; i++) if (p >= POP_BINS[i]!) b = i + 1;
  return b;
}

export const LENSES: Record<LensId, Lens> = {
  normal: {
    id: 'normal',
    label: 'lens.normal',
    ground: GROUND_NATURAL,
    building: null,
    buildingPalette: {},
    legend: [],
  },
  population: {
    id: 'population',
    label: 'lens.population',
    ground: GROUND_MUTED,
    building: (info, i) => populationBin(info.population[i]!),
    buildingPalette: Object.fromEntries(VIRIDIS.map((c, i) => [i, c])),
    legend: [
      { color: VIRIDIS[0]!, label: 'legend.pop0' },
      { color: VIRIDIS[1]!, label: 'legend.pop1' },
      { color: VIRIDIS[2]!, label: 'legend.pop2' },
      { color: VIRIDIS[3]!, label: 'legend.pop3' },
      { color: VIRIDIS[4]!, label: 'legend.pop4' },
      { color: VIRIDIS[5]!, label: 'legend.pop5' },
      { color: VIRIDIS[6]!, label: 'legend.pop6' },
      { color: VIRIDIS[7]!, label: 'legend.pop7' },
    ],
    note: 'legend.popNote',
  },
  landuse: {
    id: 'landuse',
    label: 'lens.landuse',
    ground: GROUND_LANDUSE,
    building: (info, i) => info.useClass[i]!,
    buildingPalette: USE_PALETTE,
    legend: [
      { color: G.residential, label: 'legend.residential' },
      { color: G.commercial, label: 'legend.commercial' },
      { color: G.civic, label: 'legend.civic' },
      { color: G.industrial, label: 'legend.industrial' },
      { color: G.mixed, label: 'legend.mixed' },
      { color: G.paved, label: 'legend.paved' },
      { color: G.green, label: 'legend.green' },
      { color: G.water, label: 'legend.water' },
      { color: G.other, label: 'legend.other' },
    ],
    note: 'legend.landuseNote',
  },
};

export function isLensId(s: string | null): s is LensId {
  return s === 'normal' || s === 'population' || s === 'landuse';
}
