// The kinds of crowded junctions of crowdfuzz.ts.
import type { CrowdSpec } from '../../unit/sim/crowd';

export const KINDS: Record<string, Omit<CrowdSpec, 'seed'>> = {
  plain: { each: 4 },
  shut: { each: 4, shut: 25 },
  wide: { lanes: 2, each: 3, shut: 25 },
  lights: { lanes: 2, each: 3, shut: 25, lights: true },
  narrow: { narrow: true, each: 3, shut: 20 },
  folk: { each: 3, shut: 20, people: 14 },
  corner: { lanes: 2, each: 3, shut: 25, people: 20 },
  folk2: { lanes: 2, each: 3, shut: 25, lights: true, people: 20 },
};
