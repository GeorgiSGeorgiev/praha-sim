// Heights of the drawn street surface above the terrain grid (m), shared by the ribbon mesher
// (worker) and the agent layer, so draped agents stand on what is drawn instead of sinking into it.
// Before 2026-12-03 agents stood on the bare terrain: cars and people were 0.25 m into the asphalt
// and 0.42 m under the rail tops of a street tram track (user item 2).
import { KIND } from '../sim/kinds';

/** Roads, pavements and paths. */
export const ROAD_LIFT = 0.25;
/** Ballasted railway track bed (railways, metro on the surface, the funicular). */
export const RAIL_LIFT = 0.32;
/** Rail heads above a ballasted track bed. */
export const RAIL_TOP = 0.1;
/** Street tram track: laid in the carriageway, its bed a hair above the asphalt. */
export const TRAM_LIFT = ROAD_LIFT + 0.03;
/** Grooved tram rails: nearly flush with the track bed. */
export const TRAM_RAIL_TOP = 0.02;

/** Lift of a draped agent above the terrain grid, by kind (0–127). */
const LIFT = new Float32Array(128).fill(ROAD_LIFT);
for (const k of [
  KIND.tram,
  KIND.tramHead,
  KIND.tramTail,
  KIND.tramT3,
  KIND.tramTow,
  KIND.tram52Head,
  KIND.tram52,
  KIND.tram52Tail,
  KIND.tramT6,
  KIND.tram14Head,
  KIND.tram14,
  KIND.tram14Tail,
])
  LIFT[k] = TRAM_LIFT + TRAM_RAIL_TOP;
for (const k of [KIND.train, KIND.trainHead, KIND.trainTail, KIND.metro, KIND.funicular])
  LIFT[k] = RAIL_LIFT + RAIL_TOP;
for (let k = KIND.metroA; k < KIND.metroA + 9; k++) LIFT[k] = RAIL_LIFT + RAIL_TOP;
LIFT[KIND.ferry] = 0; // on the water surface (the sim sets its height)

export function drapeLift(kind: number): number {
  return LIFT[kind & 127]!;
}
