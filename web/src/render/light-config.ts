// Every artistic value of the light, in one place: what the sun, the sky, the air and the picture's
// grade look like, by the height of the sun, by morning or evening, and by season.
//
// How to read it
// - LIGHT_KEYS: one row per sun elevation in degrees. render/light-state.ts draws a smooth curve through
//   the rows (in linear light), so moving a value moves the light near that elevation and nowhere else.
//   Nothing here is keyed on clock time: noon in December is simply the row at 16°.
// - The rows describe an evening. MORNING changes them while the sun is in the east.
// - SEASON_LOOK holds small factors per season. The sun's height and the length of the day come from the
//   astronomy (core/sun.ts) and must not be repeated here.
// - Colours are ordinary sRGB hex values; sky and haze colours are what you see on screen.
import type { Season } from '../core/season';

export interface LightKey {
  /** Sun elevation (degrees). */
  el: number;
  /** Direct sunlight: colour and strength. 5500 K is about #fff4e8, 3500 K #ffc48a, 2500 K #ff9f46. */
  sun: number;
  sunI: number;
  /** Light from the sky (what fills the shadows), light bounced off the ground, their strength. */
  sky: number;
  ground: number;
  skyI: number;
  /** Extra light from the side opposite the sun, so shaded walls keep their form. */
  fillI: number;
  /** Sky: overhead, at the horizon away from the sun, at the horizon under the sun. */
  zenith: number;
  horizon: number;
  glow: number;
  /** Bright halo round the sun (0 – 1). */
  halo: number;
  /** Clear air: metres after which 63 % of a building's colour has turned into haze. Less is hazier. */
  air: number;
  /** Brightness of the whole picture. Kept nearly flat, so that dusk really gets darker. */
  exposure: number;
  /** Street lamps, windows and floodlights (0 off, 1 all on). */
  lamps: number;
  /** Warm highlights and cool shadows (0 – 1), and the glow round the brightest spots (0 – 1). */
  grade: number;
  bloom: number;
  /** Softness of shadow edges far from what casts them (0 – 1). */
  soft: number;
}

