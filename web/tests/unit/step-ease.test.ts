import { describe, expect, it } from 'vitest';
import { StepEase } from '../../src/render/agents/step-ease';

describe('a step in the road', () => {
  const drive = (E: StepEase, h: (x: number) => number, from: number, to: number) => {
    const ys: number[] = [];
    for (let x = from; x <= to; x += 0.2) {
      E.next();
      ys.push(E.at(0, 7, x, h(x), 0, 1 / 60));
    }
    return ys;
  };
  const steepest = (ys: number[]) => ys.slice(1).reduce((m, y, k) => Math.max(m, Math.abs(y - ys[k]!)), 0);

  it('is taken over some metres and made up for', () => {
    for (const rise of [2, -2]) {
      const ys = drive(new StepEase(4), (x) => (x < 10 ? 0 : rise), 0, 40);
      expect(steepest(ys)).toBeLessThan(0.13);
      expect(ys.at(-1)).toBeCloseTo(rise, 5);
    }
  });
  it('leaves a real slope alone', () => {
    const ys = drive(new StepEase(4), (x) => 0.25 * x, 0, 20);
    expect(ys.at(-1)).toBeCloseTo(5, 1);
  });
  it('is no step when it is another vehicle or another place', () => {
    const E = new StepEase(4);
    drive(E, () => 0, 0, 5);
    E.next();
    expect(E.at(0, 8, 5, 2, 0, 0.02)).toBe(2);
    E.next();
    expect(E.at(0, 8, 300, 9, 0, 0.02)).toBe(9);
  });
});
