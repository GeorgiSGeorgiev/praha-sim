// The pan test's measuring stick (ARCHITECTURE §7.3b, docs/m4-plan.md): counts agents that appear
// or vanish abruptly in view. A pop-in is a new id that is in the frustum, inside the full-presence
// distance and already more than half visible on its first frame; a pop-out is an id that was like
// that and is gone the next frame without having been marked as leaving. Frames inside a jump fade
// are not counted. Enabled only by tests (it costs a second pass over the agents).
import * as THREE from 'three';
import { drapeLift } from '../surface';
import { onGround } from './on-ground';
import { FLAG_DRAPE, FLAG_LEAVING, FLAG_UNDERGROUND, LEAVE_TICKS } from '../../sim/protocol';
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
  /** Sim tick of the snapshot shown. */
  tick: number;
  /** Agent slot and its flags on that frame (tools: what kind of spawn it was). */
  slot: number;
  flags: number;
}

export class PopCounter {
  enabled = false;
  popIn = 0;
  popOut = 0;
  frames = 0;
  /** Agents fully visible in view on the last counted frame. */
  inView = 0;
  /** Frames not counted because the sim ran more than a whole leave fade since the last one. */
  gapFrames = 0;
  /** Per agent kind: agent-frames fully visible in view over the counted frames (new kinds are seen). */
  readonly seenKind = new Uint32Array(256);
  readonly events: PopEvent[] = [];
  private lastId = new Uint32Array(0);
  private lastVis = new Uint8Array(0);
  private lastLeaving = new Uint8Array(0);
  /** Per slot: kind and point (x, y, z) of the agent on the last frame, for reporting pop-outs. */
  private lastKind = new Uint8Array(0);
  private lastPos = new Float32Array(0);
  private lastN = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private cam: THREE.Camera | null = null;
  private tick = 0;

  reset(): void {
    this.popIn = this.popOut = this.frames = this.gapFrames = 0;
    this.events.length = 0;
    this.seenKind.fill(0);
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
      this.lastKind = new Uint8Array(cap);
      this.lastPos = new Float32Array(cap * 3);
    }
    camera.updateMatrixWorld();
    this.cam = camera;
    // a frame gap longer than a leave fade (a stalled software-rendered frame on CI) cannot show
    // any fade, so such a frame says nothing about pops
    const first = this.tick === 0;
    const gap = !first && sim.tick - this.tick >= LEAVE_TICKS - 2;
    this.tick = sim.tick;
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    // the first frame has nothing to compare with: everything on screen would count as new
    const count = global >= 1 && !gap && !first;
    if (gap && global >= 1) this.gapFrames++;
    if (count) this.frames++;
    let inView = 0;
    const n = Math.max(sim.n, this.lastN);
    for (let s = 0; s < n; s++) {
      const id = s < sim.n ? sim.id[s]! : 0;
      const prev = this.lastId[s]!;
      if (prev && prev !== id && this.lastVis[s] && !this.lastLeaving[s] && count) {
        this.popOut++;
        const o = s * 3;
        this.p.set(this.lastPos[o]!, this.lastPos[o + 1]!, this.lastPos[o + 2]!);
        this.event('out', prev, this.lastKind[s]!, this.p.distanceTo(camera.position), s, 0);
      }
      let vis = 0;
      if (id && !(sim.flags[s]! & FLAG_UNDERGROUND)) {
        const o = s * 4;
        const x = sim.pos[o]!;
        const z = sim.pos[o + 2]!;
        const y =
          sim.flags[s]! & FLAG_DRAPE
            ? onGround(ground(x, z) + drapeLift(sim.kind[s]!), sim.pos[o + 1]!)
            : sim.pos[o + 1]!;
        if (!Number.isNaN(y)) {
          this.p.set(x, y + 1, z);
          const d = this.p.distanceTo(camera.position);
          const f = sim.presence[s]! * distancePresence(d, draw);
          if (d < draw * 0.75 && f > 0.5 && this.frustum.containsPoint(this.p)) {
            vis = 1;
            inView++;
            if (count) this.seenKind[sim.kind[s]!]!++;
            if (prev !== id && count) {
              this.popIn++;
              this.event('in', id, sim.kind[s]!, d, s, sim.flags[s]!);
            }
          }
        }
      }
      this.lastId[s] = id;
      this.lastVis[s] = vis;
      this.lastLeaving[s] = id && sim.flags[s]! & FLAG_LEAVING ? 1 : 0;
      if (vis) {
        this.lastKind[s] = sim.kind[s]!;
        this.lastPos[s * 3] = this.p.x;
        this.lastPos[s * 3 + 1] = this.p.y;
        this.lastPos[s * 3 + 2] = this.p.z;
      }
    }
    this.lastN = sim.n;
    if (count) this.inView = inView;
  }

  /** Records an event at the point in `p` (the agent's point; for 'out', its last visible one). */
  private event(
    kind: 'in' | 'out',
    id: number,
    agentKind: number,
    d: number,
    slot: number,
    flags: number,
  ): void {
    if (this.events.length >= 50) return;
    const sp = this.p.clone().project(this.cam!);
    this.events.push({
      kind,
      id,
      agentKind,
      x: Math.round(this.p.x),
      z: Math.round(this.p.z),
      d: Math.round(d),
      sx: +sp.x.toFixed(2),
      sy: +sp.y.toFixed(2),
      tick: this.tick,
      slot,
      flags,
    });
  }
}
