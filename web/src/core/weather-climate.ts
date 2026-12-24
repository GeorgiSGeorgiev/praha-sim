// The weather's numbers: Prague's climate by month and what each kind of weather is like when it is chosen
// by hand. The climate comes from data/curated/weather.yaml (record climate-prague: normals 1991 – 2020,
// Klementinum and Praha-Libuš; the monthly split of fog and storm days is an estimate) and a test compares
// the two. Everything artistic (how it looks) is in render/weather-config.ts instead.

/** January … December. */
export const CLIMATE = {
  maxC: [3.9, 5.6, 10.0, 16.1, 20.9, 24.4, 26.5, 25.9, 20.4, 14.4, 8.5, 4.8],
  minC: [-0.5, 0.0, 2.9, 6.9, 11.3, 14.8, 16.6, 16.3, 12.2, 7.9, 3.9, 0.6],
  mm: [18.1, 16.2, 26.3, 24.7, 58.1, 68.6, 67.4, 61.9, 33.9, 29.8, 26.2, 22.6],
  wetDays: [7.6, 6.0, 7.2, 6.4, 9.4, 10.0, 9.5, 8.9, 7.6, 7.0, 7.1, 7.0],
  sunH: [52.4, 81.9, 129.3, 187.8, 216.3, 218.4, 229.1, 224.1, 168.2, 110.8, 52.5, 46.2],
  fogDays: [6, 5, 3, 2, 1.5, 1, 1, 2, 4, 6, 6, 5],
  stormDays: [0, 0, 0.5, 2, 5, 7, 7, 5, 1.5, 0.3, 0, 0],
} as const;
/** Mean street-level wind (m/s; estimate, weather.yaml). */
export const WIND_MS = 2.6;
/** Hours the sun is up on a mid-month day at 50° N. */
export const DAY_H = [8.4, 10, 11.9, 13.9, 15.5, 16.3, 15.9, 14.5, 12.6, 10.7, 9, 8] as const;

export const WEATHER_KINDS = [
  'clear',
  'cloudy',
  'rain',
  'storm',
  'snow',
  'snowlie',
  'ice',
  'fog',
  'wind',
  'heat',
] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];
export type WeatherChoice = 'auto' | WeatherKind;

/** The air right now. */
export interface Air {
  /** Cloud cover 0 – 1. */
  cloud: number;
  /** Rain (mm/h). */
  rain: number;
  /** Snowfall 0 – 1 (1: heavy, about 2 cm an hour). */
  snow: number;
  /** Fog 0 – 1. */
  fog: number;
  /** Wind (m/s). */
  wind: number;
  /** Temperature (°C). */
  temp: number;
  /** Thunder 0 – 1. */
  thunder: number;
}

/** What the weather of the last hours and days left on the city. */
export interface Stores {
  /** Wet streets and roofs 0 – 1, and water standing in the low spots 0 – 1. */
  wet: number;
  puddles: number;
  /** Snow (cm) on lawns and pavements' edges, on roofs, and on the carriageway. */
  ground: number;
  roofs: number;
  road: number;
  /** Ice on streets 0 – 1. */
  ice: number;
}

type Row = Omit<Air, 'temp'> & Stores & { temp: readonly [number, number] | null };

/**
 * A chosen kind and what it leaves when it has lasted a while. `temp`: the day's temperature is kept
 * between these two (null: the month's own).
 */
// prettier-ignore
export const KIND_ROW: Record<WeatherKind, Row> = {
  clear:   { cloud: 0.05, rain: 0,   snow: 0,   fog: 0,   wind: 2, thunder: 0, wet: 0,   puddles: 0,   ground: 0, roofs: 0, road: 0,   ice: 0,   temp: null },
  cloudy:  { cloud: 0.9,  rain: 0,   snow: 0,   fog: 0,   wind: 3, thunder: 0, wet: 0,   puddles: 0,   ground: 0, roofs: 0, road: 0,   ice: 0,   temp: null },
  rain:    { cloud: 1,    rain: 2.2, snow: 0,   fog: 0.05, wind: 4, thunder: 0, wet: 1,  puddles: 0.55, ground: 0, roofs: 0, road: 0,  ice: 0,   temp: [2, 22] },
  storm:   { cloud: 1,    rain: 14,  snow: 0,   fog: 0.08, wind: 11, thunder: 1, wet: 1, puddles: 1,   ground: 0, roofs: 0, road: 0,   ice: 0,   temp: [10, 27] },
  snow:    { cloud: 1,    rain: 0,   snow: 0.75, fog: 0.08, wind: 3, thunder: 0, wet: 0.4, puddles: 0,  ground: 7, roofs: 6, road: 1.6, ice: 0.1, temp: [-6, -1] },
  snowlie: { cloud: 0.1,  rain: 0,   snow: 0,   fog: 0,   wind: 2, thunder: 0, wet: 0.15, puddles: 0,  ground: 10, roofs: 8, road: 0.3, ice: 0.1, temp: [-9, -1] },
  ice:     { cloud: 0.9,  rain: 0.3, snow: 0,   fog: 0.1, wind: 2, thunder: 0, wet: 0.6, puddles: 0.2, ground: 0, roofs: 0, road: 0,   ice: 1,   temp: [-3, -0.5] },
  fog:     { cloud: 0.7,  rain: 0,   snow: 0,   fog: 1,   wind: 0.6, thunder: 0, wet: 0.35, puddles: 0, ground: 0, roofs: 0, road: 0,  ice: 0,   temp: [-2, 12] },
  wind:    { cloud: 0.5,  rain: 0,   snow: 0,   fog: 0,   wind: 13, thunder: 0, wet: 0,  puddles: 0,   ground: 0, roofs: 0, road: 0,   ice: 0,   temp: null },
  heat:    { cloud: 0.02, rain: 0,   snow: 0,   fog: 0,   wind: 1.2, thunder: 0, wet: 0, puddles: 0,   ground: 0, roofs: 0, road: 0,   ice: 0,   temp: [21, 35] },
};

/** Months (1 – 12) in which a kind can be chosen; the others are possible all year. */
const ONLY: Partial<Record<WeatherKind, readonly number[]>> = {
  snow: [11, 12, 1, 2, 3, 4],
  snowlie: [11, 12, 1, 2, 3, 4],
  ice: [11, 12, 1, 2, 3],
  storm: [4, 5, 6, 7, 8, 9, 10],
  heat: [5, 6, 7, 8, 9],
};
export function possible(kind: WeatherChoice, month: number): boolean {
  return kind === 'auto' || (ONLY[kind]?.includes(month) ?? true);
}
export function isWeatherChoice(s: string | null | undefined): s is WeatherChoice {
  return s === 'auto' || (WEATHER_KINDS as readonly string[]).includes(s ?? '');
}
