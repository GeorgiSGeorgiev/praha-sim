// Who takes part in a street event (M9 parts 13 and 14): for each kind of event what person i wears and carries, and
// what goes in a parade besides people. Steady by index. All of it is stylised; numbers are made up.
import type { StreetTheme } from '../../core/street-events';
import { ACC_BACKPACK, ACC_CAMERA, ACC_CAP, ACC_HAT, ACC_HELMET } from '../agents/person-shape';
import { COAT, DRESS, GOWN, TIGHTS } from '../agents/wardrobe';
import { POSE } from '../fx/crowd-props';
import { hash } from '../fx/crowd-util';

export const HEX = [
  0xf1efe8, 0x1b1c20, 0xd9a92c, 0x6b4a30, 0xb3221c, 0x23345c, 0x2a7a46, 0x7a2f92, 0xe9679f, 0xf08a1c,
  0x5d6f86, 0x8a7a5c, 0x34465e, 0x7a2f2b, 0x4c5a3c, 0xb9b2a2, 0xf4d21f, 0x22a6c1, 0x3a3c42, 0xc7a06a,
  0x1d2a44, 0x5b1020, 0xc07a22, 0x5a6470, 0x7a1f1c, 0x2f8f88, 0x6a1730, 0x5a3a22, 0x9a9a9a, 0x4a4a4a,
  0xb9a27c, 0xe9b7a0,
];
const [CREAM, BLACK, GOLD, BROWN, RED, BLUE, GREEN, VIOLET, PINK, ORANGE] = HEX.map((_, k) => k) as number[];
const NAVY = 20;
const WINE = 21;
const EVERYDAY = [10, 11, 12, 13, 14, 15, 18, 5];
const BRIGHT = [4, 6, 7, 8, 9, 16, 17, 0];
const MUTED = [1, 3, 5, 18, 12, 21];

/** How a thing is held: not at all, before the chest, in the raised hand. */
export const HOLD = { none: 0, chest: 1, up: 2 } as const;
/** What the crowd of a protest holds up (crowd-shapes.ts). */
export const RAISE = { none: 0, sign: 1, flag: 2, horn: 3 } as const;

export interface Dress {
  /** Height against a grown-up's. */
  size: number;
  top: number;
  legs: number;
  acc: number;
  hold: number;
  /** Pose while standing. */
  pose: number;
  raise: number;
  /** A role's; else as it comes. */
  woman?: boolean;
  /** … and how the hair is worn (agents/wardrobe.ts LONG_HAIR, TIED_HAIR; 0 short). */
  hair?: number;
  /** Everyday clothes: skirts, dresses and coats by the season (agents/wardrobe.ts). */
  free?: boolean;
  /** Pieces worn or carried: name, colour, mask. */
  worn: [string, number, number][];
}

const pick = (a: readonly number[], i: number, k: number): number => a[Math.floor(hash(i, k) * a.length)]!;

export const plain = (i: number, tops: readonly number[] = EVERYDAY): Dress => ({
  size: 0.95 + 0.1 * hash(i, 31),
  top: pick(tops, i, 32),
  legs: pick([1, 5, 12, 18, 3], i, 33),
  acc: 0,
  hold: HOLD.none,
  pose: POSE.stand,
  raise: RAISE.none,
  worn: [],
  free: true,
});

const child = (d: Dress): Dress => ({ ...d, size: 0.68 });
/** In colour `top` and clothes `bits` (a gown to the ground, a coat, a tunic over hose), not in everyday ones. */
export const clad = (d: Dress, top: number, bits: number = GOWN, legs = BLACK!): Dress => ({
  ...d,
  top,
  legs,
  acc: d.acc | bits | TIGHTS,
  free: false,
});
const TUNIC = DRESS;
export const wear = (d: Dress, ...worn: [string, number, number][]): Dress => ({
  ...d,
  worn: [...d.worn, ...worn],
});
export const hold = (d: Dress, how: number, piece: string, color = CREAM!, mask = 0): Dress => ({
  ...wear(d, [piece, color, mask]),
  hold: how,
});

