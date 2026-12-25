// The map views that colour every house with residents by what the simulation knows of it (sim/mood/):
// happiness, public transport, green. A smooth ramp of colours, so a value that moves blends over. The UI
// fills HOME_SHADE while such a view is on (ui/homeLens.ts).
import type { I18nKey } from '../i18n';

export type HomeView = 'happiness' | 'reach' | 'green';

/** Red over pale yellow to blue: tells apart also without red and green. Blue is the better end everywhere. */
const RAMP = ['#c5281c', '#f2993a', '#f6efb0', '#8ccbe8', '#3b86d1'] as const;
export const HOME_NONE = '#bdbdbd';
const STEPS = 100;

export interface Ramp {
  /** Measured values at the five colours of RAMP, worst first. */
  stops: readonly [number, number, number, number, number];
  labels: readonly I18nKey[];
}

export const HOME_RAMPS: Record<HomeView, Ramp> = {
  happiness: { stops: [40, 48, 56, 64, 72], labels: labels('happiness') },
  reach: { stops: [20, 12, 7, 4, 2], labels: labels('reach') },
  green: { stops: [1000, 600, 300, 150, 50], labels: labels('green') },
};

function labels(v: HomeView): I18nKey[] {
  return [0, 1, 2, 3, 4].map((i) => `legend.${v}${i}` as I18nKey);
}

/** Building id → palette index (1 … STEPS + 1); none: nobody lives there. */
export const HOME_SHADE = new Map<number, number>();

/** Palette index of a value: its place along the ramp, or 0 for none. */
export function shadeOf(view: HomeView, v: number): number {
  if (Number.isNaN(v)) return 0;
  const s = HOME_RAMPS[view].stops;
  const up = s[4] > s[0];
  if (up ? v <= s[0] : v >= s[0]) return 1;
  for (let i = 1; i < 5; i++)
    if (up ? v <= s[i]! : v >= s[i]!)
      return 1 + Math.round(((i - 1 + (v - s[i - 1]!) / (s[i]! - s[i - 1]!)) / 4) * STEPS);
  return STEPS + 1;
}

const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

export const HOME_PALETTE: Record<number, string> = { 0: HOME_NONE };
for (let k = 0; k <= STEPS; k++) {
  const f = (k / STEPS) * 4;
  const i = Math.min(3, Math.floor(f));
  const [a, b] = [rgb(RAMP[i]!), rgb(RAMP[i + 1]!)];
  HOME_PALETTE[k + 1] =
    '#' +
    a
      .map((c, j) =>
        Math.round(c + (b[j]! - c) * (f - i))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
}

export function homeLegend(view: HomeView): { color: string; label: I18nKey }[] {
  const own = HOME_RAMPS[view].labels.map((label, i) => ({ color: RAMP[i]!, label }));
  return [...own.reverse(), { color: HOME_NONE, label: 'legend.nobodyLives' }];
}
