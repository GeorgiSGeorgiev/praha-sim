// Mud after a flood: a street that has come out of the water is muddy for a while, then no more.
import { describe, expect, it } from 'vitest';
import { FloodState } from '../../../src/sim/flood-state';

describe('mud after a flood', () => {
  it('stays on the streets the water left, for a day and a half', () => {
    const f = new FloodState();
    f.roadQ = new Uint16Array(3).fill(2000);
    expect(f.muddy(1, 0)).toBe(false);
    f.leaveMud(1, 1000);
    expect(f.muddy(1, 2000)).toBe(true);
    expect(f.muddy(0, 2000)).toBe(false);
    expect(f.muddy(1, 1000 + 37 * 3.6e6)).toBe(false);
  });
});
