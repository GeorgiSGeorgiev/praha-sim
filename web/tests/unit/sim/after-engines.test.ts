// At a fire the engines come into the street before the police (traffic/stands.ts).
import { describe, expect, it } from 'vitest';
import { KIND } from '../../../src/sim/kinds';
import type { Site, Unit } from '../../../src/sim/traffic/scene-types';
import { afterEngines } from '../../../src/sim/traffic/stands';

const unit = (kind: number, due: number, arrived = NaN): Unit =>
  ({ kind, due, arrived, vi: -1, gone: false }) as unknown as Unit;

describe('who comes first at a fire', () => {
  const fire = { fire: {} } as unknown as Site;

  it('keeps the police back until the engines stand there, or are long overdue', () => {
    const engine = unit(KIND.fireEngine, 200);
    const police = unit(KIND.police, 120);
    const all = [engine, police];
    expect(afterEngines(fire, all, police, 100)).toBe(true);
    expect(police.due).toBe(130);
    expect(afterEngines(fire, all, engine, 100)).toBe(false);
    expect(afterEngines(fire, all, police, 291)).toBe(false);
    engine.arrived = 150;
    expect(afterEngines(fire, all, police, 151)).toBe(false);
  });

  it('is for fires only', () => {
    const police = unit(KIND.police, 120);
    expect(afterEngines({} as Site, [unit(KIND.fireEngine, 200), police], police, 100)).toBe(false);
  });
});
