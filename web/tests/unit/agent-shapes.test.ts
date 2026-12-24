import { t3Shape, tram52Shape } from '../../src/render/agents/tram-shapes';
import { describe, expect, it } from 'vitest';
import { dogShape, pramShape } from '../../src/render/agents/companions';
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
  vanShape,
} from '../../src/render/agents/vehicle-shapes';
import {
  ambulanceParts,
  lightTruckShape,
  policeParts,
  rigidShape,
  fireShape,
  sweeperShape,
  tractorShape,
  trailerShape,
} from '../../src/render/agents/service-shapes';

// Vertex budgets of the instanced agent models: every instance runs every vertex (hidden optional
// parts collapse in the vertex shader), so people, drawn by the thousand, must stay small.
const BUDGET: [string, () => { getAttribute(n: string): { count: number } }, number][] = [
  ['person', () => personShape(0.5, 0.5), 1212],
  ['guitar', () => personShape(0.5, 0.5, true), 600],
  ['dog', () => dogShape(), 600],
  ['pram', () => pramShape(), 600],
  ['car (with the police parts)', () => carShape(kindLook(KIND.car), policeParts), 900],
  ['van (with the ambulance parts)', () => vanShape(kindLook(KIND.van), ambulanceParts), 900],
  ['rigid truck (all bodies)', () => rigidShape(), 1250],
  ['fire truck (both bodies)', () => fireShape(), 1212],
  ['3.5 t truck', () => lightTruckShape(kindLook(KIND.truck35)), 900],
  ['tractor', () => tractorShape(kindLook(KIND.tractor)), 900],
  ['trailer', () => trailerShape(kindLook(KIND.trailer)), 900],
  ['sweeper', () => sweeperShape(kindLook(KIND.sweeper)), 900],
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
