// Cars and people beside a bridge's end (render/agents/on-ground.ts): along the street, not down the quay wall.
import { describe, expect, it } from 'vitest';
import { onGround } from '../../src/render/agents/on-ground';
import type { NetworkData } from '../../src/sim/data/network';
import { heightOf, linkPoint, NEAR_LEN, VF_DECK, VF_LEVEL, type Links } from '../../src/sim/traffic/links';

describe('height beside a bridgehead', () => {
  it('follows the street running down from the deck', () => {
    expect(onGround(200, 200)).toBe(200);
    expect(onGround(199.4, 200)).toBe(199.4);
    expect(onGround(203, 200)).toBe(203); // ground above the deck: no lift
  });

  it('stays on the deck where the ground drops away', () => {
    expect(onGround(196, 200)).toBeCloseTo(200, 6);
    expect(onGround(190, 200)).toBeCloseTo(200, 6);
  });

  it('has no jump between the two', () => {
    for (let g = 200; g > 195; g -= 0.01)
      expect(Math.abs(onGround(g, 200) - onGround(g - 0.01, 200))).toBeLessThan(0.05);
  });
});

describe('how far a height reaches on along a street', () => {
  /** 60 m straight on; its first 20 m have a height (200 m), given as `flag` says. */
  const at = (flag: number, s: number): number => {
    const net = {
      vertStart: Uint32Array.of(0, 4),
      vx: Float32Array.of(0, 10, 20, 60),
      vz: new Float32Array(4),
      vy: Float32Array.of(200, 200, 200, NaN),
      vflags: Uint8Array.of(flag, flag, flag, 0),
    } as unknown as NetworkData;
    const links = {
      vd: Float32Array.of(0, 10, 20, 60),
      ms: new Float32Array(8).map((_, i) => i % 2),
      me: new Float32Array(8).map((_, i) => i % 2),
      hf: new Float32Array(4),
      hb: new Float32Array(4),
      length: Float32Array.of(60, 60),
    } as unknown as Links;
    const pt = new Float64Array(NEAR_LEN);
    linkPoint(net, links, 0, s, 0, 0, pt);
    return heightOf(pt);
  };
  it('a deck is still known some metres past its end', () => {
    expect(at(VF_DECK, 30)).toBeCloseTo(200);
    expect(at(VF_DECK, 50)).toBe(0);
  });
  it("a hill street's own height is not: cars floated 4 m over the street going down", () => {
    expect(at(VF_LEVEL, 10)).toBeCloseTo(200);
    expect(at(VF_LEVEL, 30)).toBe(0);
  });
});
