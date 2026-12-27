// Tells the agents of every fly-to, so they are seeded at its destination before it lands.
import * as THREE from 'three';
import type { Agents } from './agents';
import { simFootprint } from './agents/footprint';
import type { CameraRig } from './camera';

export function flightWatch(
  rig: CameraRig,
  agents: Agents,
  groundAt: (x: number, z: number) => number,
): (now: number) => void {
  // a fly-to's destination view, for seeding agents there before landing
  const destCam = new THREE.PerspectiveCamera();
  let wasFlying = false;
  let seenFlight = 0;
  return (now: number): void => {
    // by take-off count, not by seeing the flight in progress: a stalled frame can land it unseen
    const f = rig.lastFlight();
    if (f && f.seq !== seenFlight) {
      seenFlight = f.seq;
      destCam.copy(rig.camera);
      destCam.position.copy(f.to.pos);
      destCam.lookAt(f.to.target);
      destCam.updateMatrixWorld();
      agents.beginFlight(
        now,
        f.from.target,
        f.to.target,
        simFootprint(destCam, f.to.target.y, groundAt),
        f.to.pos,
      );
      wasFlying = true;
    }
    if (wasFlying && !rig.flying) {
      agents.endFlight(now);
      wasFlying = false;
    }
  };
}

/** The camera is at another place from one picture to the next (a flyover's soft cut): agents are seeded there. */
export function landAt(
  rig: CameraRig,
  agents: Agents,
  groundAt: (x: number, z: number) => number,
): () => void {
  const from = new THREE.Vector3(Infinity, 0, 0);
  return (): void => {
    const now = performance.now();
    const to = rig.controls.target;
    rig.camera.updateMatrixWorld();
    agents.beginFlight(now, from, to, simFootprint(rig.camera, to.y, groundAt), rig.camera.position);
    agents.endFlight(now);
  };
}
