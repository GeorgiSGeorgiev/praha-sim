// The way of a chosen vehicle is drawn whatever the simulation knows of its height (a tram on the ground has none:
// the ribbon was made of numbers that are none, and the console said so; e2e life.spec.ts, 2026-12-28).
import { describe, expect, it } from 'vitest';
import { PersonWay } from '../../src/render/agents/person-way';
import type { SimClient } from '../../src/render/agents/sim-client';

describe('the way drawn ahead of a vehicle', () => {
  it('has a height where the simulation gives none', () => {
    const P = new PersonWay({} as SimClient, (x) => (x > 15 ? NaN : 200)) as unknown as {
      build(j: { way: number[]; goal: null }): void;
      line: { geometry: { attributes: { position: { array: Float32Array } } } };
    };
    P.build({ way: [0, NaN, 0, 10, 0, 0, 20, 205, 5], goal: null });
    const at = [...P.line.geometry.attributes.position.array];
    expect(at.length).toBe(18);
    expect(at.every(Number.isFinite)).toBe(true);
  });
});
