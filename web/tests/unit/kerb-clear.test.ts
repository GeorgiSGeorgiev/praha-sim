// No car parks in a house, a wall or a tree (sim/traffic/kerb-clear.ts); parked and moving cars beside a wall keep
// to their street (render/agents/on-ground.ts).
import { describe, expect, it } from 'vitest';
import { KerbThings } from '../../src/sim/traffic/kerb-clear';

describe('things beside the kerb', () => {
  // a wall along z = 0 from x = 0 to 20, a trunk at (40, 0)
  const T = new KerbThings({ version: 1, walls: [[0, 0, 200, 0]], trees: [400, 0] });
  it('finds the wall a car would stand in, and leaves the one beside it', () => {
    expect(T.hits(10, 0.8, 0)).toBe(true);
    expect(T.hits(10, 1.3, 0)).toBe(false);
    expect(T.hits(10, 1.3, Math.PI / 2)).toBe(true); // nose to the wall
  });
  it('finds a trunk at either end of the car', () => {
    expect(T.hits(37.4, 0.5, 0)).toBe(true);
    expect(T.hits(42.6, -0.5, 0)).toBe(true);
    expect(T.hits(44, 0, 0)).toBe(false);
    expect(T.hits(40, 1.6, 0)).toBe(false);
  });
  it('knows nothing far away', () => expect(T.hits(500, 500, 1)).toBe(false));
});
