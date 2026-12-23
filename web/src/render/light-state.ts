// The light for one moment: smooth curves through the rows of light-config.ts by the sun's elevation,
// bent by morning or evening and by the day of the year. Plain numbers, no three.js, no allocation per
// call, so it runs every frame and nothing steps as time runs.
import type { Season } from '../core/season';
import { LIGHT_KEYS, MORNING, SEASON_LOOK, SEASON_TURN, type LightKey } from './light-config';

export type Rgb = [number, number, number];

/** sRGB hex to linear light. */
export function linear(hex: number): Rgb {
  const f = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [f((hex >> 16) & 255), f((hex >> 8) & 255), f(hex & 255)];
}

const COLOURS = ['sun', 'sky', 'ground', 'zenith', 'horizon', 'glow'] as const;
const NUMBERS = [
  'sunI',
  'skyI',
  'fillI',
  'halo',
  'air',
  'exposure',
  'lamps',
  'grade',
  'bloom',
  'soft',
] as const;
type ColourName = (typeof COLOURS)[number];
type NumberName = (typeof NUMBERS)[number];

export type LightState = Record<ColourName, Rgb> &
  Record<NumberName, number> & {
    /** Low mist per metre. */
    mist: number;
    saturation: number;
    contrast: number;
    /** 1 in the morning, 0 in the evening. */
    morning: number;
  };

const CHANNELS = COLOURS.length * 3 + NUMBERS.length;
const EL = LIGHT_KEYS.map((k) => k.el);

function row(k: LightKey): number[] {
  return [...COLOURS.flatMap((c) => linear(k[c])), ...NUMBERS.map((n) => k[n])];
}

/** Values and slopes at the keys: a monotone cubic (Fritsch – Carlson), so a curve never overshoots its rows. */
const VALUES = LIGHT_KEYS.map(row);
const SLOPES = VALUES.map((v, i) =>
  v.map((_, c) => {
    if (i === 0 || i === VALUES.length - 1) return 0;
    const h0 = EL[i]! - EL[i - 1]!;
    const h1 = EL[i + 1]! - EL[i]!;
    const d0 = (v[c]! - VALUES[i - 1]![c]!) / h0;
    const d1 = (VALUES[i + 1]![c]! - v[c]!) / h1;
    if (d0 * d1 <= 0) return 0;
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
  }),
);

const buf = new Float64Array(CHANNELS);

