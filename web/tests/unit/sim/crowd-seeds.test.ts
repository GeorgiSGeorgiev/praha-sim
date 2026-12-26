// Crowded junctions that once stayed locked for good (M9 round 1, traffic steps 7 and 8), found by
// tests/e2e/tools/crowdfuzz.ts, with a few more seeds of each kind: everybody gets through, nobody is taken away, and
// no body is in another.
import { describe, expect, it } from 'vitest';
import { KINDS } from '../../e2e/tools/crowdfuzz-kinds';
import { crowd } from './crowd';

const LONG = 90_000;
/**
 * What two bodies may touch by (m), and how long one may stand once the exits are open (s): two rounds of the lights;
 * plain 86 is the slowest of 1600 runs, 180 s (docs/m9-todo.md).
 */
const TOUCH_M = 0.12;
const LONG_S = 190;
/** ... with a corner on the pavement (s): a lorry half way round the corner, held up (17 s); nobody else 6 s. */
const KERB_S = 20;
const SEEDS: Record<string, number[]> = {
  plain: [63, 86, 1, 2, 3],
  shut: [4, 17, 25],
  wide: [1, 9, 12],
  lights: [2, 7, 11],
  narrow: [3, 5, 8],
  folk: [164, 2, 6],
  corner: [156, 4, 9],
  folk2: [116, 3, 8],
};

describe('crowded junctions get clear by themselves', () => {
  for (const [kind, seeds] of Object.entries(SEEDS))
    it(
      kind,
      () => {
        for (const seed of seeds) {
          const r = crowd({ most: 400, ...KINDS[kind], seed });
          expect(r.over, `seed ${seed}: not through after ${r.secs} s`).toBe(true);
          expect(r.stood, `seed ${seed}`).toBeLessThan(LONG_S);
          expect(r.deep, `seed ${seed} ${r.pair}`).toBeLessThan(TOUCH_M);
          // (nobody stops with a corner of the car on the pavement to wait there)
          expect(r.kerbT, `seed ${seed} ${r.kerbNote}`).toBeLessThan(KERB_S);
          expect(r.bad.includes('taken'), `seed ${seed} ${r.bad}`).toBe(false);
        }
      },
      LONG,
    );
});
