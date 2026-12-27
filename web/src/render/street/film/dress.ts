// What those in front of the camera wear: after the descriptions of the scenes (data/curated/film_scenes.*.yaml), where
// a source tells it; the rest is plain. Colours are places in looks.ts HEX. No faces, no likeness of anybody.
import { ACC_BAGS, ACC_BRIEFCASE, ACC_CAP, ACC_HAT, ACC_HELMET } from '../../agents/person-shape';
import { type Dress, HOLD, hold, plain, wear } from '../looks';

const C = { cream: 0, black: 1, gold: 2, brown: 3, red: 4, navy: 20, wine: 21, sand: 30, ochre: 22, slate: 23, dark: 18, darkred: 24, turquoise: 25, burgundy: 26, fur: 27, pale: 28, grey: 29, olive: 14, rose: 31, blue: 5, violet: 7, orange: 9, sky: 17, pink: 8, yellow: 16 } as const; // prettier-ignore

const of = (i: number, top: number, legs: number, acc = 0): Dress => ({
  ...plain(i),
  size: 1,
  top,
  legs,
  acc,
});
const coat = (i: number, c: number, legs: number = C.black, acc = 0): Dress =>
  wear(of(i, c, legs, acc), ['robe', c, 0]);
const any = (i: number, a: readonly number[]): number => a[(i * 7 + 3) % a.length]!;

const DRESS: Record<string, (i: number) => Dress> = {
  darkcoat: (i) => coat(i, C.dark),
  tuxblack: (i) => wear(of(i, C.black, C.black), ['shirtfront', C.cream, 0]),
  policeman: (i) => of(i, C.navy, C.navy, ACC_CAP),
  suit: (i) => wear(of(i, C.grey, C.grey), ['shirtfront', C.cream, 0]),
  gown: (i) => coat(i, C.wine),
  // black and white, as the picture is
  peacoat: (i) => wear(of(i, C.black, C.grey), ['shirtfront', C.grey, 0]),
  greysuit: (i) => wear(of(i, C.pale, C.pale), ['shirtfront', C.cream, 0]),
  leather: (i) => wear(of(i, C.brown, C.sand), ['shirtfront', C.pale, 0]),
  linen: (i) => of(i, C.cream, C.sand),
  blackhat: (i) => of(i, C.black, C.black, ACC_HAT),
  summer: (i) =>
    of(i, any(i, [C.yellow, C.sky, C.pink, C.orange, C.cream]), any(i + 1, [C.cream, C.sand, C.rose])),
  bagman: (i) => of(i, C.sky, C.sand, ACC_BRIEFCASE),
  parka: (i) => wear(of(i, C.olive, C.rose), ['hood', C.olive, 0]),
  ochre: (i) => of(i, C.ochre, C.slate),
  ochrebag: (i) => wear(of(i, C.ochre, C.slate), ['bagred', 0, 0]),
  redjacket: (i) => of(i, C.darkred, C.slate),
  marie: (i) => wear(of(i, C.dark, C.blue), ['hood', C.red, 0]),
  marine: (i) => of(i, C.olive, C.olive, ACC_HELMET),
  fur: (i) => coat(i, C.fur, C.black),
  yelena: (i) => of(i, C.black, C.black),
  sniper: (i) => of(i, C.black, C.black, ACC_CAP),
  waiter: (i) => wear(of(i, C.black, C.black), ['shirtfront', C.cream, 0]),
  thug: (i) => of(i, C.black, C.dark),
  rocker: (i) => of(i, any(i, [C.black, C.dark, C.black]), any(i + 2, [C.black, C.blue, C.dark])),
  eve: (i) => of(i, C.black, C.black),
  concierge: (i) => wear(of(i, C.wine, C.black), ['shirtfront', C.cream, 0]),
  doorman: (i) => coat(i, C.wine, C.black, ACC_HAT),
  pine: (i) => of(i, C.slate, C.dark),
  lena: (i) => coat(i, C.grey),
  cultist: (i) => of(i, C.dark, C.black, i % 2 ? ACC_CAP : 0),
  frank: (i) => of(i, C.olive, C.brown),
  olwen: (i) => coat(i, C.turquoise),
  cora: (i) => coat(i, C.burgundy),
  umbrella: (i) => hold(coat(i, any(i, [C.dark, C.navy, C.brown, C.violet])), HOLD.up, 'lightbrella'),
  neonfolk: (i) => wear(coat(i, any(i, [C.dark, C.violet, C.navy])), ['hood', C.black, 0]),
  guest: (i) => wear(coat(i, any(i, [C.sand, C.navy, C.grey])), ['suitcase', 0, 0]),
  carrier: (i) => of(i, any(i, [C.black, C.dark, C.navy]), C.black, i % 2 ? ACC_BAGS : 0),
};

export const LOOK_NAMES = Object.keys(DRESS);
export const filmDress = (look: string, i: number): Dress => (DRESS[look] ?? DRESS.suit!)(i);
