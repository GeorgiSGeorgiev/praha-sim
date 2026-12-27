// The time and the weather of the flight "through the year" (M9 part 9): a year goes by in a few minutes, and with it
// some days from dawn to night. Only the light, the leaves and the weather follow it (render/app.ts lookTime); the
// clock, the simulation and what the user has chosen stay.
import { pragueParts } from './clock';
import type { WeatherKind } from './weather-climate';

/** A year takes this long (s), and has so many mornings and evenings. */
export const YEAR_S = 360;
export const DAYS = 4;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** The hour (0–24) at share u of a day's round: long in the light, quick through the dark. */
export function hourAt(u: number): number {
  const p = u - Math.floor(u);
  // from 5 in the morning on; the night (22 to 5) takes a tenth of it
  const [day, night] = [17, 7];
  const h = p < 0.86 ? 5 + (day * p) / 0.86 : 22 + (night * (p - 0.86)) / 0.14;
  return h % 24;
}

/** Hours of the day by the sun (Central European Time all year: no jump where summer time begins or ends). */
const sunHours = (epochMs: number): number => ((((epochMs + HOUR_MS) % DAY_MS) + DAY_MS) % DAY_MS) / HOUR_MS;

/** The share of a day's round at which it is `h` o'clock. */
function shareAt(h: number): number {
  const g = h < 5 ? h + 24 : h;
  return g < 22 ? (0.86 * (g - 5)) / 17 : 0.86 + (0.14 * (g - 22)) / 7;
}

/**
 * The moment shown `s` seconds after the begin at `start` (epoch ms): the date runs through the year in whole days, which
 * hardly move the sun, and the hour runs through its days from what it is at the begin.
 */
export function yearTime(start: number, s: number): number {
  const h0 = sunHours(start);
  const h = hourAt(shareAt(h0) + (s * DAYS) / YEAR_S);
  return start + Math.floor((s / YEAR_S) * 365) * DAY_MS + (h - h0) * HOUR_MS;
}

/** The weather of the months: what each is known for, changing softly (core/weather.ts eases it). */
const MONTHS: readonly (readonly WeatherKind[])[] = [
  ['snow', 'snowlie', 'snowlie'],
  ['snowlie', 'snow', 'cloudy'],
  ['cloudy', 'clear', 'wind'],
  ['clear', 'rain', 'clear'],
  ['clear', 'clear', 'cloudy'],
  ['clear', 'clear', 'rain'],
  ['clear', 'storm', 'clear'],
  ['clear', 'clear', 'cloudy'],
  ['clear', 'cloudy', 'clear'],
  ['clear', 'fog', 'clear'],
  ['fog', 'rain', 'cloudy'],
  ['snow', 'snowlie', 'clear'],
];

export function yearWeather(epochMs: number): WeatherKind {
  const { month, day } = pragueParts(epochMs);
  return MONTHS[month - 1]![Math.min(2, Math.floor((day - 1) / 10.4))]!;
}
