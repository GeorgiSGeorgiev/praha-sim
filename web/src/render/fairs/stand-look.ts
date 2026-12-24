// What the stands of each kind of fair look like: roof colours and what lies on the counters (estimates,
// data/curated/seasonal.*.yaml). Split out of layer.ts.
import type { Fair } from '../../core/fairs';
import { LIGHTS_OFF } from '../agents/batch';
import { palette } from '../agents/ped-look';
import { hash } from '../fx/crowd-util';
import { PART } from './shapes';

/** Roof and canopy colours by kind (seasonal.*.yaml, estimates). */
export const ROOFS: Record<string, Float32Array> = {
  xmas: palette([0x9e2b25, 0x9e2b25, 0x7f2a24, 0x2f5d3a]),
  green: palette([0x2f5d3a, 0x2f5d3a, 0x3c6b45, 0x9e2b25]),
  easter: palette([0xb9a4d6, 0xe9a66b, 0xd99aa5, 0xe8b7c4]),
  market: palette([0x3f7f4a, 0xb23a30, 0x3f7f4a, 0x2f5f8f]),
  beer: palette([0xe3a72b, 0xe3a72b, 0xf1ede2, 0x2f6a45]),
  wine: palette([0x7a2a3f, 0x7a2a3f, 0xf1ede2, 0x5f7f3f]),
  rose: palette([0xe2a0b0, 0xf3dfe2, 0xd57f97, 0xf1ede2]),
  food: palette([0xd9534f, 0xf0a04b, 0xf1ede2, 0x3f8f8a]),
  garden: palette([0x3f6f4a, 0x3f6f4a, 0x5a4a2f, 0xb2452f]),
  circus: palette([0xb2322b, 0x2f5fa0, 0xd8a13a, 0x3f7f52]),
  carp: palette([0x2f6fa0, 0x2f6fa0, 0x2f6fa0, 0x2f6fa0]),
};
const GREEN = new Set(['event-xmas-market-namesti-miru', 'event-xmas-market-kampa']);
const ROSE = 'seasonal-wine-ruzovy-maj';
/** Festivals in pointed tents; a farmers' market has striped awnings, a beer garden plain tents. */
export const FESTIVE = new Set(['beer', 'wine', 'food', 'circus']);

export const roofsOf = (f: Fair): Float32Array =>
  ROOFS[GREEN.has(f.id) ? 'green' : f.id === ROSE ? 'rose' : f.kind] ?? ROOFS.market!;

/** Which optional parts a stand shows. */
export function partsOf(f: Fair, k: number, open: boolean): number {
  if (!open) return PART.shut | LIGHTS_OFF;
  const r = hash(k, f.stalls!.length);
  const what =
    f.kind === 'market'
      ? r < 0.7
        ? PART.produce
        : PART.goods
      : f.kind === 'beer' || f.kind === 'garden'
        ? r < 0.72
          ? PART.taps
          : PART.sweets
        : f.kind === 'wine'
          ? r < 0.6
            ? PART.bottles
            : PART.sweets
          : f.kind === 'food' || f.kind === 'circus'
            ? r < 0.7
              ? PART.sweets
              : PART.taps
            : r < 0.45
              ? PART.sweets
              : PART.goods;
  const sign = f.kind === 'beer' ? PART.beer : f.kind === 'wine' ? PART.wine : 0;
  return PART.open | what | (r < 0.75 ? sign : 0);
}
