// The weather of any moment, without memory: each day's weather is drawn from the month's climate with a
// generator seeded by the date, and what it leaves behind (wet streets, snow on roofs) is added up over the
// five days before. So the same date always has the same weather, also after a jump in time.
// A kind chosen by hand replaces it. `WeatherNow` is what everything else reads: it follows the target
// smoothly in real seconds, so no change of date, hour or choice ever pops.
import { Rng } from './rng';
import {
  CLIMATE,
  DAY_H,
  KIND_ROW,
  possible,
  WIND_MS,
  type Air,
  type Stores,
  type WeatherChoice,
  type WeatherKind,
} from './weather-climate';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Prague is an hour ahead of UTC (two in summer): good enough for the hours of rain and frost. */
const LOCAL = HOUR;
/** Hours of the past that still show. */
const PAST_H = 120;

const AIR_KEYS = ['cloud', 'rain', 'snow', 'fog', 'wind', 'temp', 'thunder'] as const;
const STORE_KEYS = ['wet', 'puddles', 'ground', 'roofs', 'road', 'ice'] as const;

interface DayWeather {
  day: number;
  /** Morning low and afternoon high (°C), cloud, wind. */
  low: number;
  high: number;
  cloud: number;
  wind: number;
  /** Fog in the morning 0 – 1; hours [from, to], strength (mm/h) and thunder of the spells. */
  fog: number;
  spells: [number, number, number, boolean][];
  storm: boolean;
}

/** A value of a monthly row on a day, smooth over the year (the row's values stand at mid-month). */
function monthly(row: readonly number[], date: Date): number {
  const m = date.getUTCMonth() + (date.getUTCDate() - 15) / 30.4;
  const i = Math.floor(m);
  const t = m - i;
  return row[(i + 12) % 12]! * (1 - t) + row[(i + 13) % 12]! * t;
}

const gauss = (r: Rng): number => r.next() + r.next() + r.next() + r.next() - 2; // σ ≈ 0.58
/** Several days in a row are alike: noise with knots `every` days apart. */
function slow(day: number, every: number, salt: number): number {
  const i = Math.floor(day / every);
  const f = day / every - i;
  const at = (k: number): number => gauss(new Rng(Math.imul(k, 0x9e3779b1) ^ salt));
  const t = f * f * (3 - 2 * f);
  return at(i) * (1 - t) + at(i + 1) * t;
}

const days = new Map<number, DayWeather>();
export function dayWeather(day: number): DayWeather {
  const known = days.get(day);
  if (known) return known;
  if (days.size > 60) days.clear();
  const date = new Date(day * DAY);
  const r = new Rng(Math.imul(day, 0x5bd1e995) ^ 0x7ea7e2);
  const C = (row: readonly number[]): number => monthly(row, date);
  const wetP = C(CLIMATE.wetDays) / 30.4;
  const stormP = C(CLIMATE.stormDays) / 30.4;
  // unsettled weeks and settled ones: the chance of rain swings about the month's mean
  const front = slow(day, 4, 0x51ed);
  const wet = r.next() < Math.min(0.9, Math.max(0.02, wetP * (1 + 1.3 * front)));
  const storm = r.next() < (wet ? Math.min(0.9, stormP / Math.max(wetP, 0.05)) * 0.8 : stormP * 0.25);
  const sunny = C(CLIMATE.sunH) / (C(DAY_H) * 30.4); // share of the day the sun shines
  const cloud =
    wet || storm ? r.range(0.75, 1) : Math.min(1, Math.max(0, 1 - sunny - 0.16 + 0.55 * gauss(r)));
  const warm = 5.5 * slow(day, 5, 0xa11ce);
  const swing = 1 + 0.35 * (0.5 - cloud);
  const [lo, hi] = [C(CLIMATE.minC), C(CLIMATE.maxC)];
  const mid = (lo + hi) / 2 + warm;
  const spells: DayWeather['spells'] = [];
  const perDay = C(CLIMATE.mm) / Math.max(C(CLIMATE.wetDays), 1);
  if (storm) {
    const at = r.range(13.5, 19);
    const len = r.range(0.5, 1.3);
    spells.push([at, at + len, (perDay * r.range(0.5, 1.5)) / len, true]);
  }
  if (wet && (!storm || r.next() < 0.4)) {
    let mm = perDay * r.range(0.4, 1.3) * 0.75;
    for (let k = r.int(1, 4); k > 0; k--) {
      const len = r.range(1.5, 6);
      const at = r.range(-2, 22);
      spells.push([at, at + len, Math.max(0.3, mm / len), false]);
      mm *= 0.6;
    }
  }
  const d: DayWeather = {
    day,
    low: mid - ((hi - lo) / 2) * swing,
    high: mid + ((hi - lo) / 2) * swing,
    cloud,
    wind: Math.max(0.4, WIND_MS * (1 + 0.6 * gauss(r) + 0.5 * front) * (storm ? 1.5 : 1)),
    fog: r.next() < C(CLIMATE.fogDays) / 30.4 && !storm ? r.range(0.4, 1) : 0,
    spells,
    storm,
  };
  days.set(day, d);
  return d;
}

