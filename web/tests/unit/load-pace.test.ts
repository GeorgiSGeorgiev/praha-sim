import { describe, expect, it } from 'vitest';
import { LoadPace } from '../../src/core/load-pace';

/** Frames until `end` ms: a drawn one takes `cost`, one without a picture 16 ms. How many were drawn, and the time for it. */
function load(cost: number, end: number): { drawn: number; frames: number; spent: number } {
  const pace = new LoadPace();
  let [t, drawn, frames] = [0, 0, 0];
  for (; t < end; frames++) {
    const d = pace.draws(t);
    if (d) drawn++;
    t += d ? cost : 16;
  }
  return { drawn, frames, spent: drawn * cost };
}

describe('the pace of loading', () => {
  it('draws every frame where pictures come quickly', () => {
    const { drawn, frames } = load(33, 10_000);
    expect(drawn).toBe(frames);
  });

  it('leaves most of the time to the loading where a picture takes long, and still shows it grow', () => {
    const { drawn, spent } = load(1500, 60_000);
    expect(spent / 60_000).toBeLessThan(0.3);
    expect(drawn).toBeGreaterThan(8);
  });

  it('draws again at once when pictures get quick', () => {
    const pace = new LoadPace();
    expect(pace.draws(0)).toBe(true);
    expect(pace.draws(400)).toBe(false);
    expect(pace.draws(1599)).toBe(false);
    expect(pace.draws(1600)).toBe(true);
    for (let t = 1616; t < 2000; t += 16) expect(pace.draws(t)).toBe(true);
  });
});
