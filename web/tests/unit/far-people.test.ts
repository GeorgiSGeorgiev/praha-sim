// Whoever is drawn, near or far, stands in the light of the hour (user 2026-12-28: far people shone at night).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AgentLayer } from '../../src/render/agents/agent-layer';
import { HIGH, FarPeople } from '../../src/render/agents/far-people';

describe('agents far away', () => {
  it('every level of detail takes the lights of the scene', () => {
    const layer = new AgentLayer(8, { draw: 1000, modelDist: 320, vehicleDist: 320 });
    // (drops of water have no level of detail)
    for (const o of layer.objects()) {
      if (o.name === 'sweeper-spray') continue;
      const m = (o as THREE.Mesh).material as THREE.Material & { lights?: boolean };
      expect(m instanceof THREE.MeshLambertMaterial || m.lights === true, o.name).toBe(true);
      expect(m.toneMapped, o.name).toBe(true);
    }
    layer.dispose();
  });

  it('one point a person, at half their height, faded by the same noise', () => {
    const f = new FarPeople(4);
    const look = new Float32Array([1, 0, 0, 0, 1, 0]);
    f.begin(1000);
    f.push(3, 10, -2, look, 1, look, 0, 0.25, 0.9995);
    f.commit();
    const g = f.points.geometry;
    expect(g.drawRange.count).toBe(1);
    expect(g.getAttribute('position').getY(0)).toBeCloseTo(10 + HIGH / 2, 4);
    expect([0, 1, 2].map((k) => g.getAttribute('color').array[k])).toEqual([0, 1, 0]);
    expect([...g.getAttribute('aRange').array].slice(0, 2)).toEqual([0.25, 1]);
    f.dispose();
  });
});