const step = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Temperature of an hour between the morning low (6 h) and the afternoon high (15 h). */
function tempAt(low: number, high: number, h: number): number {
  const up = h >= 6 && h < 15 ? step(6, 15, h) : 1 - step(15, 30, h < 6 ? h + 24 : h);
  return low + (high - low) * up;
}

/** The drawn weather at a moment. */
export function airAt(epochMs: number, out: Air): Air {
  const local = epochMs + LOCAL;
  const day = Math.floor(local / DAY);
  const h = (local - day * DAY) / HOUR;
  const d = dayWeather(day);
  const e = dayWeather(h < 12 ? day - 1 : day + 1);
  const mix = 0.5 + (h < 12 ? h : 24 - h) / 24; // half the neighbour at midnight, none at noon
  out.temp = tempAt(d.low, d.high, h) * mix + tempAt(e.low, e.high, h) * (1 - mix);
  out.cloud = d.cloud * mix + e.cloud * (1 - mix);
  out.wind = d.wind * mix + e.wind * (1 - mix);
  let mm = 0;
  out.thunder = 0;
  for (let q = 0; q < 2; q++) {
    const w = q ? e : d;
    const shift = q ? (h < 12 ? 24 : -24) : 0;
    for (const [from, to, rate, thunder] of w.spells) {
      const on = step(from - 0.3, from + 0.3, h + shift) * (1 - step(to - 0.4, to + 0.4, h + shift));
      if (on <= 0) continue;
      mm = Math.max(mm, rate * on);
      if (thunder) {
        out.thunder = Math.max(out.thunder, on);
        out.wind += 6 * on;
      }
      out.cloud = Math.max(out.cloud, on);
    }
  }
  const cold = 1 - step(0, 1.6, out.temp);
  out.rain = mm * (1 - cold);
  out.snow = Math.min(1, (mm * cold) / 1.8);
  out.fog = d.fog * step(0.5, 5, h) * (1 - step(8, 11.5, h)) * (1 - step(4, 8, out.wind));
  return out;
}

const scratch: Air = { cloud: 0, rain: 0, snow: 0, fog: 0, wind: 0, temp: 0, thunder: 0 };
const emptyStores = (): Stores => ({ wet: 0, puddles: 0, ground: 0, roofs: 0, road: 0, ice: 0 });

/** One hour of weather over what lies on the city. Rates are estimates. */
export function hourOf(a: Air, s: Stores): void {
  const thaw = Math.max(a.temp, 0);
  const up = (v: number, by: number): number => Math.min(1, v + by);
  const down = (v: number, by: number): number => Math.max(0, v - by);
  const dry = 0.1 + 0.03 * a.wind + 0.015 * thaw + 0.12 * (1 - a.cloud);
  const fell = 2 * a.snow; // cm
  const melt = 0.16 * thaw + 0.12 * a.rain;
  s.ground = Math.min(35, down(s.ground + fell, melt));
  s.roofs = Math.min(30, down(s.roofs + fell, melt * 1.15));
  // traffic, salt and ploughs clear the carriageways
  s.road = Math.min(6, down(s.road + fell, melt * 2 + 0.45));
  const melting = s.ground > 0 && thaw > 0 ? 0.3 : 0;
  s.wet = a.rain > 0.05 || a.snow > 0.05 ? up(s.wet, 0.25 + 0.5 * a.rain) : up(down(s.wet, dry), melting);
  s.puddles = a.rain > 0.3 ? up(s.puddles, 0.12 * a.rain) : down(s.puddles, 0.4 * dry);
  s.ice = a.temp < -0.5 ? up(s.ice, 0.22 * s.wet * (s.road > 0.5 ? 0.4 : 1)) : down(s.ice, 0.15 + 0.4 * thaw);
  s.ice = down(s.ice, 0.05); // gritting
}

