import { describe, expect, it } from 'vitest';
import { withoutGates } from '../../src/render/zoo/barriers';

describe('barriers of the zoo', () => {
  it('end at a keepers’ gate, so that the gate is not in the wall', () => {
    const cut = withoutGates(['wall', 2, 'b', [0, 0, 10, 0, 10, 10]], [[5, 0.1, 0]]);
    expect(cut.map((l) => l[3])).toEqual([
      [0, 0, 3.4, 0],
      [6.6, 0, 10, 0, 10, 10],
    ]);
    expect(withoutGates(['wall', 2, 'b', [0, 0, 10, 0]], [[5, 4, 0]])).toHaveLength(1);
    expect(withoutGates(['mesh', 2, 'b', [0, 0, 10, 0]], [[5, 0, 0]])[0]![3]).toEqual([0, 0, 10, 0]);
  });
});