// prettier-ignore
export const LIGHT_KEYS: readonly LightKey[] = [
  // night: the city lights itself, a little blue is left so that roofs stay readable
  { el: -18, sun: 0xff9a50, sunI: 0,    sky: 0x7f97cf, ground: 0x6b6470, skyI: 0.42, fillI: 0,    zenith: 0x060b1a, horizon: 0x161e36, glow: 0x1a2138, halo: 0,    air: 11000, exposure: 1.1,  lamps: 1,    grade: 0.25, bloom: 0.3,  soft: 0 },
  { el: -10, sun: 0xff9a50, sunI: 0,    sky: 0x7f9ad8, ground: 0x6c6878, skyI: 0.5,  fillI: 0,    zenith: 0x0c1734, horizon: 0x24304f, glow: 0x4a3f55, halo: 0,    air: 10000, exposure: 1.1,  lamps: 1,    grade: 0.35, bloom: 0.35, soft: 0 },
  // blue hour
  { el: -6,  sun: 0xff9a50, sunI: 0,    sky: 0x86a4e0, ground: 0x74728a, skyI: 0.85, fillI: 0.03, zenith: 0x284a85, horizon: 0x5a719c, glow: 0xc08a7c, halo: 0.02, air: 8000,  exposure: 1.12, lamps: 0.85, grade: 0.5,  bloom: 0.4,  soft: 1 },
  { el: -3,  sun: 0xff9448, sunI: 0,    sky: 0x93aee4, ground: 0x807c92, skyI: 1.15, fillI: 0.06, zenith: 0x4068a6, horizon: 0x8fa3c4, glow: 0xf0ae84, halo: 0.05, air: 6500,  exposure: 1.15, lamps: 0.45, grade: 0.65, bloom: 0.45, soft: 1 },
  { el: -0.8, sun: 0xff9240, sunI: 0,   sky: 0x9db5e4, ground: 0x8d879a, skyI: 1.2, fillI: 0.1,  zenith: 0x4a72b0, horizon: 0xa9b4cc, glow: 0xf8b67c, halo: 0.16,  air: 5200,  exposure: 1.2,  lamps: 0.12, grade: 0.85, bloom: 0.55, soft: 1 },
  // golden hour: 2500 K at the horizon, 3500 K at ten degrees; the shadows keep the blue of the sky
  { el: 1.5, sun: 0xff9a48, sunI: 2.4,  sky: 0xb0c0e4, ground: 0xa09498, skyI: 1.15,  fillI: 0.12, zenith: 0x5278b2, horizon: 0xbab7c6, glow: 0xffb765, halo: 0.31, air: 4600,  exposure: 1.24, lamps: 0,    grade: 1,    bloom: 0.6,  soft: 1 },
  { el: 5,   sun: 0xffb066, sunI: 3.7,  sky: 0xb3c3e6, ground: 0xa39690, skyI: 1.08, fillI: 0.14, zenith: 0x5480bc, horizon: 0xc6c4cc, glow: 0xffca82, halo: 0.33,  air: 5000,  exposure: 1.26, lamps: 0,    grade: 1,    bloom: 0.55, soft: 1 },
  { el: 10,  sun: 0xffc890, sunI: 3.6,  sky: 0xbccbe8, ground: 0x9e9282, skyI: 0.92, fillI: 0.2,  zenith: 0x5283c2, horizon: 0xc8cfda, glow: 0xf8d9a8, halo: 0.27,  air: 6500,  exposure: 1.3,  lamps: 0,    grade: 0.6,  bloom: 0.25, soft: 0.8 },
  // the day: neutral light, clear air
  { el: 18,  sun: 0xffe0bc, sunI: 3.0,  sky: 0xccd8ee, ground: 0xa09078, skyI: 1.0,  fillI: 0.28, zenith: 0x5085c6, horizon: 0xc9d8e8, glow: 0xe6dfd0, halo: 0.25, air: 9500,  exposure: 1.36, lamps: 0,    grade: 0.2,  bloom: 0,    soft: 0.4 },
  { el: 35,  sun: 0xfff1e0, sunI: 3.05, sky: 0xdae2f0, ground: 0xa08f74, skyI: 0.84, fillI: 0.3,  zenith: 0x4c84c8, horizon: 0xc6d9ec, glow: 0xd2dfec, halo: 0.2, air: 12500, exposure: 1.17, lamps: 0,    grade: 0,    bloom: 0,    soft: 0 },
  { el: 65,  sun: 0xfff5ea, sunI: 3.25, sky: 0xdee5f0, ground: 0xa08f74, skyI: 0.8,  fillI: 0.3,  zenith: 0x437dc4, horizon: 0xc2d8ee, glow: 0xc6daee, halo: 0.18,  air: 14000, exposure: 1.1,  lamps: 0,    grade: 0,    bloom: 0,    soft: 0 },
];

/** Sunrise uses the same curve with cleaner, cooler air, less gold and low mist by the river. */
export const MORNING = {
  /** How far the warm colours (sun, glow) move towards these cooler ones. */
  cool: 0.42,
  sun: 0xffe2c4,
  glow: 0xf6d6cf,
  /** Factors on the grade, the bloom, the halo and the clear-air distance. */
  grade: 0.35,
  bloom: 0.7,
  halo: 0.7,
  air: 1.5,
  /** Low mist: strongest at `el` degrees, gone `span` degrees above and below; per metre. */
  mist: { el: 4, span: 12, density: 0.0024, colour: 0xd9dfe8 },
} as const;

/** The mist lies on the river (m Bpv) and thins out by 63 % every `thickness` metres above it. */
export const MIST = { base: 184, thickness: 13 } as const;

export interface SeasonLook {
  /** Factors on the sun's colour (r, g, b) and strength. */
  sun: readonly [number, number, number];
  sunI: number;
  /** Factors on the light from the sky, and its strength. */
  sky: readonly [number, number, number];
  skyI: number;
  /** Sky overhead: moved towards `zenith` by `zenithMix`; the horizon towards `haze` by `hazeMix`. */
  zenith: number;
  zenithMix: number;
  haze: number;
  hazeMix: number;
  /** Factor on the clear-air distance; the second one in the evening. */
  air: number;
  airEvening: number;
  /** Factors on the grade and on the strength of all colours; added contrast. */
  grade: number;
  saturation: number;
  contrast: number;
  /** Factor on the morning mist. */
  mist: number;
}

