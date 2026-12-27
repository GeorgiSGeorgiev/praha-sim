// Where an invented person comes from (M9 part 12): visitors by the published shares of guests, people of the city by
// those of its population. It fits how the person is drawn (core/skin.ts), loosely: every look occurs with every name.
import { toneOf, TONES } from '../../core/skin';
import type { World } from './model';

export type Country = World['countries'][number];

/** Share of tone t among people with the given range. */
function toneShare(range: readonly [number, number], t: number, elsewhere: number): number {
  const n = range[1] - range[0] + 1;
  return (t >= range[0] && t <= range[1] ? 1 : elsewhere) / (n + (TONES - n) * elsewhere);
}

/** The tones' shares, from the countries' (skin.ts has them as numbers: a test keeps both equal). */
export function tonesOf(w: World, visitors: boolean): number[] {
  const all = w.countries.reduce((s, c) => s + (visitors ? c.visits : c.lives), visitors ? 0 : w.home.share);
  return Array.from({ length: TONES }, (_, t) => {
    let s = visitors ? 0 : w.home.share * toneShare(w.home.tones, t, w.elsewhere);
    for (const c of w.countries) s += (visitors ? c.visits : c.lives) * toneShare(c.tones, t, w.elsewhere);
    return s / all;
  });
}

/** The country of person `id`, for r in [0, 1); null: a name from here. */
export function originOf(w: World, id: number, visitor: boolean, r: number): Country | null {
  const t = toneOf(id, visitor);
  const at = (c: Country): number => (visitor ? c.visits : c.lives) * toneShare(c.tones, t, w.elsewhere);
  const home = visitor ? 0 : w.home.share * toneShare(w.home.tones, t, w.elsewhere);
  let left = r * w.countries.reduce((s, c) => s + at(c), home) - home;
  if (left < 0) return null;
  for (const c of w.countries) if ((left -= at(c)) < 0) return c;
  return null;
}
