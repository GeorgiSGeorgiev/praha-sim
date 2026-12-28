// What is wrong with a scene that was worked out (bake.ts): soles that slide or hang in the air, blows that miss, bodies
// that jump. Read by the tests, for every set.
import type { Baked, Ground, Size } from './bake';
import { HZ } from './bake';
import { ACT } from '../film-take';
import { ANKLE_Y, LEG_M, legOf, R, RIG } from './rig';

export interface Fault {
  who: number;
  t: number;
  what: 'slides' | 'floats' | 'sinks' | 'jumps' | 'misses' | 'far';
  m: number;
}

const SLIDE_M = 0.03;
const OVER_M = 0.05;
const UNDER_M = 0.05;
const BLOW_M = 0.08;

/** The worst of each kind for each player. */
export function faults(
  b: Baked,
  sizes: readonly Size[],
  ground: Ground,
  acts: (i: number, t: number) => number,
): Fault[] {
  const worst = new Map<string, Fault>();
  const tell = (who: number, f: number, what: Fault['what'], m: number): void => {
    const k = `${who} ${what}`;
    if (!worst.has(k) || worst.get(k)!.m < m)
      worst.set(k, { who, t: Math.round((f / HZ) * 100) / 100, what, m });
  };
  for (let i = 0; i < b.root.length; i++) {
    const at = b.root[i]!;
    const rig = b.rig[i]!;
    const { wide, high } = sizes[i]!;
    const was = [0, 0, 0, 0];
    for (let f = 0; f < b.n; f++) {
      const [x, z, y, h] = [at[f * 4]!, at[f * 4 + 1]!, at[f * 4 + 2]!, at[f * 4 + 3]!];
      const act = acts(i, f / HZ);
      const air = act === ACT.jump || act === ACT.drop || act === ACT.ride;
      if (f && !air) {
        const v = Math.hypot(x - at[f * 4 - 4]!, z - at[f * 4 - 3]!) * HZ;
        if (v > 7.5) tell(i, f, 'jumps', v / HZ);
      }
      let lowest = Infinity;
      for (const [k, bit, j] of [
        [R.footL, 1, 0],
        [R.footR, 2, 2],
      ] as const) {
        const [a, o] = [rig[f * RIG + k]! * wide, rig[f * RIG + k + 2]! * wide];
        const wx = x + a * Math.cos(h) - o * Math.sin(h);
        const wz = z + a * Math.sin(h) + o * Math.cos(h);
        const toe = rig[f * RIG + k + 3]!;
        // (the ankle over the ground, less what a raised heel lifts it)
        const over = y + rig[f * RIG + k + 1]! * high - ground(wx, wz) - (ANKLE_Y * Math.cos(toe) + 0.15 * Math.sin(Math.max(0, toe))) * high; // prettier-ignore
        lowest = Math.min(lowest, over);
        const stands = b.stands[i]![f]! & bit && f && b.stands[i]![f - 1]! & bit;
        if (stands) {
          const m = Math.hypot(wx - was[j]!, wz - was[j + 1]!);
          if (m > SLIDE_M) tell(i, f, 'slides', m);
        }
        was[j] = wx;
        was[j + 1] = wz;
      }
      // (no leg is longer than its bones, whatever they do)
      for (const right of [false, true]) {
        const long = legOf(rig, right, f * RIG) - LEG_M;
        if (long > 0.002) tell(i, f, 'far', long);
      }
      if (air || act === ACT.sit || act === ACT.skid) continue;
      if (lowest < -UNDER_M) tell(i, f, 'sinks', -lowest);
      // (running has moments without a foot on the ground)
      if (b.stands[i]![f] && lowest > OVER_M) tell(i, f, 'floats', lowest);
    }
  }
  for (const q of b.blows)
    if (q.off > BLOW_M && q.reply !== 'ducks' && q.reply !== 'sways') tell(q.a, q.t * HZ, 'misses', q.off);
  return [...worst.values()];
}
