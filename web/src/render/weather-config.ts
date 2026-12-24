// Every artistic value of the weather, in one place (the light's own values are in light-config.ts, the
// numbers of the weather itself in core/weather-climate.ts). Colours are ordinary sRGB hex values.

/** What clouds, rain, snowfall and fog do to the light of the hour (render/weather-light.ts). */
export const SKY_WEATHER = {
  /** Cloud cover from which the sun fades, and where it is gone. */
  overcast: [0.35, 1],
  /** Share of the direct sun lost under full cloud and in full fog. */
  sunLost: 0.95,
  sunLostFog: 0.92,
  /** Light from an overcast sky: stronger and grey; dark under a storm. */
  skyGain: 0.34,
  skyDark: 0.3,
  fill: 0.12,
  /** Brightness of the cloud deck against the clear horizon: plain cloud, heavy storm. */
  deck: 0.8,
  deckStorm: 0.42,
  /** Tint of the cloud deck. */
  deckTint: [0.96, 1.0, 1.06],
  /** Colour strength lost under full cloud; its grade and glow; brightness gained. */
  saturation: 0.13,
  grade: 0.7,
  exposure: 0.05,
  /** Haze per metre: per (mm/h)^0.6 of rain, at full snowfall, at full fog; mist at full fog. */
  rainHaze: 0.00006,
  snowHaze: 0.0007,
  fogHaze: 0.0017,
  fogMist: 0.007,
  /** Lamps and windows that come on by day: in a storm, in fog, in heavy snowfall. */
  lampsStorm: 0.5,
  lampsFog: 0.4,
  lampsSnow: 0.25,
  /** Lightning: brightness added to the sky light; mean seconds between two flashes in a full storm. */
  flash: 2.2,
  flashEvery: 7,
} as const;

/** Snow: linear colour, and the depth (cm) that covers 63 % of lawns, roofs and carriageways. */
export const SNOW = { colour: [0.78, 0.8, 0.84], ground: 2.2, roofs: 2, road: 1.3 } as const;

/** Wet surfaces: how much darker they get, and how much of the sky they mirror. */
export const WET = {
  asphalt: 0.42,
  paving: 0.34,
  grass: 0.16,
  roofs: 0.3,
  walls: 0.1,
  mirror: 0.3,
  puddle: 0.85,
} as const;

/** Rain and snow in the air near the camera. */
export const FALL = {
  /** Streaks and flakes at full strength per graphics tier. */
  count: { low: 1200, medium: 3000, high: 6000 },
  /** Edges of the box they fall in (m). */
  box: [70, 48, 70],
  rain: { speed: 11, length: 0.75, width: 0.011, alpha: 0.42, full: 9 },
  snow: { speed: 1.5, size: 0.06, alpha: 0.85 },
} as const;

/** The year of the ground: tint of living grass and its share, colour of far tree canopies. */
export const GROUND_YEAR = {
  winter: { tint: 0x8c8a66, share: 0.6, canopy: 0x7d7862 },
  spring: { tint: 0x8cc055, share: 0.35, canopy: 0x4f7134 },
  summer: { tint: 0x000000, share: 0, canopy: 0x3f5a30 },
  autumn: { tint: 0xa89a5a, share: 0.35, canopy: 0x6c5a2c },
} as const;

/**
 * The year of a broadleaf tree in days of the year [start, end]; each tree is up to `spread` / 2 days early
 * or late, always the same one. (Phenology of limes and maples in Prague, rounded; estimates.)
 */
export const LEAF_YEAR = {
  spread: 26,
  grow: [88, 122],
  blossom: [94, 104, 124, 136],
  fresh: [126, 160],
  turn: [262, 296],
  fall: [298, 328],
} as const;
