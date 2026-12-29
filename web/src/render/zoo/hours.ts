// When the zoo is open, how full it is, when the chairlift runs and which enclosure is fed now (zoo.json `hours`,
// `lift`, `talks`; from the zoo's own pages: data/curated/zoo_visit.yaml).
import type { ZooFile } from './data';

const DAY = 86_400_000;
export const OPENS = 9;

export interface When {
  /** Prague local time as if it were UTC (ms). */
  time: number;
  hour: number;
  month: number;
}

const closeOf = (zoo: ZooFile, month: number): number => {
  const by = (zoo.hours as { close_by_month?: Record<string, string> }).close_by_month;
  const s = by?.[String(month)] ?? '17:00';
  return Number(s.slice(0, 2)) + Number(s.slice(3, 5)) / 60;
};

export function openHours(zoo: ZooFile, w: When): [number, number] {
  const d = new Date(w.time);
  return [OPENS, d.getUTCMonth() === 11 && d.getUTCDate() === 24 ? 14 : closeOf(zoo, w.month)];
}

const weekend = (time: number): boolean => [0, 6].includes(new Date(time).getUTCDay());

/** 0–1: how many visitors are in, against a fine summer Sunday at noon. The shares are estimates. */
export function crowd(zoo: ZooFile, w: When, rain: number, temp: number): number {
  const [from, to] = openHours(zoo, w);
  if (w.hour < from || w.hour > to + 0.3) return 0;
  // they come until the middle of the day and go home before it closes
  const u = (w.hour - from) / (to - from);
  const day = Math.min(1, u / 0.22) * Math.min(1, Math.max(0, 1.04 - u) / 0.28);
  const season = [0.18, 0.2, 0.4, 0.65, 0.8, 0.85, 1, 1, 0.7, 0.5, 0.25, 0.25][w.month - 1]!;
  const warm = Math.min(1, Math.max(0.35, (temp + 6) / 20));
  return day * season * warm * (weekend(w.time) ? 1 : 0.55) * (1 - 0.65 * Math.min(1, rain * 1.5));
}

const LIFT_CLOSES = [16, 16, 16, 18, 18, 19, 19, 19, 18, 16, 16, 16];

export function liftRuns(zoo: ZooFile, w: When): boolean {
  const md = new Date(w.time).toISOString().slice(5, 10);
  const [from, to] = zoo.lift.season.map((s) => s.slice(5)) as [string, string];
  const inside = from <= to ? md >= from && md <= to : md >= from || md <= to;
  return inside && w.hour >= 9.5 && w.hour < LIFT_CLOSES[w.month - 1]!;
}

/** The enclosures whose feeding is on now, and the share of it that has passed. */
export function talksNow(zoo: ZooFile, w: When, rain: number): Map<string, number> {
  const out = new Map<string, number>();
  if (!weekend(w.time)) return out;
  for (const t of zoo.talks.talks) {
    const at = Number(t.at.slice(0, 2)) + Number(t.at.slice(3, 5)) / 60;
    const u = ((w.hour - at) * 60) / zoo.talks.minutes;
    if (u >= 0 && u < 1 && !(t.fair_weather && rain > 0.15)) out.set(t.enclosure, u);
  }
  return out;
}

/** Days since 1970, to seed a day's visitors. */
export const dayOf = (time: number): number => Math.floor(time / DAY);
