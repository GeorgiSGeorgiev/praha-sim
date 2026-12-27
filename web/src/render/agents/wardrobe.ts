// What a person wears besides trousers and a jacket, and how their body is built (user 2026-12-27: "Men and women are easy
// to tell apart by body shape, hair and clothes. Mix the clothing"). Bits of the instance mask (batch.ts): the parts of
// person-shape.ts with that bit show, and the pose shader narrows the shoulders and colours the legs by them. All shares
// are estimates that only make the crowd as mixed as a real one.
import { lookOf, womanOf } from '../../core/skin';

/** A woman's build. Hair to the shoulders, or tied back. */
export const WOMAN = 1 << 11;
export const LONG_HAIR = 1 << 12;
export const TIED_HAIR = 1 << 13;
/** A skirt to the knee in the colour of the trousers; a dress in that of the top. */
export const SKIRT = 1 << 14;
export const DRESS = 1 << 15;
/** A long open coat over what they wear; dark tights and boots instead of bare legs. */
export const COAT = 1 << 16;
export const TIGHTS = 1 << 18;
/** A gown, a habit or a king's robe to the ground (only where personShape is told to have it). */
export const GOWN = 1 << 17;
/** The look (core/skin.ts LOOKS, 0–15) from this bit on. (All bits stay under 2^23: the mask is a float.) */
export const LOOK_SHIFT = 19;

/** How warm people dress by month: 0 winter to 1 summer (an estimate). */
const WARM = [0, 0, 0.2, 0.55, 0.8, 1, 1, 1, 0.7, 0.35, 0.1, 0];
export const warmthOf = (month: number): number => WARM[(month + 11) % 12]!;
/** The month people dress for now (app.ts; the clothes of a crowd are looked up every frame). */
export const DRESSED = { warm: 0.7 };

/** 0–1 out of an id, for one choice. */
function roll(id: number, salt: number): number {
  let h = Math.imul(id ^ salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Skin, hair and build of person `id`; `woman` where a role says so, `look` an index of core/skin.ts LOOKS. */
export function bodyOf(
  id: number,
  visitor: boolean,
  old = false,
  woman = womanOf(id),
  look?: number,
): number {
  const r = roll(id, 0x11);
  const hair = !woman ? 0 : r < 0.5 ? LONG_HAIR : r < 0.78 ? TIED_HAIR : 0;
  return (woman ? WOMAN : 0) | hair | ((look ?? lookOf(id, visitor, old)) << LOOK_SHIFT);
}

/** Skirts, dresses and coats of everyday clothes; `warm` 0 (winter) to 1 (summer). */
export function clothesOf(id: number, woman = womanOf(id), warm = DRESSED.warm): number {
  const [r, q] = [roll(id, 0x22), roll(id, 0x33)];
  let m = 0;
  if (woman && r < 0.13 + 0.12 * warm) m = SKIRT;
  else if (woman && r > 0.93 - 0.17 * warm) m = DRESS;
  if (q < 0.42 * (1 - warm * 1.7)) m |= COAT;
  return warm < 0.6 ? m | TIGHTS : m;
}

/** Body and everyday clothes together. */
export const personOf = (id: number, visitor = false, old = false): number =>
  bodyOf(id, visitor, old) | clothesOf(id);

/** People are not all of one height: a share of the usual one. */
export const heightOf = (id: number, woman: boolean): number =>
  (woman ? 0.945 : 1.01) + 0.07 * (roll(id, 0x44) - 0.5);
