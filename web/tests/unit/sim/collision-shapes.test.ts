// The boxes the simulation keeps apart are those of the models people see (M9 round 1, traffic step 2): every
// vehicle kind, every section of a tram, bus or train, drawn at full detail.
import { expect, it } from 'vitest';
import { isPedKind, isSignalKind, KIND, KIND_LOOK } from '../../../src/sim/kinds';
import { outlineOf } from '../../lib/outlines';

/** A drawn body may reach this far out of its box (mirrors, a bumper; m), and fall this far short of it. */
const OUT_M = 0.06;
const SHORT_M = 0.35;
/** The recovery tram's tow bar reaches out behind it to the tram it pulls. */
const BAR_M = 1.3;
/** Not on streets or tracks others use. */
const APART: number[] = [KIND.ferry, KIND.funicular];

const kinds = Object.keys(KIND_LOOK)
  .map(Number)
  .filter((k) => k > 0 && !isPedKind(k) && !isSignalKind(k) && !APART.includes(k));

it('the drawn outline of every vehicle fills its collision box and stays in it', () => {
  const wrong: string[] = [];
  let seen = 0;
  for (const k of kinds) {
    const l = KIND_LOOK[k]!;
    let o;
    try {
      o = outlineOf(k);
    } catch {
      continue; // (no vehicle: a barrier, a tent)
    }
    seen++;
    for (const [name, half, a] of [
      ['long', l.length / 2, o.x],
      ['wide', l.width / 2, o.z],
    ] as const) {
      // prettier-ignore
      const bar = k === KIND.tramTow && name === 'long' ? BAR_M : 0;
      const [lo, hi] = [-Math.min(...a) - half - bar, Math.max(...a) - half];
      if (Math.max(lo, hi) > OUT_M || Math.min(lo + bar, hi) < -SHORT_M)
        wrong.push(`${k} ${name}: ${lo.toFixed(2)} ${hi.toFixed(2)}`);
    }
  }
  expect(seen).toBeGreaterThan(20);
  expect(wrong).toEqual([]);
});