function protester(i: number): Dress {
  const d = plain(i);
  const r = hash(i, 41);
  if (r < 0.03) return { ...d, raise: RAISE.horn, pose: POSE.photo };
  if (r < 0.16) return { ...d, raise: RAISE.sign, hold: HOLD.up };
  if (r < 0.3) return { ...d, raise: RAISE.flag, hold: HOLD.up };
  return { ...d, pose: r < 0.6 ? POSE.cheer : r < 0.67 ? POSE.photo : POSE.stand };
}

/** Somebody on the way to a match: most in the club's colours, a few with a flag of them (no emblem). */
function fan(i: number, top: number, club: number): Dress {
  const d = plain(i);
  const r = hash(i, 42);
  if (r > 0.65) return hash(i, 44) < 0.3 ? child(d) : d;
  const f = { ...d, top, free: false, pose: hash(i, 46) < 0.3 ? POSE.cheer : POSE.stand };
  return r < 0.06 ? hold(f, HOLD.up, 'banner', club) : f;
}

const LOOKS: Record<StreetTheme, (i: number) => Dress> = {
  space(i) {
    const d = plain(i);
    if (i < 4) {
      // the dark ones lead
      const dark = wear(
        { ...d, free: false, top: BLACK!, legs: BLACK! },
        ['armour', BLACK!, 0],
        ['cape', BLACK!, 0],
      );
      return i === 1 || i === 2 ? hold(dark, HOLD.chest, 'blade', 0, 4) : dark;
    }
    if (i < 44) return wear({ ...d, free: false, size: 1, top: CREAM!, legs: CREAM! }, ['armour', CREAM!, 0]);
    const r = hash(i, 42);
    if (r < 0.5)
      return hold(
        wear(
          clad(d, pick([3, 15, 19, 11], i, 43), r < 0.3 ? GOWN : COAT, 27),
          ...(r < 0.25 ? [['hood', 3, 0] as [string, number, number]] : []),
        ),
        HOLD.chest,
        'blade',
        0,
        r < 0.1 ? 4 : r < 0.32 ? 1 : 2,
      );
    if (r < 0.62) return wear({ ...d, free: false, top: GOLD!, legs: GOLD! }, ['armour', GOLD!, 0]);
    if (r < 0.75) return wear({ ...d, legs: 18 }, ['armour', 14, 0], ['cape', 14, 0]);
    return { ...child(d), top: pick(BRIGHT, i, 44) };
  },
  pride(i) {
    const d = { ...plain(i, BRIGHT), pose: POSE.cheer };
    const r = hash(i, 42);
    if (r < 0.2) return hold(d, HOLD.up, 'rainbow');
    if (r < 0.3) return hold(d, HOLD.up, 'balloon', pick(BRIGHT, i, 43));
    if (r < 0.36) return wear(d, ['wings', 0, 0]);
    if (r < 0.44) return wear(d, ['cape', pick(BRIGHT, i, 43), 0]);
    return d;
  },
  mikulas(i) {
    const d = plain(i);
    // threes: the saint, an angel, a devil (or two); families with children between them
    const k = i % 13;
    if (i < 170 && k === 0)
      return hold(
        wear(
          { ...clad(d, CREAM!), size: 1.04, woman: false },
          ['cape', i % 2 ? GOLD! : WINE, 0],
          ['mitre', 0, 0],
          ['beard', 0, 0],
        ),
        HOLD.chest,
        'crozier',
      );
    if (i < 170 && k === 1)
      return hold(
        wear({ ...clad(d, CREAM!), woman: hash(i, 47) < 0.8 }, ['wings', 0, 0]),
        HOLD.chest,
        'candle',
      );
    if (i < 170 && (k === 2 || (k === 3 && i % 2)))
      return {
        ...wear({ ...clad(d, i % 2 ? BLACK! : BROWN!, COAT), woman: false }, ['horns', 0, 0], ['sack', 0, 0]),
        pose: POSE.cheer,
      };
    return hash(i, 42) < 0.45 ? child({ ...d, top: pick(BRIGHT, i, 43) }) : d;
  },
  kings(i) {
    const d = plain(i);
    if (i === 1 || i === 2) return hold(clad(d, CREAM!), HOLD.up, 'star');
    if (i < 16) return wear(clad(d, pick([4, 5, 2], i, 43), TUNIC), ['drum', RED!, 0]);
    if (hash(i, 42) < 0.35)
      return hold(
        clad(d, pick([19, 11, 15, 5], i, 43), i % 2 ? GOWN : COAT, BROWN!),
        HOLD.up,
        'lantern',
        0,
        1,
      );
    return hash(i, 42) < 0.6 ? wear(child(d), ['crown', 0, 0]) : d;
  },
  masks(i) {
    const d = plain(i, BRIGHT);
    if (i < 12) return wear(d, ['drum', pick(BRIGHT, i, 43), 0], ['cone', pick(BRIGHT, i, 44), 0]);
    const r = hash(i, 42);
    if (r < 0.3)
      return wear(clad(d, i % 2 ? BROWN! : 11, COAT, BROWN!), ['mask', pick([3, 11, 18, 0], i, 43), 0]);
    if (r < 0.55) return wear(d, ['cone', pick(BRIGHT, i, 43), 0], ['cape', pick(BRIGHT, i, 44), 0]);
    if (r < 0.65) return wear(clad(d, 1, TUNIC), ['horns', 0, 0]);
    return d;
  },
  witches(i) {
    const d = plain(i, MUTED);
    if (hash(i, 42) > 0.6) return hash(i, 43) < 0.4 ? child(d) : d;
    const w = wear(
      { ...clad(d, pick([1, 7, 18, 3], i, 44), [GOWN, TUNIC, COAT][i % 3], 1), woman: hash(i, 47) < 0.8 },
      ['cone', BLACK!, 0],
      ['brim', BLACK!, 0],
    );
    return hash(i, 45) < 0.7 ? hold(w, HOLD.chest, 'broom') : w;
  },
  baroque(i) {
    const d = plain(i, MUTED);
    if (i < 12 || i % 24 < 2)
      return hold(clad(d, i % 2 ? WINE : CREAM!, TUNIC), HOLD.up, 'banner', i % 2 ? RED! : BLUE!);
    if (hash(i, 42) < 0.45) {
      const c = pick([21, 5, 6, 2], i, 43);
      if (hash(i, 47) < 0.4) return { ...clad(d, c), woman: true };
      return { ...wear(clad(d, c, COAT, CREAM!), ['tricorn', BLACK!, 0]), woman: false };
    }
    return hash(i, 44) < 0.35 ? hold(d, HOLD.up, 'lantern', 0, 1) : d;
  },
  martin(i) {
    const d = plain(i);
    const r = hash(i, 42);
    if (r < 0.55) return hold(child({ ...d, top: pick(BRIGHT, i, 43) }), HOLD.up, 'lantern', 0, 1 << (i % 4));
    return d;
  },
  lanterns(i) {
    const d = plain(i);
    return hash(i, 42) < 0.6
      ? hold(hash(i, 44) < 0.5 ? child(d) : d, HOLD.up, 'lantern', 0, 1 << (i % 4))
      : d;
  },
  candles(i) {
    return hash(i, 42) < 0.62 ? hold(plain(i), HOLD.chest, 'candle') : plain(i);
  },
  couples(i) {
    const d = plain(i, BRIGHT);
    return hash(i, 42) < 0.3 ? hold(d, HOLD.chest, 'branch') : d;
  },
  party(i) {
    const d = plain(i, hash(i, 45) < 0.4 ? BRIGHT : EVERYDAY);
    const r = hash(i, 42);
    if (r < 0.12) return hold(child(d), HOLD.up, 'balloon', pick(BRIGHT, i, 43));
    return r < 0.25 ? child(d) : d;
  },
  remembrance(i) {
    const d = plain(i, MUTED);
    return hash(i, 42) < 0.12 ? hold(d, HOLD.chest, 'branch') : d;
  },
  fansRed: (i) => fan(i, i % 2 ? RED! : CREAM!, RED!),
  fansGreen: (i) => fan(i, i % 2 ? GREEN! : CREAM!, GREEN!),
  // ---- the actors of a film scene
  fog(i) {
    return clad(plain(i), pick([18, 12, 11], i, 43), COAT);
  },
  gala(i) {
    const d = plain(i, [1]);
    return i % 3 === 1
      ? { ...clad(d, pick([21, 7, 6, 2], i, 43)), woman: true }
      : { ...d, free: false, woman: false, legs: BLACK! };
  },
  cold(i) {
    return wear(plain(i, [4, 12, 14, 9]), ['hood', pick([4, 12, 14], i, 43), 0]);
  },
  stunt(i) {
    return { ...plain(i, [1, 18]), free: false, legs: BLACK!, acc: i % 2 ? ACC_HELMET : 0 };
  },
  duel(i) {
    return { ...plain(i, [1, 21, 18]), free: false, legs: BLACK! };
  },
  neon(i) {
    return wear(
      clad(plain(i), pick([1, 3, 18, 7], i, 43), COAT),
      ...(i % 2 ? [['hood', 1, 0] as [string, number, number]] : []),
    );
  },
};

