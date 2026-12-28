// The people there may be go where the camera sees them (user 2026-12-28: a bare Charles Bridge).
import { describe, expect, it } from 'vitest';
import { PeopleShare } from '../../../src/sim/peds/share';

describe('people for more streets than there are people', () => {
  const streets: [number, number][] = [[80, 400], [150, 300], [300, 1500], [600, 6000], [900, 12000]]; // prettier-ignore
  const share = (room: number): { at: number[]; sum: number } => {
    const S = new PeopleShare();
    for (const [d, n] of streets) S.add(d * d, n);
    S.solve(room);
    const at = streets.map(([d]) => S.at(d * d));
    return { at, sum: at.reduce((q, p, k) => q + p * streets[k]![1], 0) };
  };
  it('the near ones are full, the far ones thinned the more the farther', () => {
    const { at, sum } = share(3000);
    expect(at[0]).toBe(1);
    expect(at[1]).toBe(1);
    for (let k = 1; k < at.length; k++) expect(at[k]!).toBeLessThanOrEqual(at[k - 1]!);
    expect(at[4]!).toBeGreaterThan(0.02);
    expect(Math.abs(sum - 3000)).toBeLessThan(1);
  });
  it('with room for all everybody comes, and never more than there is room for', () => {
    expect(share(30000).at).toEqual([1, 1, 1, 1, 1]);
    for (const room of [50, 500, 5000, 15000]) expect(share(room).sum).toBeLessThan(room + 1);
  });
});
