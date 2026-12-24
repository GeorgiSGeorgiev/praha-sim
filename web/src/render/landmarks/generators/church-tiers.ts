// The composed walls a church tower or a drum gets when its record says no more.
import type { Landmark, LandmarkPart } from '../types';
import type { Tier } from './tiers';

/** What a church tower or a drum shows when its record says no more: stages between cornices with corner
 * strips, small windows below and a tall louvred opening to the bells on top; a drum has tall windows. */
export function churchTiers(lm: Landmark, p: LandmarkPart, y0: number, body: number, sides: number): Tier[] {
  const lo = y0 - lm.ground;
  const hi = body - 0.55 - lm.ground;
  const h = hi - lo;
  const w = sides === 4 ? Math.min(p.w, p.d) : (Math.PI * (p.drum?.[1] ?? p.w)) / sides;
  const gothic = lm.window === 'lancet';
  if (h < 3 || w < 1.2) return [];
  if (sides > 4) {
    // (one window a side; a many-sided drum stands for a round one)
    const ow = Math.min(0.5 * w, 2.4);
    const oh = Math.min(0.62 * h, 3.4 * ow);
    const shaft = Math.min(0.3, 0.09 * w);
    return [
      {
        from: lo,
        to: hi,
        kind: gothic ? 'lancet' : 'arch',
        w: ow,
        h: oh,
        sill: 0.55 * (h - oh),
        order: 'pilaster',
        shaft,
        cornice: 0.35,
      },
    ];
  }
  const n = Math.min(4, Math.max(1, Math.round(h / 10)));
  const out: Tier[] = [];
  for (let i = 0; i < n; i++) {
    const a = lo + (h * i) / n;
    const b = lo + (h * (i + 1)) / n;
    const top = i === n - 1;
    const sh = b - a;
    const ow = top ? Math.min(0.34 * w, 2.8) : Math.min(0.17 * w, 1.3);
    const oh = Math.min((top ? 0.66 : 0.34) * sh, (gothic ? 3.6 : 3) * ow);
    out.push({
      from: a,
      to: b,
      kind: gothic ? 'lancet' : top ? 'louvre' : 'arch',
      w: ow,
      h: oh,
      sill: 0.5 * (sh - oh),
      order: 'pilaster',
      shaft: Math.min(0.55, 0.075 * w),
      cornice: top ? undefined : 0.3,
    });
  }
  return out;
}
