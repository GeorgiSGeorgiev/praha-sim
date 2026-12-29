// Lenses: data views that recolour the ground (palette swap) and buildings (one value per building
// looked up in a palette in the shader). Palettes are colour-blind safe (viridis, Okabe–Ito).
// The M2b era lens plugs in here as one more entry.
import type { I18nKey } from '../i18n';
import { FACADE_BYTES, FREC } from '../data/tile';
import { GROUND_NATURAL } from './style';
import { SERVICE_GROUP, SERVICE_GROUPS, SERVICE_NONE } from './service-lens';
import { TRAFFIC_COLORS } from './traffic-lens';
import { PATH_COLORS } from './path-lens';
import { AREA_NONE, FLOOD_COLORS, RENT_COLORS, SITE_COLORS, type AreaKind } from './area-lens';
import { HOME_PALETTE, HOME_SHADE, homeLegend, type HomeView } from './home-lens';
import { FIELD_COLORS } from '../core/air-noise';
import type { BuildingInfo } from './worker/protocol';

export type LensId =
  | 'normal'
  | 'population'
  | 'landuse'
  | 'era'
  | 'services'
  | 'traffic'
  | 'paths'
  | 'air'
  | 'noise'
  | HomeView
  | AreaKind;
export const LENS_IDS: LensId[] = [
  'normal',
  'population',
  'landuse',
  'era',
  'services',
  'traffic',
  'paths',
  'air',
  'noise',
  'happiness',
  'rent',
  'reach',
  'green',
  'floodRisk',
  'sites',
];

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
  /** Coloured by the field of field-lens.ts, ground and houses alike. */
  field?: 'air' | 'noise';
  /** Coloured by a painted picture of whole areas (area-lens.ts). */
  area?: AreaKind;
  /** Every house by a value of the simulation (home-lens.ts). */
  home?: HomeView;
  /** Marked as an estimate, with the reason. */
  estimate?: I18nKey;
  sources?: { title: string; url: string }[];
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
for (const c of [10, 11, 12, 13, 35]) GROUND_LANDUSE[c] = G.paved;
GROUND_LANDUSE[14] = G.water;
GROUND_LANDUSE[31] = G.water;
for (const c of [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 30, 32, 33, 34]) GROUND_LANDUSE[c] = G.green;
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

/** The same with parks and woods in green. */
const GROUND_GREENS: Record<number, string> = { ...GROUND_MUTED, 15: '#5d9e6b', 16: '#3f7d50' };

export const POP_BINS = [1, 10, 25, 50, 100, 200, 400]; // lower bounds of bins 1..7 (residents)
const VIRIDIS = ['#bdbdbd', '#440154', '#443983', '#31688e', '#21918c', '#35b779', '#90d743', '#fde725'];

export function populationBin(p: number): number {
  let b = 0;
  for (let i = 0; i < POP_BINS.length; i++) if (p >= POP_BINS[i]!) b = i + 1;
  return b;
}

// Era lens: 10 era groups (Okabe–Ito plus Tol's wine and brown), in date order. Buildings whose era
// rests on weak evidence (confidence < 50 %) are drawn in a paler tint of the same colour.
export const ERA_GROUPS: { eras: number[]; color: string; label: I18nKey }[] = [
  { eras: [1, 2], color: '#882255', label: 'legend.era.medieval' },
  { eras: [3], color: '#CC79A7', label: 'legend.era.baroque' },
  { eras: [4], color: '#E69F00', label: 'legend.era.classicism' },
  { eras: [5], color: '#F0E442', label: 'legend.era.historicism' },
  { eras: [6, 7], color: '#009E73', label: 'legend.era.artNouveau' },
  { eras: [8], color: '#56B4E9', label: 'legend.era.interwar' },
  { eras: [9], color: '#999999', label: 'legend.era.village' },
  { eras: [10, 11, 12, 13], color: '#0072B2', label: 'legend.era.socialist' },
  { eras: [14], color: '#3b3b3b', label: 'legend.era.contemporary' },
  { eras: [15], color: '#8C510A', label: 'legend.era.industrial' },
];
const ERA_UNKNOWN = 40;
const LOW_CONFIDENCE = 50;
const GROUP_OF = new Uint8Array(16).fill(255);
ERA_GROUPS.forEach((g, i) => g.eras.forEach((e) => (GROUP_OF[e] = i)));

