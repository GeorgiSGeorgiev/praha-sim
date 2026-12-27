// What a film shoot needs of the city, and how a start by hand provides it (docs/film-shoots.md 4): a season, a kind of
// weather and an hour, as little changed as can be, on a day no market stands on its ground.
import { fairAt, type Fair, type FairState } from './fairs';
import { isSeason, type Season, SEASON_DAY, SEASONS, seasonOfMonth } from './season';
import { pragueParts } from './clock';
import { pragueDate } from './sun-moments';
import { type CityNow, missing, nightAt, type StreetEventDef } from './street-events';
import type { WeatherChoice } from './weather-climate';

export interface Conditions {
  time: number;
  weather: WeatherChoice;
}

const DAY_HOURS = [12, 11, 13] as const;
const NIGHT_HOURS = [20.5, 21.5, 22.5, 23.5] as const;
const st: FairState = { stands: false, open: false, since: 0, left: 0 };

const two = (n: number): string => String(n).padStart(2, '0');

const free = (d: StreetEventDef, fairs: readonly Fair[], time: number): boolean =>
  !(d.clash ?? []).some((id) => {
    const f = fairs.find((q) => q.id === id);
    return !!f && fairAt(f, time, st).stands;
  });

/** The clock and the weather this shoot is made in, starting from now. */
export function conditionsFor(d: StreetEventDef, now: number, fairs: readonly Fair[]): Conditions {
  const n = d.needs ?? {};
  const weather: WeatherChoice = n.weather ?? 'clear';
  const p = pragueParts(now);
  const season = seasonOfMonth(p.month);
  const want = n.season ?? season;
  const right = (t: number): boolean => n.night === undefined || nightAt(t) === !!n.night;
  // today, if it can be; then the day of the season, then of another season
  const days: [number, number][] = [];
  if (want === season) days.push([p.month, p.day]);
  const others: Season[] = n.season ? [] : ['autumn', ...SEASONS.filter((s) => s !== 'autumn')];
  for (const s of [want, ...others]) if (isSeason(s)) days.push(SEASON_DAY[s]);
  const hours = [p.hours, ...(n.night ? NIGHT_HOURS : DAY_HOURS)];
  for (const [m, day] of days)
    for (const h of hours) {
      const t =
        m === p.month && day === p.day && h === p.hours
          ? now
          : (pragueDate(`${p.year}-${two(m)}-${two(day)}`, h) ?? now);
      if (right(t) && free(d, fairs, t)) return { time: t, weather };
    }
  return { time: now, weather };
}

/** What a shoot that is not on waits for. */
export type WaitsFor = 'fog' | 'snow' | 'rain' | 'night' | 'day' | Season;

export function waitsFor(d: StreetEventDef, now: CityNow): WaitsFor[] {
  return missing(d.needs, now).map((k) =>
    k === 'night' ? (d.needs!.night ? 'night' : 'day') : (d.needs![k] as WaitsFor),
  );
}