/** What person i of an event wears; without a theme: at a protest. */
export const dress = (theme: StreetTheme | undefined, i: number): Dress =>
  theme ? LOOKS[theme](i) : protester(i);

/** Someone who looks on; `far`: with a camera or a rucksack. */
export function onlooker(i: number): Dress {
  const r = hash(i, 46);
  return {
    ...plain(i),
    pose: r < 0.45 ? POSE.photo : POSE.stand,
    acc: r > 0.8 ? ACC_BACKPACK : r < 0.12 ? ACC_CAMERA : r > 0.7 ? ACC_HAT : 0,
  };
}

/** One of the crew: dark, practical. */
export const crewman = (i: number, films: boolean): Dress => ({
  ...plain(i, [1, 18, 12]),
  legs: BLACK!,
  acc: hash(i, 46) < 0.3 ? ACC_HAT : 0,
  free: false,
  pose: films ? POSE.photo : POSE.stand,
});

export const officer = (i: number): Dress => ({
  ...plain(i),
  free: false,
  top: NAVY,
  legs: NAVY,
  acc: ACC_CAP,
});

/** Something in a column besides people: at which row, how many rows it takes, piece, colour, who rides. */
export interface Item {
  row: number;
  rows: number;
  piece: string;
  /** −1 – 1 across; people keep the other lanes then. */
  lane: number | null;
  color: number;
  rider?: Dress;
}