// prettier-ignore
export const SEASON_LOOK: Record<Season, SeasonLook> = {
  // weak pale-gold sun, distinctly blue shadows, pale sky, muted colours
  winter: { sun: [1.0, 0.985, 0.9],  sunI: 0.86, sky: [0.82, 0.95, 1.2],  skyI: 1.0,  zenith: 0x93aecd, zenithMix: 0.6,  haze: 0xd9dfe6, hazeMix: 0.45, air: 0.62, airEvening: 1.0,  grade: 0.7, saturation: 0.78, contrast: -0.02, mist: 1.3 },
  // very clear air, fresh and slightly cool
  spring: { sun: [0.98, 1.0, 1.03],  sunI: 1.0,  sky: [0.94, 1.0, 1.06],  skyI: 1.05, zenith: 0x4b8ed6, zenithMix: 0.35, haze: 0xcfe4f6, hazeMix: 0.35, air: 1.5,  airEvening: 1.0,  grade: 0.8, saturation: 1.03, contrast: 0.01,  mist: 0.6 },
  // strong sun, deep blue sky, a slight warm haze late in the day
  summer: { sun: [1.0, 0.98, 0.93],  sunI: 1.1, sky: [0.99, 1.0, 1.0],   skyI: 0.95, zenith: 0x2467b8, zenithMix: 0.6,  haze: 0xc8dcec, hazeMix: 0.1,  air: 1.0,  airEvening: 0.8,  grade: 1.0, saturation: 1.05, contrast: 0.02,  mist: 0.3 },
  // golden haze, a warmer grade
  autumn: { sun: [1.03, 0.97, 0.84], sunI: 0.97, sky: [1.02, 0.99, 0.95], skyI: 1.0,  zenith: 0x6b8fb8, zenithMix: 0.35, haze: 0xe6d6b8, hazeMix: 0.5,  air: 0.72, airEvening: 0.9, grade: 1.15, saturation: 1.0, contrast: 0.0,  mist: 1.6 },
};

/** When one season's light turns into the next: [first day, last day] of the year of the change. */
export const SEASON_TURN = {
  spring: [52, 80], // 21 Feb – 21 Mar
  summer: [130, 166], // 10 May – 15 Jun
  autumn: [240, 278], // 28 Aug – 5 Oct
  winter: [312, 346], // 8 Nov – 12 Dec
} as const;

/** The finished picture. */
export const PICTURE = {
  /** Strength of all colours over flat diffuse light, and contrast (0.06: highlights +5 %, shadows −10 %). */
  saturation: 1.24,
  contrast: 0.06,
  /** Brighter than this rolls off to white instead of clipping. */
  shoulder: 0.76,
  /** Split toning at full grade: factors on bright and on dark tones. */
  highlights: [1.045, 1.0, 0.93],
  shadows: [0.94, 0.99, 1.09],
} as const;

/** How much stronger the colours of buildings are than their records. Greys stay grey; roofs gain a
 * little more than walls, as Prague's red tiles stand out most (user 2026-12-23). */
export const VIVID = { wall: 1.41, roof: 1.5 } as const;

/** Reflections of the low sun (factors on its light) and of the sky. */
export const GLINT = { windows: 0.55, rails: 0.8, paving: 0.05, river: 0.75, riverSky: 0.72 } as const;

/** Bloom: brightness (0 – 1 on screen) where it starts and is full, and its size in 1/1000 of the height. */
export const BLOOM = { from: 0.8, full: 1.0, strength: 0.5 } as const;

/** Low quality draws no shadows: this share of a sun near the horizon is left there. */
export const NO_SHADOW_SUN = 0.38;
/** Shadow edges: reach in shadow-map texels near and far from the caster, and what counts as far (m). */
export const SOFT_SHADOW = { near: 1, far: 1.15, from: 14 } as const;

/** Effects that cost frame time. The debug panel (?debug=1) and `?fx=-bloom,-soft` turn them off. */
export const EFFECT_NAMES = ['bloom', 'soft', 'haze', 'glints', 'grade', 'steady'] as const;
export type EffectName = (typeof EFFECT_NAMES)[number];
/**
 * Effects off by default per graphics tier. `steady` (render/steady.ts) is off on all of them: it took the flicker from
 * thin far lines, but left dotted trails beside towers and stripes in the sky when the light changed quickly, and the
 * user would rather have the flicker (2026-12-28).
 */
export const EFFECTS_OFF: Record<'low' | 'medium' | 'high', readonly EffectName[]> = {
  low: ['bloom', 'soft', 'glints', 'steady'],
  medium: ['steady'],
  high: ['steady'],
};
