// The pan test's measuring stick (ARCHITECTURE §7.3b, docs/m4-plan.md): counts agents that appear
// or vanish abruptly in view. A pop-in is a new id that is in the frustum, inside the full-presence
// distance and already more than half visible on its first frame; a pop-out is an id that was like
// that and is gone the next frame without having been marked as leaving. Frames inside a jump fade
// are not counted. Enabled only by tests (it costs a second pass over the agents).
import * as THREE from 'three';
import { FLAG_DRAPE, FLAG_LEAVING, FLAG_UNDERGROUND } from '../../sim/protocol';
import { distancePresence } from './blend';
import type { SimClient } from './sim-client';

export interface PopEvent {
  kind: 'in' | 'out';
  id: number;
  agentKind: number;
  x: number;
  z: number;
  d: number;
  /** Screen position (NDC, −1…1) on the frame it popped, for finding which edge leaks. */
  sx: number;
  sy: number;
}

export class PopCounter {
  enabled = false;
  popIn = 0;
  popOut = 0;
  frames = 0;
  /** Agents fully visible in view on the last counted frame. */
  inView = 0;
  readonly events: PopEvent[] = [];
  private lastId = new Uint32Array(0);
  private lastVis = new Uint8Array(0);
  private lastLeaving = new Uint8Array(0);
  private lastN = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private cam: THREE.Camera | null = null;

  reset(): void {
    this.popIn = this.popOut = this.frames = 0;
    this.events.length = 0;
  }

  update(
    sim: SimClient,
    camera: THREE.PerspectiveCamera,
    draw: number,
    ground: (x: number, z: number) => number,
    global: number,
  ): void {
    if (!this.enabled) return;
    const cap = sim.id.length;
    if (this.lastId.length !== cap) {
      this.lastId = new Uint32Array(cap);
      this.lastVis = new Uint8Array(cap);
      this.lastLeaving = new Uint8Array(cap);
    }
    camera.updateMatrixWorld();
    this.cam = camera;
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    const count = global >= 1;
    if (count) this.frames++;
    let inView = 0;
    const n = Math.max(sim.n, this.lastN);
    for (let s = 0; s < n; s++) {
      const id = s < sim.n ? sim.id[s]! : 0;
      const prev = this.lastId[s]!;
      if (prev && prev !== id && this.lastVis[s] && !this.lastLeaving[s] && count) {
        this.popOut++;
        this.event('out', prev, sim.kind[s]!, s, sim);
      }
      let vis = 0;
      if (id && !(sim.flags[s]! & FLAG_UNDERGROUND)) {
        const o = s * 4;
        const x = sim.pos[o]!;
        const z = sim.pos[o + 2]!;
        const y = sim.flags[s]! & FLAG_DRAPE ? ground(x, z) : sim.pos[o + 1]!;
        if (!Number.isNaN(y)) {
          this.p.set(x, y + 1, z);
          const d = this.p.distanceTo(camera.position);
          const f = sim.presence[s]! * distancePresence(d, draw);
          if (d < draw * 0.75 && f > 0.5 && this.frustum.containsPoint(this.p)) {
            vis = 1;
            inView++;
            if (prev !== id && count) {
              this.popIn++;
              this.event('in', id, sim.kind[s]!, s, sim, d);
            }
          }
        }
      }
      this.lastId[s] = id;
      this.lastVis[s] = vis;
      this.lastLeaving[s] = id && sim.flags[s]! & FLAG_LEAVING ? 1 : 0;
    }
    this.lastN = sim.n;
    if (count) this.inView = inView;
  }

  private event(kind: 'in' | 'out', id: number, agentKind: number, s: number, sim: SimClient, d = 0): void {
    if (this.events.length >= 50) return;
    // 'in': p is the agent's point; 'out': the slot's last known ground point (approximate height)
    if (kind === 'out') this.p.set(sim.pos[s * 4]!, this.p.y, sim.pos[s * 4 + 2]!);
    const sp = this.p.clone().project(this.cam!);
    this.events.push({
      kind,
      id,
      agentKind,
      x: Math.round(sim.pos[s * 4]!),
      z: Math.round(sim.pos[s * 4 + 2]!),
      d: Math.round(d),
      sx: +sp.x.toFixed(2),
      sy: +sp.y.toFixed(2),
    });
  }
}
