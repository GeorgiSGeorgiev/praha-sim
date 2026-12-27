// The kinds of vehicle the window spawns (traffic/window.ts), by hour.
// Daily shares come from logistics.json `mix` (delivery_profiles.yaml vehicle-mix-prague: TSK counts
// 2.06 % lorries on central sections; the split and the van share are estimates). Vans up to 3.5 t
// are split 5:1 into vans and 3.5 t box trucks, rigid lorries 7.5–12 t and over 12 t are drawn as
// one 12–18 t class, taxis stay at 5 % (M4). Over the day, HOURLY_WEIGHT of each delivery class
// follows its delivery profile (parcel and shop vans, supermarket lorries; estimates), the rest drives
// evenly; cars take the remainder.
import { SURFACE } from '../weather-effects';
import { hourFactor, type LogisticsData, type Profile } from '../data/logistics';
import { KIND } from '../kinds';
import { carBodyFor, shuffle } from './car-mix';
import type { TwoWheelMix } from './two-wheel';

/** A link's lorry share is at most this many times the daily mean (a quiet street's lorries stay few). */
export const HEAVY_MAX_FACTOR = 6;
/** Share of a delivery class whose hours follow its delivery profile (estimate). */
export const HOURLY_WEIGHT = 0.5;
const KINDS = [KIND.van, KIND.taxi, KIND.truck35, KIND.truck, KIND.truck18, KIND.tractor] as const;
/** Daily shares when logistics.json is missing (the same split of the same figures). */
const DEFAULT = [0.075, 0.05, 0.015, 0.007, 0.009, 0.003];

export class Mix {
  /** Daily share per KINDS entry. */
  readonly daily = new Float64Array(KINDS.length);
  private readonly profile: (Profile | null)[] = [];
  /** Delivery stops this hour relative to the day's mean (shop deliveries' profile; 1 without data). */
  stopFactor = 1;
  private stops: Profile | null = null;
  /** Motorcycles, bicycles and scooters (null until cycling.json is loaded). */
  two: TwoWheelMix | null = null;
  /** Cumulative shares this hour (KINDS order; cars above the last). */
  private readonly cum = new Float64Array(KINDS.length);
  /** Service vehicles (utility.ts): shares this hour, cumulative after the KINDS. */
  private readonly svc: Service[];
  private readonly svcCum = new Float64Array(SERVICE.length);
  private dayKey = '';
  private month = 1;
  private day = 1;

  constructor(data: LogisticsData | null = null) {
    const v = data?.mix?.values;
    if (v) {
      const vans = v.vans_up_to_3_5_t ?? 0.09;
      this.daily.set([
        (vans * 5) / 6,
        0.05,
        vans / 6,
        v.rigid_3_5_to_7_5_t ?? 0.007,
        (v.rigid_7_5_to_12_t ?? 0.005) + (v.rigid_over_12_t ?? 0.004),
        v.articulated_trucks ?? 0.003,
      ]);
    } else this.daily.set(DEFAULT);
    const P = data?.profiles ?? {};
    const shop = P['centre-shop-van-deliveries'];
    const parcel = P['parcel-vans'];
    const market = P['supermarket-deliveries'];
    // vans: parcel rounds and shop supplies alike
    const vanShare =
      shop?.share && parcel?.share ? shop.share.map((s, h) => (s + parcel.share![h]!) / 2) : null;
    const van: Profile | null = vanShare ? { share: vanShare, days: [], estimate: true } : (parcel ?? null);
    this.profile.push(van, null, shop ?? null, market ?? null, market ?? null, market ?? null);
    this.stops = van;
    this.svc = SERVICE.map((s) => ({ ...s, profile: P[s.profileId] ?? null }));
    this.setHour(8);
  }

