// Weather over the light of the hour: takes the LightState of a clear sky (light-state.ts) and bends it for
// clouds, rain, snowfall, fog and lightning. No three.js, no allocation; clear weather changes nothing.
import type { LightState, Rgb } from './light-state';
import type { Air } from '../core/weather-climate';
import { SKY_WEATHER as W } from './weather-config';

const luma = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const mixTo = (c: Rgb, r: number, g: number, b: number, k: number): void => {
  c[0] += (r - c[0]) * k;
  c[1] += (g - c[1]) * k;
  c[2] += (b - c[2]) * k;
};

/** `flash` 0 – 1: lightning right now. */
export function weatherLight(s: LightState, a: Air, flash = 0): void {
  const over = smooth(W.overcast[0], W.overcast[1], a.cloud);
  const fog = a.fog;
  const heavy = Math.min(1, Math.max(a.rain / 12, a.thunder, 0.35 * a.snow));
  const grey = Math.max(over, fog);
  if (grey <= 0 && a.rain <= 0 && a.snow <= 0) return;
  s.sunI *= (1 - W.sunLost * over) * (1 - W.sunLostFog * fog);
  s.skyI *= 1 + W.skyGain * grey - W.skyDark * heavy;
  s.fillI += W.fill * grey * Math.min(1, s.skyI);
  const lit = luma(s.sky);
  mixTo(s.sky, lit, lit, lit * 1.03, 0.65 * grey);
  // the cloud deck: as bright as the clear horizon was, darker the more falls from it
  const deck = Math.max(luma(s.horizon), 0.5 * luma(s.glow)) * (W.deck + (W.deckStorm - W.deck) * heavy);
  const r = deck * W.deckTint[0];
  const g = deck * W.deckTint[1];
  const b = deck * W.deckTint[2];
  mixTo(s.zenith, r * 0.86, g * 0.86, b * 0.9, 0.94 * grey);
  mixTo(s.horizon, r * 1.1, g * 1.1, b * 1.1, 0.92 * grey);
  mixTo(s.glow, r * 1.16, g * 1.15, b * 1.12, 0.9 * grey);
  s.halo *= 1 - 0.96 * grey;
  s.saturation -= W.saturation * grey;
  s.grade *= 1 - W.grade * grey;
  s.bloom *= 1 - W.grade * grey;
  s.exposure *= 1 + W.exposure * grey;
  s.air = 1 / (1 / s.air + W.rainHaze * a.rain ** 0.6 + W.snowHaze * a.snow + W.fogHaze * fog * fog);
  s.mist += W.fogMist * fog;
  s.lamps = Math.max(s.lamps, W.lampsStorm * a.thunder, W.lampsFog * fog, W.lampsSnow * a.snow);
  if (flash > 0) {
    s.skyI += W.flash * flash;
    mixTo(s.zenith, 0.75, 0.8, 1, 0.6 * flash);
    mixTo(s.horizon, 0.8, 0.84, 1, 0.45 * flash);
  }
}
