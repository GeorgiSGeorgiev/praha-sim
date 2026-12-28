import type * as THREE from 'three';
import { t3Shape, t6Shape, tram14Shape, tram52Shape } from '../../src/render/agents/tram-shapes';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { dogShape, pramShape } from '../../src/render/agents/companions';
import { KIND, kindLook } from '../../src/sim/kinds';
import { BODIES, carBody, softTopShape } from '../../src/render/agents/car-bodies';
import { personShape, plainPersonShape, tinyPersonShape } from '../../src/render/agents/person-shape';
import {
  busShape,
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
  // (with knees, elbows, skirts and coats; as batch.ts draws it: every corner of a panel once)
  ['person', () => mergeVertices(personShape(0.5, 0.5)), 2000],
  ['person farther off', () => mergeVertices(plainPersonShape(0.5, 0.5)), 1050],
  ['person far off', () => mergeVertices(tinyPersonShape(0.5, 0.5)), 420],
  ['person who dresses up', () => mergeVertices(personShape(0.5, 0.5, false, null, true)), 2230],
  ['guitar', () => personShape(0.5, 0.5, true), 600],
  ['dog', () => dogShape(), 600],
  ['pram', () => pramShape(), 640],
  ['car (with the police parts)', () => carBody(KIND.car, policeParts), 1100],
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
  ['tram T6A5', () => t6Shape(kindLook(KIND.tramT6)), 1000],
  ['tram 14T', () => tram14Shape(kindLook(KIND.tram14)), 1000],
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

describe('all vehicles have the same level of detail', () => {
  const per = (g: THREE.BufferGeometry, metres: number): number =>
    g.getAttribute('position').count / 3 / metres;
  it('the rare cars like the everyday ones, per metre of car', () => {
    const everyday = [KIND.car, KIND.carSmall, KIND.suv, KIND.estate, KIND.saloon].map((k) =>
      per(carBody(k), kindLook(k).length),
    );
    const [lo, hi] = [Math.min(...everyday), Math.max(...everyday)];
    for (const k of Object.keys(BODIES).map(Number)) {
      // (the open one shows its people and seats, and its roof is a part of its own)
      const n = per(carBody(k), kindLook(k).length);
      expect(n, `kind ${k}`).toBeGreaterThan(lo * 0.8);
      expect(n, `kind ${k}`).toBeLessThan(hi * (k === KIND.roadster ? 1.5 : 1.25));
    }
    expect(softTopShape().getAttribute('position').count).toBeLessThan(160);
  });
});