  /** Shares for a Prague date and fractional hour (service vehicles go by weekday and season). */
  setTime(year: number, month: number, day: number, h: number): void {
    this.dayKey = DAY_KEYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]!;
    this.month = month;
    this.day = day;
    this.two?.setTime(month, h, this.riders);
    this.setHour(h);
  }

  /** Streets icy or snowed on; the temperature: they send the gritters out (weather-effects.ts). */
  private slippery = false;
  private surface: number = SURFACE.dry;
  private temp = 0;
  private riders = 1;
  setWeather(w: { surface: number; temp: number; cyclists: number }): void {
    this.surface = w.surface;
    this.slippery = w.surface === SURFACE.icy;
    this.temp = w.temp;
    this.riders = w.cyclists;
  }

  /** Shares for fractional hour h. */
  setHour(h: number): void {
    this.stopFactor = this.stops ? hourFactor(this.stops, h) : 1;
    let c = 0;
    for (let k = 0; k < KINDS.length; k++) {
      const p = this.profile[k];
      const f = p ? 1 - HOURLY_WEIGHT + HOURLY_WEIGHT * hourFactor(p, h) : 1;
      c += this.daily[k]! * f;
      this.cum[k] = c;
    }
    for (let k = 0; k < this.svc.length; k++) {
      c += this.serviceShare(this.svc[k]!, h);
      this.svcCum[k] = c;
    }
  }

  /** A service kind's share at hour h today: 0 off its days, hours or season. */
  private serviceShare(s: Service, h: number): number {
    const p = s.profile;
    if (s.kind === KIND.gritter) {
      if (this.slippery) return s.share * GRITTING;
      if (this.temp > FROST_C) return 0;
    }
    if (this.dayKey && p?.days.length && !p.days.includes(this.dayKey)) return 0;
    const season = p?.season ?? s.season;
    if (season && !inSeason(season, this.month, this.day)) return 0;
    if (p?.share) return s.share * hourFactor(p, h);
    // event-driven or no data: its fixed hours
    const hh = ((h % 24) + 24) % 24;
    return hh >= s.from && hh < s.to ? (s.share * 24) / (s.to - s.from) : 0;
  }

  /** This hour's share of service kind `kind` (tests). */
  serviceShareOf(kind: number): number {
    const k = SERVICE.findIndex((s) => s.kind === kind);
    if (k < 0) return 0;
    return this.svcCum[k]! - (k ? this.svcCum[k - 1]! : this.cum[KINDS.length - 1]!);
  }

  /** The share of kind index k (KINDS order) this hour. */
  share(k: number): number {
    return this.cum[k]! - (k ? this.cum[k - 1]! : 0);
  }

  /** A private car: its body from the same number, shuffled. */
  private car(r: number): number {
    return carBodyFor(shuffle(r), this.month >= 4 && this.month <= 10 && this.surface === SURFACE.dry);
  }

  /**
   * A kind for r in [0, 1). `heavy` ≥ 0: the link's share of lorries over 3.5 t (macro heavy class);
   * the lorry kinds then take that share in place of their daily one (at most HEAVY_MAX_FACTOR times it),
   * keeping their hourly profile.
   */
  pick(r: number, heavy = -1, bikes = false, laned = false): number {
    const t = this.two?.pick(r, bikes, laned);
    if (t) return t;
    const lorry = this.daily[3]! + this.daily[4]! + this.daily[5]!;
    if (heavy >= 0 && lorry > 0) {
      const f = Math.min(HEAVY_MAX_FACTOR, heavy / lorry);
      let c = 0;
      for (let k = 0; k < KINDS.length; k++) {
        c += this.share(k) * (k >= 3 ? f : 1);
        if (r < c) return KINDS[k]!;
      }
      for (let k = 0; k < SERVICE.length; k++) {
        c += this.svcCum[k]! - (k ? this.svcCum[k - 1]! : this.cum[KINDS.length - 1]!);
        if (r < c) return SERVICE[k]!.kind;
      }
      return this.car(r);
    }
    for (let k = 0; k < KINDS.length; k++) if (r < this.cum[k]!) return KINDS[k]!;
    for (let k = 0; k < SERVICE.length; k++) if (r < this.svcCum[k]!) return SERVICE[k]!.kind;
    return this.car(r);
  }
}

export const MIX_KINDS = KINDS;

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** Whether month/day lies in a yearly season ["MM-DD", "MM-DD"] (which may wrap over the new year). */
export function inSeason(season: [string, string], month: number, day: number): boolean {
  const md = month * 100 + day;
  const [a, b] = season.map((s) => Number(s.slice(0, 2)) * 100 + Number(s.slice(3, 5))) as [number, number];
  return a <= b ? md >= a && md <= b : md >= a || md <= b;
}

interface ServiceDef {
  kind: number;
  profileId: string;
  /** Mean share of the window's vehicles over its hours (estimate: no fleet-on-street counts found). */
  share: number;
  /** Its hours when the profile gives none (event-driven): from, to (estimate). */
  from: number;
  to: number;
  /** Its season when the profile gives none (from the same curated record). */
  season?: [string, string];
}
/** Gritters look after the bridges on mornings colder than this (°C). */
const FROST_C = 2;
interface Service extends ServiceDef {
  profile: Profile | null;
}

/**
 * Service vehicles (delivery_profiles.yaml): Pražské služby waste collection (Mon–Sat, hourly shape
 * an estimate), daily machine sweeping, TSK winter maintenance (1 Nov – 31 Mar, event-driven: gritters
 * run at any hour while the streets are icy or snowed on, `GRITTING` times as many as in the cold early
 * hours 03–09 of a frosty day; estimates). Shares are estimates.
 */
const GRITTING = 9;
const SERVICE: readonly ServiceDef[] = [
  { kind: KIND.garbage, profileId: 'waste-collection-prazske-sluzby', share: 0.0015, from: 4, to: 18 },
  { kind: KIND.sweeper, profileId: 'daily-street-sweeping', share: 0.0006, from: 3, to: 23 },
  {
    kind: KIND.gritter,
    profileId: 'winter-maintenance-tsk',
    share: 0.001,
    from: 3,
    to: 9,
    season: ['11-01', '03-31'],
  },
];
