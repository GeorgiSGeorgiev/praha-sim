// People stand on their feet (user 2026-12-27: "nobody slides"): the foot on the ground stays where it is at any
// pace, every pose has its own number, and the clothes of a person never hide their build or eat into their look.
import { describe, expect, it } from 'vitest';
import { LOOKS, womanOf } from '../../src/core/skin';
import { Gait } from '../../src/render/agents/gait';
import {
  POSE_DOG,
  POSE_PICK,
  POSE_RUN,
  POSE_THING,
  STEP_M,
  STRIDE,
} from '../../src/render/agents/person-pose';
import { clothGroup } from '../../src/render/agents/person-shape';
import { POSE_PLAY, POSE_RIDE } from '../../src/render/agents/riders';
import { bodyOf, clothesOf, COAT, DRESS, LONG_HAIR, LOOK_SHIFT, SKIRT, TIED_HAIR, WOMAN } from '../../src/render/agents/wardrobe'; // prettier-ignore
import { POSE } from '../../src/render/fx/crowd-props';

describe('how people walk', () => {
  it.each([0.5, 0.8, 1.1, 1.3, 1.6])('at %f m/s the standing foot does not slide', (v) => {
    const g = new Gait(1);
    const dt = 1 / 60;
    for (let k = 0; k < 240; k++) g.at(0, 5, k * v * dt, 0, true, 6.5, 1, dt);
    const was = g.phase[0]!;
    g.at(0, 5, 240 * v * dt, 0, true, 6.5, 1, dt);
    const turned = (g.phase[0]! - was + 2 * Math.PI) % (2 * Math.PI);
    // while it stands (half a turn) a foot goes back by two steps
    const foot = (turned / Math.PI) * 2 * STEP_M * g.step[0]!;
    expect(Math.abs(foot - v * dt) / (v * dt)).toBeLessThan(0.16);
  });

  it('a metre walked is as many steps as fit in it', () => {
    expect((2 * Math.PI) / STRIDE).toBeCloseTo(4 * STEP_M);
  });

  it('no two poses share a number', () => {
    const all = [
      ...Object.values(POSE),
      POSE_DOG,
      POSE_PICK,
      POSE_THING,
      POSE_PLAY,
      POSE_RIDE,
      POSE_RIDE + 1,
    ];
    expect(new Set(all).size).toBe(all.length);
    expect(POSE.run).toBe(POSE_RUN);
  });
});

describe('what people wear', () => {
  const ids = Array.from({ length: 4000 }, (_, k) => k * 7 + 3);
  it('fits the mask, and keeps the look', () => {
    for (const id of ids) {
      const m = bodyOf(id, false) | clothesOf(id);
      expect(m).toBeLessThan(2 ** 23);
      expect((m >> LOOK_SHIFT) & 15).toBeLessThan(LOOKS.length);
      expect((m & WOMAN) !== 0).toBe(womanOf(id));
      if (!womanOf(id)) expect(m & (SKIRT | DRESS | LONG_HAIR | TIED_HAIR)).toBe(0);
    }
  });

  it('skirts for some in summer, coats for many in winter and none in summer', () => {
    const share = (bits: number, warm: number): number =>
      ids.filter((id) => clothesOf(id, womanOf(id), warm) & bits).length / ids.length;
    expect(share(SKIRT | DRESS, 1)).toBeGreaterThan(0.18);
    expect(share(SKIRT | DRESS, 0)).toBeLessThan(0.15);
    expect(share(COAT, 0)).toBeGreaterThan(0.35);
    expect(share(COAT, 1)).toBe(0);
  });

  it('cloth goes with both legs', () => {
    expect(clothGroup(0, 0.5, -0.2)).toBe(1);
    expect(clothGroup(0, 0.5, 0.2)).toBe(2);
    expect(clothGroup(0, 0.5, 0)).toBe(1.5);
    expect(clothGroup(0, 1, 0.2)).toBe(0);
  });
});
