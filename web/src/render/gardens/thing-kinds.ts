// What stands in a garden, numbered as in the pipeline (gardens/things.py).
export const THING = {
  table: 0, parasol: 1, bench: 2, line: 3, compost: 4, butt: 5, bins: 6, letterbox: 7, swing: 8, trampoline: 9,
  sandpit: 10, greenhouse: 11, grill: 12, woodpile: 13, shrub: 14, flowers: 15, rose: 16, car: 17, kennel: 18,
  bikes: 19, carpet: 20, meter: 21, climber: 23,
  // (never in the data: growth.ts lets them grow)
  weed: 40,
} as const; // prettier-ignore
