// What the light and the weather of the moment make of the clouds, the moon and the stars: fills the numbers of
// render/gradient-sky.ts. Colours are as seen on screen, `e` (1 / exposure) takes the exposure out again.
import { moonAt } from '../core/sun';
import type { Air } from '../core/weather-climate';
import type { GradientSky } from './gradient-sky';
import type { LightState } from './light-state';

/** The clouds go this many times faster than the wind on the ground: it blows harder up there, and a day is short. */
const DRIFT = 5;
const DRIFT_LEAST = 12;
/** A turn of the stars (ms). */
const SKY_TURN_MS = 86_164_091;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

let last = NaN;
let moonTime = NaN;
let moon: ReturnType<typeof moonAt> | null = null;

export function skyLook(
  sky: GradientSky,
  L: LightState,
  a: Air | null,
  el: number,
  epochMs: number,
  seconds: number,
  flash: number,
): void {
  const S = sky.look;
  const e = 1 / L.exposure;
  const cloud = a?.cloud ?? 0;
  const closed = smooth(0.72, 1, Math.max(cloud, a?.fog ?? 0));
  const heavy = a ? Math.min(1, Math.max(a.rain / 12, a.thunder, 0.35 * a.snow)) : 0;
  const dt = seconds - last;
  if (dt > 0 && dt < 0.5)
    S.drift.x = (S.drift.x - Math.max(DRIFT_LEAST, DRIFT * (a?.wind ?? 3)) * dt) % 550_000;
  last = seconds;

  // the sun lights the clouds from below a little after it has set
  const up = smooth(-4, 2, el);
  const warm = 1 - smooth(0, 14, el);
  const k = up * (0.66 - 0.2 * warm) * (1 - 0.95 * closed) * e;
  const glow = L.glow;
  S.sun.set(
    (L.sun[0] * (1 - 0.35 * warm) + glow[0] * 0.35 * warm) * k,
    (L.sun[1] * (1 - 0.35 * warm) + glow[1] * 0.35 * warm) * k,
    (L.sun[2] * (1 - 0.35 * warm) + glow[2] * 0.35 * warm) * k,
    closed,
  );
  // their feet: the light of the sky and the ground; at night the warm lamps of the city
  const n = 0.055 * L.lamps * (0.4 + 0.6 * smooth(-4, -12, el));
  const c = (i: 0 | 1 | 2): number => 0.42 * L.zenith[i] + 0.58 * L.horizon[i];
  const grey = 0.2126 * c(0) + 0.7152 * c(1) + 0.0722 * c(2);
  const f = (i: 0 | 1 | 2): number => 0.45 * c(i) + 0.55 * grey;
  S.foot.set((f(0) + n) * e, (f(1) + 0.74 * n) * e, (f(2) + 0.56 * n) * e, heavy);

  // (the moon goes half a degree an hour among the stars: worked out every 20 game seconds)
  if (!(Math.abs(epochMs - moonTime) < 20_000)) {
    moonTime = epochMs;
    moon = moonAt(new Date(epochMs));
  }
  const night = smooth(-2, -11, el);
  const m = moon!;
  S.moon.set(
    m.dir[0],
    m.dir[1],
    m.dir[2],
    m.altitudeDeg > -1 ? (0.32 + 0.6 * night) * smooth(-1, 4, m.altitudeDeg) * e : 0,
  );
  const turn = ((epochMs % SKY_TURN_MS) / SKY_TURN_MS) * 2 * Math.PI;
  // a rainbow: rain, the sun out and lower than 42 degrees
  const sunOut = smooth(0.4, 1.6, L.sunI) * smooth(1, 6, el) * (1 - smooth(34, 41, el));
  const bow = a ? smooth(0.1, 0.8, a.rain) * sunOut * e : 0;
  S.night.set(0.8 * smooth(-7, -14, el) * (1 - closed) * e, Math.cos(turn), Math.sin(turn), bow);
  S.strike.w = flash * e;
}