function sample(el: number): void {
  const n = EL.length;
  const x = Math.min(Math.max(el, EL[0]!), EL[n - 1]!);
  let i = 0;
  while (i < n - 2 && x > EL[i + 1]!) i++;
  const h = EL[i + 1]! - EL[i]!;
  const t = (x - EL[i]!) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const a = VALUES[i]!;
  const b = VALUES[i + 1]!;
  const sa = SLOPES[i]!;
  const sb = SLOPES[i + 1]!;
  for (let c = 0; c < CHANNELS; c++)
    buf[c] =
      (2 * t3 - 3 * t2 + 1) * a[c]! +
      (t3 - 2 * t2 + t) * h * sa[c]! +
      (-2 * t3 + 3 * t2) * b[c]! +
      (t3 - t2) * h * sb[c]!;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Day of the year (0 – 365, fractional) of an epoch time. */
export function dayOfYear(epochMs: number): number {
  const year = new Date(epochMs).getUTCFullYear();
  return (epochMs - Date.UTC(year, 0, 1)) / 86_400_000;
}

/** Weight of each season's light on a day; they add up to 1 and change over weeks. */
export function seasonWeights(day: number, out: Record<Season, number>): Record<Season, number> {
  const s = smooth(SEASON_TURN.spring[0], SEASON_TURN.spring[1], day);
  const u = smooth(SEASON_TURN.summer[0], SEASON_TURN.summer[1], day);
  const a = smooth(SEASON_TURN.autumn[0], SEASON_TURN.autumn[1], day);
  const w = smooth(SEASON_TURN.winter[0], SEASON_TURN.winter[1], day);
  out.spring = s - u;
  out.summer = u - a;
  out.autumn = a - w;
  out.winter = 1 - s + w;
  return out;
}

const NAMES = ['winter', 'spring', 'summer', 'autumn'] as const;
const LOOKS = NAMES.map((n) => ({
  ...SEASON_LOOK[n],
  zenithRgb: linear(SEASON_LOOK[n].zenith),
  hazeRgb: linear(SEASON_LOOK[n].haze),
}));
const COOL_SUN = linear(MORNING.sun);
const COOL_GLOW = linear(MORNING.glow);
const weights: Record<Season, number> = { winter: 0, spring: 0, summer: 0, autumn: 0 };

export function lightState(): LightState {
  const s = { mist: 0, saturation: 1, contrast: 0, morning: 0 } as LightState;
  for (const c of COLOURS) s[c] = [0, 0, 0];
  for (const n of NUMBERS) s[n] = 0;
  return s;
}

/** Fill `s` for a sun `el` degrees high at azimuth `az` (from north, clockwise) on a day of the year. */
export function lightAt(el: number, az: number, day: number, s: LightState): LightState {
  sample(el);
  for (let c = 0; c < COLOURS.length; c++)
    for (let k = 0; k < 3; k++) s[COLOURS[c]!][k] = Math.max(buf[3 * c + k]!, 0);
  for (let n = 0; n < NUMBERS.length; n++) s[NUMBERS[n]!] = Math.max(buf[3 * COLOURS.length + n]!, 0);

  // morning or evening: turns over while the sun is near south (high) or north (deep night), where the
  // two look the same
  const am = smooth(-0.35, 0.35, Math.sin((az * Math.PI) / 180));
  s.morning = am;
  const low = 1 - smooth(8, 22, el);
  const cool = am * MORNING.cool * low;
  const by = (f: number): number => 1 + (f - 1) * am * low;
  const m = MORNING.mist;
  const mist = am * m.density * smooth(m.el - m.span, m.el, el) * (1 - smooth(m.el, m.el + m.span, el));

  seasonWeights(day, weights);
  let [sunI, skyI, air, airE, grade, sat, con, mistF] = [0, 0, 0, 0, 0, 0, 0, 0];
  const day01 = smooth(-14, 0, el); // the season tints daylight, not the night
  const dim = Math.min(1, luma(s.glow) / luma(COOL_GLOW));
  for (let k = 0; k < 3; k++) {
    let [sun, sky, zen, hor, glow] = [0, 0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const w = weights[NAMES[i]!];
      const L = LOOKS[i]!;
      sun += w * L.sun[k]!;
      sky += w * L.sky[k]!;
      // a low sun paints the sky itself: the season's sky colour gives way to it
      const full = day01 * (1 - 0.65 * low);
      zen += w * (s.zenith[k]! + (L.zenithRgb[k]! - s.zenith[k]!) * L.zenithMix * full);
      hor += w * (s.horizon[k]! + (L.hazeRgb[k]! - s.horizon[k]!) * L.hazeMix * full);
      glow += w * (s.glow[k]! + (L.hazeRgb[k]! - s.glow[k]!) * L.hazeMix * day01 * (1 - low));
    }
    s.sun[k] = (s.sun[k]! + (COOL_SUN[k]! - s.sun[k]!) * cool) * sun;
    s.sky[k] = s.sky[k]! * (1 + (sky - 1) * day01);
    s.zenith[k] = zen;
    s.horizon[k] = hor;
    s.glow[k] = glow + (COOL_GLOW[k]! * dim - glow) * cool;
  }
  for (let i = 0; i < 4; i++) {
    const w = weights[NAMES[i]!];
    const L = LOOKS[i]!;
    sunI += w * L.sunI;
    skyI += w * L.skyI;
    air += w * L.air;
    airE += w * L.airEvening;
    grade += w * L.grade;
    sat += w * L.saturation;
    con += w * L.contrast;
    mistF += w * L.mist;
  }
  s.sunI *= sunI;
  s.skyI *= 1 + (skyI - 1) * day01;
  s.air *= air * (1 + (airE - 1) * (1 - am) * low) * by(MORNING.air);
  s.grade *= grade * by(MORNING.grade);
  s.bloom *= by(MORNING.bloom);
  s.halo *= by(MORNING.halo);
  s.saturation = 1 + (sat - 1) * day01;
  s.contrast = con * day01;
  s.mist = mist * mistF;
  return s;
}

function luma(c: Rgb): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
