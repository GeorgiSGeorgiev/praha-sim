// The kinds of vehicle the window spawns (traffic/window.ts), by hour.
// Daily shares come from logistics.json `mix` (delivery_profiles.yaml vehicle-mix-prague: TSK counts
// 2.06 % lorries on central sections; the split and the van share are estimates). Vans up to 3.5 t
// are split 5:1 into vans and 3.5 t box trucks, rigid lorries 7.5–12 t and over 12 t are drawn as
// one 12–18 t class, taxis stay at 5 % (M4). Over the day, HOURLY_WEIGHT of each delivery class
// follows its delivery profile (parcel and shop vans, supermarket lorries; estimates), the rest drives
// evenly; cars take the remainder.
import { hourFactor, type LogisticsData, type Profile } from '../data/logistics';
import { KIND } from '../kinds';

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
  /** Cumulative shares this hour (KINDS order; cars above the last). */
  private readonly cum = new Float64Array(KINDS.length);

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
    this.setHour(8);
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
  }

  /** The share of kind index k (KINDS order) this hour. */
  share(k: number): number {
    return this.cum[k]! - (k ? this.cum[k - 1]! : 0);
  }

  /** A kind for r in [0, 1). */
  pick(r: number): number {
    for (let k = 0; k < KINDS.length; k++) if (r < this.cum[k]!) return KINDS[k]!;
    return KIND.car;
  }
}

export const MIX_KINDS = KINDS;
