// How people's skin and hair vary (M9 part 12). A person's id decides, so they keep their look; the picture and the cards
// use the same rule. Nothing hangs on it: no place, job, mood or behaviour. No statistic in Czechia counts skin colour, so
// all shares here are estimates that only make the crowd as varied as the real one (data/curated/world_people.W1.yaml).

/** Six tones, light to dark. */
export const TONES = 6;
/** Share of each tone among visitors, and among the people of the city (from the countries' shares, tests/unit/skin.test.ts). */
export const VISITOR_TONES = [0.3364, 0.3647, 0.1651, 0.0589, 0.046, 0.0289] as const;
export const CITY_TONES = [0.4517, 0.462, 0.0318, 0.0213, 0.0169, 0.0163] as const;

/** An even number in [0, 1) out of an id. */
function even(id: number, salt: number): number {
  let h = Math.imul(id ^ salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Whether the person with this id is a woman: the picture, the name on the card and the clothes use the same rule. */
export const womanOf = (id: number): boolean => even(id, 0x3d07) < 0.5;

/** The tone of the person with this id. */
export function toneOf(id: number, visitor: boolean): number {
  const T = visitor ? VISITOR_TONES : CITY_TONES;
  let r = even(id, 0x5c1d);
  for (let t = 0; t < TONES - 1; t++) if ((r -= T[t]!) < 0) return t;
  return TONES - 1;
}

/** Skin and hair together: 16 looks, [skin, hair] as sRGB. The last of each tone but the darkest is grey-haired. */
export const LOOKS: readonly (readonly [number, number])[] = [
  [0xe3b99c, 0xb08d57],
  [0xe3b99c, 0x6b4a2f],
  [0xe3b99c, 0x3a2a20],
  [0xe3b99c, 0xb9b6b0],
  [0xc9977c, 0x4a3222],
  [0xc9977c, 0x2c211b],
  [0xc9977c, 0x7a4a2c],
  [0xc9977c, 0xb9b6b0],
  [0xb07f5e, 0x2c211b],
  [0xb07f5e, 0x171413],
  [0xb07f5e, 0xa8a5a0],
  [0x8f5f41, 0x171413],
  [0x8f5f41, 0x9d9a96],
  [0x6b432d, 0x141211],
  [0x6b432d, 0x8f8c88],
  [0x4a2e21, 0x121010],
];
/** First look of each tone. */
const FIRST = [0, 4, 8, 11, 13, 15, 16] as const;

/** The look (index of LOOKS) of the person with this id; `old`: more of them are grey. */
export function lookOf(id: number, visitor: boolean, old = false): number {
  const t = toneOf(id, visitor);
  const n = FIRST[t + 1]! - FIRST[t]!;
  const r = even(id, 0x77a1);
  if (n === 1) return FIRST[t]!;
  if (r < (old ? 0.8 : 0.08)) return FIRST[t]! + n - 1;
  return FIRST[t]! + Math.floor(even(id, 0x1b3f) * (n - 1));
}
