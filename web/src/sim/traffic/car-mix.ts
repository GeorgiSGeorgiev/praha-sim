// Which body a private car has (M9 part 10). Shares are estimates: small cars and liftbacks most, many SUVs, estates and
// saloons fewer. Now and then a rare guest; the classics and the open two-seater come out from April to October on dry roads.
import { KIND, RARE_CARS } from '../kinds';

const EVERYDAY = [
  [KIND.car, 0.31],
  [KIND.carSmall, 0.27],
  [KIND.suv, 0.24],
  [KIND.estate, 0.11],
  [KIND.saloon, 0.07],
] as const;
/** One car in so many is a rare guest (estimate, for the fun of finding one). */
export const RARE_ONE_IN = 260;

/** An everyday body for u in [0, 1). */
export function everydayCar(u: number): number {
  let r = u;
  for (const [k, share] of EVERYDAY) if ((r -= share) < 0) return k;
  return KIND.car;
}

/** A body for u in [0, 1); `fair`: a season and a road for old and open cars. */
export function carBodyFor(u: number, fair: boolean): number {
  const r = u * RARE_ONE_IN;
  if (r >= 1) return everydayCar((r - 1) / (RARE_ONE_IN - 1));
  const k = RARE_CARS[Math.floor(r * RARE_CARS.length)]!;
  return k >= KIND.classicBritish && !fair ? KIND.saloon : k;
}

/** An even number in [0, 1) out of another one. */
export const shuffle = (r: number): number => {
  const v = Math.sin(r * 12_989.8 + 4.1) * 43_758.5453;
  return v - Math.floor(v);
};
