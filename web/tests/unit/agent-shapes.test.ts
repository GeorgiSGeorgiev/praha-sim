import { t3Shape, tram52Shape } from '../../src/render/agents/tram-shapes';
import { describe, expect, it } from 'vitest';
import { KIND, kindLook } from '../../src/sim/kinds';
import { personShape } from '../../src/render/agents/person-shape';
import {
  busShape,
  carShape,
  ferryShape,
  funicularShape,
  metroShape,
  trainShape,
  tramShape,
  truckShape,
  vanShape,
} from '../../src/render/agents/vehicle-shapes';

// Vertex budgets of the instanced agent models: every instance runs every vertex (hidden optional
// parts collapse in the vertex shader), so people, drawn by the thousand, must stay small.
const BUDGET: [string, () => { getAttribute(n: string): { count: number } }, number][] = [
  ['person', () => personShape(0.5, 0.5), 1200],
  ['dog and pram', () => personShape(0.5, 0.5, true), 600],
  ['car', () => carShape(kindLook(KIND.car)), 900],
  ['van', () => vanShape(kindLook(KIND.van)), 900],
  ['truck', () => truckShape(kindLook(KIND.truck)), 1000],
  ['bus', () => busShape(kindLook(KIND.bus)), 1000],
  ['tram', () => tramShape(kindLook(KIND.tram)), 1000],
  ['tram T3', () => t3Shape(kindLook(KIND.tramT3)), 1000],
  ['tram 52T', () => tram52Shape(kindLook(KIND.tram52)), 1000],
  ['metro', () => metroShape(kindLook(KIND.metro)), 1000],
  ['train', () => trainShape(kindLook(KIND.train)), 1000],
  ['funicular', () => funicularShape(kindLook(KIND.funicular)), 1000],
  ['ferry', () => ferryShape(kindLook(KIND.ferry)), 1000],
];

describe('agent model budgets', () => {
  for (const [name, make, max] of BUDGET)
    it(`${name} stays within ${max} vertices`, () => {
      const n = make().getAttribute('position').count;
      expect(n).toBeLessThanOrEqual(max);
    });
});
