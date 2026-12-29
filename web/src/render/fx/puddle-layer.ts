// Puddles of burst water mains (M6 Part 6): a flat translucent disc on the street per burst, its
// radius from the event board (sim/events/water-main.ts). The radius eases to its target, so a puddle
// grows in and shrinks away when the main is repaired (no pop). One instanced draw while any is shown.
import * as THREE from 'three';
import { EVENT, type SimEvent } from '../../sim/protocol';
import type { TileManager } from '../tiles/tile-manager';
import { ROAD_LIFT } from '../surface';

const CAP = 8;
/** Radius easing (m/s). */
const EASE_M = 6;

interface Puddle {
  id: number;
  x: number;
  z: number;
  y: number;
  r: number;
  target: number;
}

export class PuddleLayer {
  private readonly mesh: THREE.InstancedMesh;
  private readonly list: Puddle[] = [];
  private rev = -1;
  private readonly m = new THREE.Matrix4();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
  ) {
    const geo = new THREE.CircleGeometry(1, 40);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshPhongMaterial({
      color: 0x4d5a5c,
      specular: 0x99aabb,
      shininess: 80,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    // an uneven, soft edge (it was a hard dark disc)
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vDisc;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDisc = position.xz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vDisc;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
  float an = atan(vDisc.y, vDisc.x);
  float rim = 0.84 + 0.07 * sin(an * 3.0 + 1.0) + 0.05 * sin(an * 7.0) + 0.03 * sin(an * 13.0 + 2.0);
  diffuseColor.a *= 1.0 - smoothstep(rim - 0.14, rim, length(vDisc));`,
        );
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, CAP);
    this.mesh.name = 'fx-puddles';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  update(dt: number, events: readonly SimEvent[], rev: number): void {
    if (rev !== this.rev) {
      this.rev = rev;
      for (const p of this.list) p.target = 0;
      for (const e of events) {
        if (e.kind !== EVENT.waterMain) continue;
        let p = this.list.find((q) => q.id === e.id);
        if (!p) {
          if (this.list.length >= CAP) continue;
          p = { id: e.id, x: e.x, z: e.z, y: NaN, r: 0, target: 0 };
          this.list.push(p);
        }
        p.target = e.items[0] ?? 0;
      }
    }
    if (!this.list.length) return;
    let n = 0;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const p = this.list[k]!;
      p.r += Math.sign(p.target - p.r) * Math.min(Math.abs(p.target - p.r), EASE_M * dt);
      if (p.r <= 0 && p.target <= 0) {
        this.list.splice(k, 1);
        continue;
      }
      // (every time: finer ground may have come in under it)
      const g = this.tiles.heightAt(p.x, p.z);
      if (!Number.isNaN(g)) p.y = g + ROAD_LIFT + 0.03;
      if (Number.isNaN(p.y)) continue;
      this.m.makeScale(p.r, 1, p.r).setPosition(p.x, p.y, p.z);
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
