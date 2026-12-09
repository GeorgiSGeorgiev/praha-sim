import { describe, expect, it } from 'vitest';
import { AgentPool } from '../../../src/sim/agents';
import { KIND } from '../../../src/sim/kinds';
import { breakDeadlocks } from '../../../src/sim/traffic/deadlock';
import { Vehicles } from '../../../src/sim/traffic/vehicles';
import type { SimWorld } from '../../../src/sim/world';

/** n stopped cars that waited 20 s, car k blocked by car blockOf[k] (-1 none). */
function setup(blockOf: number[], hidden: (x: number) => boolean) {
  const agents = new AgentPool(16);
  const V = new Vehicles(16, 4);
  const w = { tick: 10, agents, window: { hidden: (x: number) => hidden(x) } } as unknown as SimWorld;
  const idx: number[] = [];
  for (let k = 0; k < blockOf.length; k++) {
    const i = V.add();
    const slot = agents.spawn(0, KIND.car);
    agents.set(slot, k * 10, 0, 0, 0);
    V.slot[i] = slot;
    V.v[i] = 0;
    V.wait[i] = 20;
    V.stopT[i] = 20;
    idx.push(i);
  }
  for (let k = 0; k < blockOf.length; k++)
    V.whySlot[idx[k]!] = blockOf[k]! < 0 ? -1 : V.slot[idx[blockOf[k]!]!]!;
  return { w, V, idx };
}

describe('deadlock rings', () => {
  it('removes one car of a ring, preferring one out of view', () => {
    const { w, V, idx } = setup([1, 2, 0], (x) => x === 10);
    const removed: [number, boolean][] = [];
    expect(breakDeadlocks(w, V, (i, fade) => removed.push([i, fade]))).toBe(1);
    expect(removed).toEqual([[idx[1]!, false]]);
  });

  it('dissolves a car in view when the whole ring is in view', () => {
    const { w, V } = setup([1, 0], () => false);
    const removed: [number, boolean][] = [];
    breakDeadlocks(w, V, (i, fade) => removed.push([i, fade]));
    expect(removed.length).toBe(1);
    expect(removed[0]![1]).toBe(true);
  });

  it('leaves a queue alone (its head is not blocked by a car)', () => {
    const { w, V } = setup([1, 2, -1], () => true);
    expect(breakDeadlocks(w, V, () => undefined)).toBe(0);
  });
});
