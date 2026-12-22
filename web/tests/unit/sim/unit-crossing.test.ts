// Crossings trams keep clear for a unit on a call (sim/emergency/keep-clear.ts).
import { describe, expect, it } from 'vitest';
import { KeepClear } from '../../../src/sim/emergency/keep-clear';

describe('a crossing kept clear', () => {
  it('is wanted while asked for, and a moment after', () => {
    const k = new KeepClear();
    expect(k.any(0)).toBe(false);
    k.ask(10, 20, 50);
    k.ask(30, 40, 50);
    k.ask(10, 20, 51);
    const at = (t: number) =>
      Array.from({ length: k.size }, (_, j) => j)
        .filter((j) => k.wanted(j, t))
        .map((j) => [k.x[j], k.z[j]]);
    expect(at(52).length).toBe(2); // one slot per crossing
    expect(at(53)).toEqual([[10, 20]]);
    expect(k.any(53)).toBe(true);
    expect(k.any(54)).toBe(false);
  });
});
