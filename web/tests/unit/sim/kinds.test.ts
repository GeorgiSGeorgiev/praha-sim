import { describe, expect, it } from 'vitest';
import { kindLook } from '../../../src/sim/kinds';
import { isTransit, TRANSIT_HALF_MAX_M } from '../../../src/sim/obstacles';

describe('transit bodies and the coarse grid', () => {
  it('no section is longer than the coarse test in Obstacles.ahead allows', () => {
    for (let k = 0; k < 128; k++)
      if (isTransit(k)) expect(kindLook(k).length / 2, `kind ${k}`).toBeLessThanOrEqual(TRANSIT_HALF_MAX_M);
  });
});