const king = (i: number): Dress =>
  wear(
    { ...clad(plain(i), [WINE, GOLD!, BLUE!][i]!), woman: false },
    ['cape', [RED!, VIOLET!, GREEN!][i]!, 0],
    ['crown', 0, 0],
  );

export function items(theme: StreetTheme | undefined, rows: number): Item[] {
  const out: Item[] = [];
  const add = (
    row: number,
    n: number,
    piece: string,
    color = 0,
    lane: number | null = null,
    rider?: Dress,
  ): void => {
    if (row + n < rows) out.push({ row, rows: n, piece, color, lane, rider });
  };
  if (!theme) add(0, 1, 'streamer', RED!, 0);
  if (theme === 'pride') {
    add(2, 6, 'longflag', 0, 0);
    for (let r = 12, k = 0; r < rows; r += 22, k++) add(r, 6, 'float', [8, 17, 16, 7][k % 4]!);
  }
  if (theme === 'kings') for (let k = 0; k < 3; k++) add(7 + 4 * k, 3, 'camel', 0, null, king(k));
  if (theme === 'martin') add(1, 3, 'horse', 0, null, wear(plain(3), ['cape', RED!, 0], ['armour', 15, 0]));
  if (theme === 'space')
    for (let r = 13; r < rows; r += 9) add(r, 1, 'droid', [5, 4, 9][r % 3]!, r % 2 ? 1 : -1);
  if (theme === 'masks')
    add(5, 3, 'horse', 0, null, wear(plain(9), ['cone', PINK!, 0], ['cape', ORANGE!, 0]));
  return out;
}
