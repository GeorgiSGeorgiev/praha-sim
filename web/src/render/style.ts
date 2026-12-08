// Colours for M2 massing (placeholder look until the M2b era facades) and ground classes.
// All colours are sRGB bytes; shaders convert to linear.

type RGB = [number, number, number];

const hex = (h: string): RGB => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

// Neutral plaster tones with small variation (M2b replaces them with era × district palettes).
const WALLS = ['#e6ddca', '#e0d4bb', '#d8d1c2', '#e4dac4', '#d2c8b3', '#e9e3d6', '#d6cdb9'].map(hex);
const ROOF_PITCHED = ['#9c5d47', '#a6684f', '#8f5643', '#99634f', '#8a5c4c'].map(hex);
const ROOF_FLAT = ['#8e8d89', '#999892', '#83837f'].map(hex);
const ROOF_DOME = hex('#617f73');
const ROOF_UNKNOWN = hex('#8a7f74');

function mix32(id: number): number {
  let h = id >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

function jitter(c: RGB, h: number): RGB {
  const f = 0.96 + ((h >>> 8) % 9) * 0.01; // 0.96 .. 1.04
  return [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
}

export function wallColor(id: number): RGB {
  const h = mix32(id);
  return jitter(WALLS[h % WALLS.length]!, h);
}

export function roofColor(id: number, roofShape: number): RGB {
  const h = mix32(id ^ 0x9e3779b9);
  if (roofShape === 1) return jitter(ROOF_FLAT[h % ROOF_FLAT.length]!, h);
  if (roofShape === 7) return jitter(ROOF_DOME, h);
  if (roofShape === 0) return jitter(ROOF_UNKNOWN, h);
  return jitter(ROOF_PITCHED[h % ROOF_PITCHED.length]!, h);
}

/** Natural ground palette by land-use class id (docs/schemas.md, 07_landuse); 255 = outside the area. */
export const GROUND_NATURAL: Record<number, string> = {
  0: '#b8b3a6',
  1: '#c6bfb0',
  2: '#c2bbaf',
  3: '#c5beb0',
  4: '#c2bead',
  5: '#c4beb1',
  6: '#b1aba1',
  7: '#aea89e',
  8: '#a9a49b',
  9: '#8f877c',
  10: '#4e5054', // road areas (IPR): between the ribbons' two asphalts (worker/ribbons.ts), so no patchwork
  11: '#c4bba9',
  12: '#b7a688',
  13: '#585a5e', // parking: a shade off the asphalt
  14: '#6c7470', // wet embankment stone; the water surface is its own mesh above
  15: '#7a9a5a',
  16: '#4e6f3f',
  17: '#5e7f47',
  18: '#88a764',
  19: '#84a05e',
  20: '#8da462',
  21: '#78905e',
  22: '#7d9d61',
  23: '#b1ae78',
  24: '#92a15d',
  25: '#6d8968',
  26: '#a29c85',
  27: '#b6a688',
  28: '#999990',
  29: '#a39d8a',
  30: '#3f5a30', // tree canopy in far tiles (pack/ground.py); recoloured by season below
  31: '#6c7470', // under a drawn water piece: see-through on the terrain (WATER_MESH_CLASS)
  32: '#92a15d', // vineyard (OSM), the orchard colour; rows are added when the ground is baked
  255: '#8b917d',
};

/** Ground class under a drawn water piece (pack/ground.py): the terrain is cut away there. */
export const WATER_MESH_CLASS = 31;

/** Ground class of tree canopy painted under crowns in far tiles. */
export const CANOPY_CLASS = 30;
// a far crown mass by season: a mix of conifers and broadleaves (spring paler, autumn warm, winter
// grey-brown twigs over green conifers)
const CANOPY_BY_SEASON: Record<string, string> = {
  winter: '#5a5848',
  spring: '#4f7134',
  summer: '#3f5a30',
  autumn: '#6c5a2c',
};

/** Ground classes with living vegetation, which change with the season (and carry snow). */
const GREEN_CLASSES = [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32] as const;
/** Their summer colours: the base the season blends from. */
const GREEN_SUMMER: Record<number, string> = Object.fromEntries(
  GREEN_CLASSES.map((c) => [c, GROUND_NATURAL[c]!]),
);
// season tints: [target colour, share] — winter lawns go dull olive-brown, spring grass is fresh,
// autumn grass dries towards straw; snow covers every vegetated class (paved ground stays cleared)
const SEASON_TINT: Record<string, [string, number]> = {
  winter: ['#8c8a66', 0.6],
  spring: ['#8cc055', 0.35],
  summer: ['#000000', 0],
  autumn: ['#a89a5a', 0.35],
};
const SNOW = '#e4e8ee';
const SNOW_FOREST = '#c9ced4'; // tree shadows and trunks keep snowy woods a little darker
const CANOPY_SNOW = '#8f9396';

function mixHex(a: string, b: string, t: number): string {
  const ca = hex(a);
  const cb = hex(b);
  const m = (i: number) => Math.round(ca[i]! + (cb[i]! - ca[i]!) * t);
  return `#${[0, 1, 2].map((i) => m(i).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Ground colours for a season, and snow cover (winter only): far tree canopy, lawns, parks, fields,
 * gardens and the like. True when anything changed (the ground palette must be rebuilt).
 */
export function setGroundSeason(season: string, snow = false): boolean {
  const before = JSON.stringify(GREEN_CLASSES.map((c) => GROUND_NATURAL[c])) + GROUND_NATURAL[CANOPY_CLASS];
  const [tint, k] = SEASON_TINT[season] ?? SEASON_TINT.summer!;
  for (const c of GREEN_CLASSES) {
    const base = mixHex(GREEN_SUMMER[c]!, tint, k);
    GROUND_NATURAL[c] = snow ? (c === 16 || c === 17 ? SNOW_FOREST : SNOW) : base;
  }
  GROUND_NATURAL[CANOPY_CLASS] = snow ? CANOPY_SNOW : (CANOPY_BY_SEASON[season] ?? CANOPY_BY_SEASON.summer!);
  return (
    JSON.stringify(GREEN_CLASSES.map((c) => GROUND_NATURAL[c])) + GROUND_NATURAL[CANOPY_CLASS] !== before
  );
}

/** The canopy only (older callers): same as setGroundSeason without snow. */
export function setCanopySeason(season: string): boolean {
  return setGroundSeason(season, false);
}

/** 256-entry RGBA palette (sRGB bytes) for a class -> colour map; missing ids fall back to grey. */
export function paletteBytes(map: Record<number, string>, fallback = '#a0a0a0'): Uint8Array {
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const c = hex(map[i] ?? fallback);
    out.set([c[0], c[1], c[2], 255], i * 4);
  }
  return out;
}
