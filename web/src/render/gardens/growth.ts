// What grows by itself along the fences and walls of the gardens: weeds at their foot, ivy up a solid one.
// Always at the same places: they follow from where the fence stands.
import type { Stretch } from './fence-mesh';
import { FENCE, GATE, WICKET } from './style';
import { THING } from './thing-kinds';

const WEED_STEP_M = 1.7;
const WEED_SHARE = 0.4;
/** A solid fence this long and high carries ivy with this chance, every so many metres. */
const IVY_STEP_M = 9;
const IVY_SHARE = 0.16;
const IVY_ON: readonly number[] = [FENCE.wall, FENCE.stone, FENCE.pillarSheet, FENCE.panel, FENCE.plank];
const IVY_FROM_M = 1.2;

const chance = (x: number, z: number, k: number): number => {
  const s = Math.sin(Math.round(x * 10) * 12.9898 + Math.round(z * 10) * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

/** Metres into a stretch, itself `along` metres down the fence, to the first place of a row of them. */
const first = (along: number, step: number): number => (Math.ceil(along / step - 0.5) + 0.5) * step - along;

/** Rows like those of the data: kind, x, z, turn in degrees, own number. */
export function growth(runs: readonly Stretch[]): number[][] {
  const out: number[][] = [];
  for (const [ax, az, bx, bz, along, kind, high] of runs) {
    if (kind & (GATE | WICKET) || (kind & 31) === FENCE.hedge) continue;
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.05) continue;
    const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
    // (counted along the whole fence: a mapped one comes in many short pieces)
    for (let d = first(along, WEED_STEP_M); d < l; d += WEED_STEP_M) {
      const [px, pz] = [ax + ux * d, az + uz * d];
      if (chance(px, pz, 1) > WEED_SHARE) continue;
      const side = chance(px, pz, 2) < 0.5 ? 1 : -1;
      const off = side * (0.24 + 0.1 * chance(px, pz, 3));
      const own = chance(px, pz, 4);
      out.push([THING.weed, px - uz * off, pz + ux * off, Math.round(360 * own), Math.floor(1000 * own)]);
    }
    if (!IVY_ON.includes(kind & 31) || high < IVY_FROM_M) continue;
    for (let at = first(along, IVY_STEP_M); at < l; at += IVY_STEP_M) {
      if (l < 2 || at < 1 || at > l - 1) continue; // (it would hang over a corner)
      const [px, pz] = [ax + ux * at, az + uz * at];
      if (chance(px, pz, 5) > IVY_SHARE) continue;
      const turn = Math.round((Math.atan2(ux, -uz) * 180) / Math.PI);
      const own = Math.floor(100 * chance(px, pz, 6));
      for (const [d, h] of [
        [-0.8, 0.8],
        [0, 1.12],
        [0.75, 0.9],
      ] as const)
        // prettier-ignore
        out.push([THING.climber, px + ux * d, pz + uz * d, turn, Math.round(10 * high * h) * 100 + own]);
    }
  }
  return out;
}
