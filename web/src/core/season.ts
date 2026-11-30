// Seasons (meteorological: Dec–Feb winter, Mar–May spring, Jun–Aug summer, Sep–Nov autumn) from
// the game's Prague date. Picking a season moves the date to a representative day of it, so the sun
// follows; the tree look (and later snow) reads the season from the date.

export const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;
export type Season = (typeof SEASONS)[number];

/** Representative Prague day [month 1–12, day] per season: blossom, high summer, autumn colours. */
export const SEASON_DAY: Record<Season, [number, number]> = {
  winter: [1, 15],
  spring: [4, 20],
  summer: [7, 15],
  autumn: [10, 15],
};

export function seasonOfMonth(month: number): Season {
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}

/** Index used by shaders: 0 winter, 1 spring, 2 summer, 3 autumn. */
export function seasonIndex(s: Season): number {
  return SEASONS.indexOf(s);
}

export function isSeason(s: string | null | undefined): s is Season {
  return (SEASONS as readonly string[]).includes(s ?? '');
}
