// View culling for agents (M5 part 1, frame time): the layer used to draw every agent within the draw
// distance all round the camera, behind it and in the sim's buffer too (thousands of instances in the
// colour and shadow passes, and a ground sample each). The test is the camera frustum grown by a
// margin, over a vertical span of heights: draped agents get their height only after it.
import * as THREE from 'three';

/** Scene heights (m above sea level) any agent can stand at in the city: the river to the hilltops and decks. */
const Y_LO = 140;
const Y_HI = 460;

export class AgentCull {
  private readonly m = new THREE.Matrix4();
  private readonly f = new THREE.Frustum();
  /** Six planes: normal x, y, z and constant. */
  private readonly p = new Float64Array(24);

  /** Takes the camera's frustum for this frame. */
  set(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.f.setFromProjectionMatrix(this.m);
    for (let i = 0; i < 6; i++) {
      const pl = this.f.planes[i]!;
      this.p[4 * i] = pl.normal.x;
      this.p[4 * i + 1] = pl.normal.y;
      this.p[4 * i + 2] = pl.normal.z;
      this.p[4 * i + 3] = pl.constant;
    }
  }

  /** Some point of the vertical span at (x, z) lies within `margin` m of the frustum. */
  near(x: number, z: number, margin: number): boolean {
    const p = this.p;
    for (let i = 0; i < 24; i += 4) {
      const ny = p[i + 1]!;
      const d = p[i]! * x + p[i + 2]! * z + p[i + 3]! + (ny > 0 ? ny * Y_HI : ny * Y_LO);
      if (d < -margin) return false;
    }
    return true;
  }
}
