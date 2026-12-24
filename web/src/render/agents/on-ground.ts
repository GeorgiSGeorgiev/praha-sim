// Agents on the ground beside a bridge's end (sim/traffic/link-geometry.ts heightOf): they follow the
// ground, but not down the quay wall beside the bridgehead.

/** The ground this far under the deck's end is still the street running down from it; from DROP_M a drop. */
const SLOPE_M = 0.7;
const DROP_M = 1.5;

/** The height to stand at: ground `g`, the near deck's end at `known` (0 or a small lift: none is near). */
export function onGround(g: number, known: number): number {
  const d = known - g;
  if (!(d > SLOPE_M)) return g;
  const t = Math.min(1, (d - SLOPE_M) / (DROP_M - SLOPE_M));
  return g + d * t * t * (3 - 2 * t);
}
