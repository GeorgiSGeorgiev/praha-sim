import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { exposureAt, installToneMapping } from '../../src/render/light';
import { treeGeometry } from '../../src/render/tiles/tree-shape';

describe('light', () => {
  it('puts our tone curve in the slot three keeps for one', () => {
    expect(installToneMapping()).toBe(true);
    expect(installToneMapping()).toBe(true); // twice is harmless
    expect(THREE.ShaderChunk.tonemapping_pars_fragment.match(/vec3 CustomToneMapping/g)).toHaveLength(1);
  });

  it('opens up for a low sun, without a jump', () => {
    expect(exposureAt(16)).toBeGreaterThan(exposureAt(60) + 0.3);
    for (let a = -20; a < 65; a += 0.125) {
      expect(Math.abs(exposureAt(a + 0.125) - exposureAt(a))).toBeLessThan(0.01);
      expect(exposureAt(a)).toBeGreaterThanOrEqual(1.1);
    }
  });

  it('keeps the near tree within its size', () => {
    const p = treeGeometry().getAttribute('position');
    expect(p.count / 3).toBeLessThan(230);
    for (let i = 0; i < p.count; i++) {
      expect(p.getY(i)).toBeGreaterThanOrEqual(0);
      expect(p.getY(i)).toBeLessThan(1.1);
      expect(Math.hypot(p.getX(i), p.getZ(i))).toBeLessThan(0.5);
    }
  });
});
