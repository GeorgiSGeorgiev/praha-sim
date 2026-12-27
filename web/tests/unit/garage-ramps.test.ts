// The ramps into underground car parks: the drawn floor is where the cars drive, and nothing of it but the
// parapet, the sign and the rim stands over the street.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GarageRamps, rampShape, type GarageRamp } from '../../src/render/tiles/garage-ramps';
import { onRamp } from '../../src/render/tiles/open-cuts';

const ramp: GarageRamp = {
  x: 100,
  z: 50,
  dx: 0,
  dz: 1,
  len: 16,
  half: 1.9,
  top: 200,
  floor: 196.7,
  beside: [200, 200, 200, 200],
};

describe('garage ramps', () => {
  it('has a floor from the street down to the mouth', () => {
    const g = rampShape(ramp);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.min.y).toBeCloseTo(-3.3, 1);
    expect(b.max.y).toBeCloseTo(3.3, 1); // the sign
    expect(b.max.x).toBeCloseTo(23, 1);
  });

  it('knows which points lie on a ramp, and the mesh stands where the pipeline says', () => {
    const r = new GarageRamps([ramp]);
    expect(onRamp(100, 60)).toBeCloseTo(10);
    expect(onRamp(103, 60)).toBeNaN();
    expect(onRamp(100, 49)).toBeNaN();
    const b = new THREE.Box3().setFromObject(r.mesh);
    expect(b.max.z).toBeCloseTo(73, 1);
    expect(b.min.y).toBeCloseTo(196.7, 1);
    r.dispose();
    expect(onRamp(100, 60)).toBeNaN();
  });
});