const atHour = new Map<number, Stores>();
function storesAtHour(hour: number): Stores {
  const known = atHour.get(hour);
  if (known) return known;
  if (atHour.size > 48) atHour.clear();
  const s = emptyStores();
  for (let k = hour - PAST_H; k < hour; k++) hourOf(airAt(k * HOUR, scratch), s);
  atHour.set(hour, s);
  return s;
}
export function storesAt(epochMs: number, out: Stores): Stores {
  const h = epochMs / HOUR;
  const i = Math.floor(h);
  const a = storesAtHour(i);
  const b = storesAtHour(i + 1);
  for (const k of STORE_KEYS) out[k] = a[k] + (b[k] - a[k]) * (h - i);
  return out;
}

/** What a moment's weather is called (the icon, the texts, the sim's factors use the numbers). */
export function kindOf(a: Air & Stores): WeatherKind {
  if (a.thunder > 0.4) return 'storm';
  if (a.snow > 0.12) return 'snow';
  if (a.ice > 0.45) return 'ice';
  if (a.rain > 0.15) return 'rain';
  if (a.fog > 0.4) return 'fog';
  if (a.wind > 9) return 'wind';
  if (a.temp >= 30) return 'heat';
  if (a.ground > 1.5) return 'snowlie';
  return a.cloud > 0.6 ? 'cloudy' : 'clear';
}

/** Real seconds in which the shown weather covers 63 % of the way: the air, and what lies on the city. */
const FOLLOW_S = { air: 2.5, stores: 4 } as const;

export class WeatherNow implements Air, Stores {
  cloud = 0;
  rain = 0;
  snow = 0;
  fog = 0;
  wind = WIND_MS;
  temp = 10;
  thunder = 0;
  wet = 0;
  puddles = 0;
  ground = 0;
  roofs = 0;
  road = 0;
  ice = 0;
  choice: WeatherChoice = 'auto';
  /** Changes when anything moved by more than an eye would see. */
  moving = true;
  private readonly target: Air & Stores = { ...scratch, ...emptyStores() };

  /** Fills `target` for a moment; a chosen kind that the month does not know gives way to the drawn one. */
  private aim(epochMs: number): void {
    const T = this.target;
    airAt(epochMs, T);
    const month = new Date(epochMs + LOCAL).getUTCMonth() + 1;
    if (this.choice === 'auto' || !possible(this.choice, month)) {
      storesAt(epochMs, T);
      return;
    }
    const row = KIND_ROW[this.choice];
    const temp = T.temp;
    for (const k of AIR_KEYS) if (k !== 'temp') T[k] = row[k];
    for (const k of STORE_KEYS) T[k] = row[k];
    const [lo, hi] = row.temp ?? [-99, 99];
    const h = ((epochMs + LOCAL) % DAY) / HOUR;
    T.temp = Math.min(hi, Math.max(lo, this.choice === 'heat' ? tempAt(lo, 34, h) : temp));
  }

  /** At once, for the first frame and for tests. */
  jump(epochMs: number): void {
    this.aim(epochMs);
    for (const k of AIR_KEYS) this[k] = this.target[k];
    for (const k of STORE_KEYS) this[k] = this.target[k];
    this.moving = true;
  }

  /** Every frame; `dt` real seconds. */
  step(epochMs: number, dt: number): void {
    this.aim(epochMs);
    const air = 1 - Math.exp(-dt / FOLLOW_S.air);
    const stores = 1 - Math.exp(-dt / FOLLOW_S.stores);
    let far = 0;
    for (const k of AIR_KEYS) far = Math.max(far, this.follow(k, air));
    for (const k of STORE_KEYS) far = Math.max(far, this.follow(k, stores));
    this.moving = far > 1e-3;
  }

  /** One number the share `by` nearer to its target; returns how far it was. */
  private follow(k: (typeof AIR_KEYS)[number] | (typeof STORE_KEYS)[number], by: number): number {
    const d = this.target[k] - this[k];
    this[k] = Math.abs(d) < 1e-3 ? this.target[k] : this[k] + d * by;
    return Math.abs(d);
  }

  /** A plain copy (for the simulation worker). */
  sky(): Air & Stores {
    const out = { ...this.target };
    for (const k of AIR_KEYS) out[k] = this[k];
    for (const k of STORE_KEYS) out[k] = this[k];
    return out;
  }

  get kind(): WeatherKind {
    return kindOf(this);
  }
}
