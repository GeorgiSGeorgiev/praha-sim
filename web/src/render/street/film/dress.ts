// What those in front of the camera wear: after the descriptions of the scenes (data/curated/film_scenes.*.yaml), where
// a source tells it; the rest is plain. Colours are places in looks.ts HEX. No faces, no likeness of anybody.
import {
  ACC_BACKPACK,
  ACC_BAGS,
  ACC_BRIEFCASE,
  ACC_CAP,
  ACC_HAT,
  ACC_HELMET,
} from '../../agents/person-shape';
import { COAT, DRESS, GOWN, LONG_HAIR, SKIRT, TIED_HAIR, TIGHTS } from '../../agents/wardrobe';
import { clad, type Dress, HOLD, hold, plain, wear } from '../looks';

const C = { cream: 0, black: 1, gold: 2, brown: 3, red: 4, navy: 20, wine: 21, sand: 30, ochre: 22, slate: 23, dark: 18, darkred: 24, turquoise: 25, burgundy: 26, fur: 27, pale: 28, grey: 29, olive: 14, rose: 31, blue: 5, violet: 7, orange: 9, sky: 17, pink: 8, yellow: 16, khaki: 11 } as const; // prettier-ignore

const of = (i: number, top: number, legs: number, acc = 0): Dress => ({
  ...plain(i),
  size: 1,
  top,
  legs,
  acc,
  free: false,
});
const coat = (i: number, c: number, legs: number = C.black, acc = 0): Dress =>
  of(i, c, legs, acc | COAT | TIGHTS);
const her = (d: Dress): Dress => ({ ...d, woman: true });
const him = (d: Dress): Dress => ({ ...d, woman: false });
const any = (i: number, a: readonly number[]): number => a[(i * 7 + 3) % a.length]!;

const ROLES: Record<string, (i: number) => Dress> = {
  darkcoat: (i) => him(coat(i, C.dark)),
  tuxblack: (i) => him(wear(of(i, C.black, C.black), ['shirtfront', C.cream, 0], ['bowtie', C.black, 0])),
  // (open shirt, no tie)
  tuxopen: (i) => him(wear(of(i, C.black, C.black), ['shirtfront', C.cream, 0])),
  greycoat: (i) => him(coat(i, C.khaki, C.dark)),
  // rain, light and a coat one can see through
  clearcoat: (i) =>
    wear(of(i, any(i, [C.violet, C.dark, C.navy, C.wine]), C.black), ['raincoat', 0, 0], ['hood', C.pale, 0]),
  sarah: (i) => ({ ...her(clad(of(i, C.black, C.black), C.black, GOWN)), hair: TIED_HAIR }),
  policeman: (i) => him(of(i, C.navy, C.navy, ACC_CAP)),
  suit: (i) => wear(of(i, C.grey, C.grey), ['shirtfront', C.cream, 0]),
  gown: (i) => her(clad(of(i, C.wine, C.wine), any(i, [C.wine, C.black, C.navy, C.olive]), GOWN)),
  // black and white, as the picture is
  peacoat: (i) => wear(of(i, C.black, C.grey), ['shirtfront', C.grey, 0]),
  greysuit: (i) => him(wear(of(i, C.pale, C.pale), ['shirtfront', C.cream, 0])),
  leather: (i) => wear(of(i, C.brown, C.sand), ['shirtfront', C.pale, 0]),
  linen: (i) => of(i, C.cream, C.sand),
  blackhat: (i) => of(i, C.black, C.black, ACC_HAT),
  summer: (i) =>
    i % 2
      ? her(of(i, any(i, [C.yellow, C.sky, C.pink, C.orange, C.cream]), C.cream, i % 4 === 1 ? DRESS : 0))
      : him(of(i, any(i, [C.yellow, C.sky, C.cream, C.orange]), any(i + 1, [C.cream, C.sand, C.rose]))),
  bagman: (i) => of(i, C.sky, C.sand, ACC_BRIEFCASE),
  parka: (i) => wear(of(i, C.olive, C.rose), ['hood', C.olive, 0]),
  ochre: (i) => him(of(i, C.ochre, C.slate)),
  ochrebag: (i) => him(wear(of(i, C.ochre, C.slate), ['bagred', 0, 0])),
  redjacket: (i) => him(of(i, C.darkred, C.slate)),
  marie: (i) => her(of(i, C.black, C.dark, SKIRT | TIGHTS)),
  marine: (i) => him(of(i, C.olive, C.olive, ACC_HELMET)),
  gibbons: (i) => him(wear(coat(i, C.black), ['shirtfront', C.pale, 0], ['glasses', 0, 0])),
  soldier: (i) => him(wear(of(i, C.olive, C.olive), ['camo', 0, 0], ['beret', C.burgundy, 0])),
  fur: (i) => him(coat(i, C.fur, C.black)),
  yelena: (i) => her(coat(i, C.sand)),
  sniper: (i) => him(of(i, C.black, C.black, ACC_CAP)),
  waiter: (i) => wear(of(i, C.black, C.black), ['shirtfront', C.cream, 0]),
  thug: (i) => of(i, C.black, C.dark),
  rocker: (i) => of(i, any(i, [C.black, C.dark, C.black]), any(i + 2, [C.black, C.blue, C.dark])),
  eve: (i) => ({ ...her(coat(i, C.navy)), hair: TIED_HAIR }),
  eveloose: (i) => ({ ...her(of(i, C.black, C.black)), hair: LONG_HAIR }),
  winterfolk: (i) =>
    coat(i, any(i, [C.dark, C.navy, C.grey, C.brown, C.black, C.slate]), C.black, i % 4 === 2 ? ACC_HAT : 0),
  concierge: (i) => wear(of(i, C.wine, C.black), ['shirtfront', C.cream, 0]),
  doorman: (i) => him(coat(i, C.wine, C.black, ACC_CAP)),
  pine: (i) => him(of(i, C.slate, C.dark)),
  lena: (i) => her(coat(i, C.grey)),
  cultist: (i) => of(i, C.dark, C.black, i % 2 ? ACC_CAP : 0),
  frank: (i) => him(of(i, C.olive, C.brown)),
  olwen: (i) => her(coat(i, C.turquoise)),
  cora: (i) => her(wear(of(i, C.burgundy, C.olive), ['padded', C.burgundy, 0], ['knot', C.brown, 0])),
  umbrella: (i) =>
    hold(
      coat(i, any(i, [C.dark, C.navy, C.brown, C.violet, C.olive])),
      HOLD.chest,
      'lightbrella',
      C.cream,
      i % 7 === 3 ? 1 : 2,
    ),
  neonfolk: (i) => {
    const c = any(i, [C.dark, C.violet, C.navy, C.olive, C.brown, C.slate]);
    if (i % 4 === 1) return of(i, c, C.dark, ACC_BACKPACK);
    const d = coat(i, c, any(i + 1, [C.black, C.dark, C.brown]));
    return i % 2 ? d : wear(d, ['hood', c, 0]);
  },
  guest: (i) => wear(coat(i, any(i, [C.sand, C.navy, C.grey])), ['suitcase', 0, 0]),
  carrier: (i) => of(i, any(i, [C.black, C.dark, C.navy]), C.black, i % 2 ? ACC_BAGS : 0),
};

export const LOOK_NAMES = Object.keys(ROLES);
export const filmDress = (look: string, i: number): Dress => (ROLES[look] ?? ROLES.suit!)(i);
