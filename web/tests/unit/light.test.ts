import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { installToneMapping } from '../../src/render/air';
import { vivid } from '../../src/render/light';

describe('light', () => {
  it('puts our tone curve in the slot three keeps for one', () => {
    expect(installToneMapping()).toBe(true);
    expect(installToneMapping()).toBe(true); // twice is harmless
    expect(THREE.ShaderChunk.tonemapping_pars_fragment.match(/vec3 CustomToneMapping/g)).toHaveLength(1);
  });
});

describe('building colours', () => {
  it('keep greys and brightness, lift soft colours, leave strong ones nearly alone', () => {
    const lum = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    expect(vivid([0.4, 0.4, 0.4], 1.38)[0]).toBeCloseTo(0.4);
    const soft = vivid([0.35, 0.2, 0.15], 1.38);
    expect(lum(soft)).toBeCloseTo(lum([0.35, 0.2, 0.15]), 3);
    expect(soft[0] - soft[2]).toBeCloseTo(0.2 * 1.38, 2);
    const strong = vivid([0.46, 0.08, 0.02], 1.38);
    expect(strong[0]).toBeLessThan(0.47);
  });
});
