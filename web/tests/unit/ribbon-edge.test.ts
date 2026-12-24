// The edges of streets and paths beside retaining walls (render/worker/ribbons.ts edgeHeight).
import { describe, expect, it } from 'vitest';
import { edgeHeight } from '../../src/render/worker/ribbons';

describe('edge of a way', () => {
  it('follows the ground on a slope', () => {
    expect(edgeHeight(200, 200.8, 1)).toBe(200.8);
    expect(edgeHeight(200, 199.9, 1)).toBe(199.9);
  });

  it('does not climb the wall beside it, nor sag into a pit', () => {
    expect(edgeHeight(192, 195.5, 1)).toBe(192);
    expect(edgeHeight(200, 196, 1)).toBeCloseTo(199.78);
  });
});
