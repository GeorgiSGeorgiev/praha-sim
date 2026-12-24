import { describe, expect, it } from 'vitest';
import { RailSignals, type SignalRow } from '../../src/core/rail-signals';

/** Two tracks to the east 5 m apart (z = 0, z = 5), signals at 300 and 700 m on both, one for the other way. */
const rows: SignalRow[] = [
  [300, 2.7, 90, 1],
  [700, 2.7, 90, 1],
  [300, 7.7, 90, 1],
  [700, 7.7, 90, 1],
  [300, -2.7, 270, 1],
  [250, 2.7, 90, 0],
];
const way = (from: number, z: (x: number) => number): number[] =>
  Array.from({ length: 46 }, (_, i) => [from + 10 * i, z(from + 10 * i)]).flat();

describe('railway signals (B16)', () => {
  it('clear the next signal on the way of a train, and go back to red behind it', () => {
    const R = new RailSignals(rows);
    const seen: string[] = [];
    for (let x = 0; x < 900; x += 5) {
      R.look([way(x, () => 0)]);
      const now = [...R.clear].join('');
      if (seen.at(-1) !== now) seen.push(now);
    }
    expect(seen).toEqual(['100000', '010000', '000000']);
  });

  it('follow the points: the signal of the track it changes to', () => {
    const R = new RailSignals(rows);
    R.look([way(0, (x) => Math.min(5, Math.max(0, (x - 100) / 20)))]);
    expect([...R.clear].join('')).toBe('001000');
    R.look([]);
    expect(R.clear.some((c) => c)).toBe(false);
  });
});