function pale(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) =>
    Math.round(c + (255 - c) * 0.55)
      .toString(16)
      .padStart(2, '0');
  return `#${mix(n >> 16)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

const ERA_PALETTE: Record<number, string> = { [ERA_UNKNOWN]: '#dddddd' };
ERA_GROUPS.forEach((g, i) => {
  ERA_PALETTE[2 * i] = g.color;
  ERA_PALETTE[2 * i + 1] = pale(g.color);
});

/** Palette index for the era lens: 2 × group (+1 when confidence is low); ERA_UNKNOWN when unset. */
export function eraLensValue(facade: Uint8Array, i: number): number {
  const era = facade[i * FACADE_BYTES + FREC.era]!;
  const g = GROUP_OF[era] ?? 255;
  if (g === 255) return ERA_UNKNOWN;
  return 2 * g + (facade[i * FACADE_BYTES + FREC.confidence]! < LOW_CONFIDENCE ? 1 : 0);
}

function fieldLens(kind: 'air' | 'noise'): Lens {
  return {
    id: kind,
    label: `lens.${kind}`,
    ground: GROUND_MUTED,
    building: () => 0,
    buildingPalette: { 0: '#d8d8d4' },
    field: kind,
    legend: ([0, 1, 2, 3, 4] as const).map((i) => ({
      color: FIELD_COLORS[i]!,
      label: `legend.${kind}${i}` as const,
    })),
    note: `legend.${kind}Note`,
  };
}

const SRC = {
  census: { title: 'ČSÚ: census 2021', url: 'https://scitani.gov.cz/' },
  pid: { title: 'PID: timetables (open data)', url: 'https://pid.cz/o-systemu/opendata/' },
  ipr: { title: 'IPR Praha: open data', url: 'https://geoportalpraha.cz/en/data-and-services/open-data' },
  osm: { title: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' },
  rent: {
    title: 'Deloitte Rent Index',
    url: 'https://www.deloitte.com/cz-sk/cs/Industries/real-estate/collections/rent-index.html',
  },
  chmu: { title: 'ČHMÚ: gauge Praha-Chuchle', url: 'http://www.dppcr.cz/prilohy/hp/209.pdf' },
} as const;

function homeLens(view: HomeView, sources: { title: string; url: string }[]): Lens {
  return {
    id: view,
    label: `lens.${view}`,
    ground: view === 'green' ? GROUND_GREENS : GROUND_MUTED,
    building: (info, i) => HOME_SHADE.get(info.id[i]!) ?? 0,
    buildingPalette: HOME_PALETTE,
    home: view,
    legend: homeLegend(view),
    note: `legend.${view}Note`,
    estimate: `legend.${view}Why`,
    sources,
  };
}

function areaLens(
  kind: AreaKind,
  colors: readonly string[],
  sources: { title: string; url: string }[],
  none: I18nKey,
): Lens {
  return {
    id: kind,
    label: `lens.${kind}`,
    ground: GROUND_MUTED,
    building: () => 0,
    buildingPalette: { 0: '#d8d8d4' },
    area: kind,
    legend: [
      ...colors.map((color, i) => ({ color, label: `legend.${kind}${i}` as I18nKey })),
      { color: AREA_NONE, label: none },
    ],
    note: `legend.${kind}Note`,
    estimate: `legend.${kind}Why`,
    sources,
  };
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
  era: {
    id: 'era',
    label: 'lens.era',
    ground: GROUND_MUTED,
    building: (info, i) => eraLensValue(info.facade, i),
    buildingPalette: ERA_PALETTE,
    legend: [
      ...ERA_GROUPS.map((g) => ({ color: g.color, label: g.label })),
      { color: pale('#777777'), label: 'legend.era.lowConfidence' },
    ],
    note: 'legend.eraNote',
  },
  services: {
    id: 'services',
    label: 'lens.services',
    ground: GROUND_MUTED,
    building: (info, i) => SERVICE_GROUP.get(info.id[i]!) ?? 0,
    buildingPalette: Object.fromEntries([
      [0, SERVICE_NONE],
      ...SERVICE_GROUPS.map((g, i) => [i + 1, g.color]),
    ]),
    legend: [
      ...SERVICE_GROUPS.map((g) => ({ color: g.color, label: g.label })),
      { color: SERVICE_NONE, label: 'legend.svc.none' },
    ],
    note: 'legend.svcNote',
  },
  // roads drawn by render/traffic-lens.ts over pale buildings
  traffic: {
    id: 'traffic',
    label: 'lens.traffic',
    ground: GROUND_MUTED,
    building: () => 0,
    buildingPalette: { 0: '#d8d8d4' },
    legend: [
      { color: TRAFFIC_COLORS[0]!, label: 'legend.traffic0' },
      { color: TRAFFIC_COLORS[1]!, label: 'legend.traffic1' },
      { color: TRAFFIC_COLORS[2]!, label: 'legend.traffic2' },
      { color: TRAFFIC_COLORS[3]!, label: 'legend.traffic3' },
    ],
    note: 'legend.trafficNote',
  },
  // every agent path drawn by render/path-lens.ts over pale buildings
  paths: {
    id: 'paths',
    label: 'lens.paths',
    ground: GROUND_MUTED,
    building: () => 0,
    buildingPalette: { 0: '#d8d8d4' },
    legend: [
      { color: PATH_COLORS[0]!, label: 'legend.pathsPeds' },
      { color: PATH_COLORS[1]!, label: 'legend.pathsCars' },
      { color: PATH_COLORS[2]!, label: 'legend.pathsTransit' },
      { color: PATH_COLORS[3]!, label: 'legend.pathsUnder' },
    ],
    note: 'legend.pathsNote',
  },
  // the field of render/field-lens.ts over the ground and the houses
  air: fieldLens('air'),
  noise: fieldLens('noise'),
  happiness: homeLens('happiness', [SRC.census]),
  rent: areaLens('rent', RENT_COLORS, [SRC.rent], 'legend.outsideArea'),
  reach: homeLens('reach', [SRC.pid]),
  green: homeLens('green', [SRC.ipr]),
  floodRisk: areaLens('floodRisk', FLOOD_COLORS, [SRC.chmu, SRC.ipr], 'legend.floodRiskNone'),
  sites: areaLens(
    'sites',
    [SITE_COLORS.building, SITE_COLORS.felt, SITE_COLORS.planned, SITE_COLORS.finished],
    [SRC.osm],
    'legend.sitesNone',
  ),
};

export function isLensId(s: string | null): s is LensId {
  return s !== null && (LENS_IDS as string[]).includes(s);
}
