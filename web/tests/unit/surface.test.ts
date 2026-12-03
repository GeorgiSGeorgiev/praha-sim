import { describe, expect, it } from 'vitest';
import { KIND } from '../../src/sim/kinds';
import {
  RAIL_LIFT,
  RAIL_TOP,
  ROAD_LIFT,
  TRAM_LIFT,
  TRAM_RAIL_TOP,
  drapeLift,
} from '../../src/render/surface';

describe('draped agents stand on the drawn surface', () => {
  it('cars and people on the road ribbon, trams on their rails, trains on the ballasted rails', () => {
    expect(drapeLift(KIND.car)).toBe(ROAD_LIFT);
    expect(drapeLift(KIND.ped + 3)).toBe(ROAD_LIFT);
    expect(drapeLift(KIND.tramHead)).toBeCloseTo(TRAM_LIFT + TRAM_RAIL_TOP);
    expect(drapeLift(KIND.train)).toBeCloseTo(RAIL_LIFT + RAIL_TOP);
  });
  it('street tram rails stand at most 5 cm above the asphalt cars drive on', () => {
    expect(TRAM_LIFT + TRAM_RAIL_TOP - ROAD_LIFT).toBeLessThanOrEqual(0.0501);
  });
});
