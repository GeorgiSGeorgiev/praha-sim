// Agents in the app: the simulation worker client, the agent layer, and the camera window sent to
// the worker. app.ts calls update() once per frame.
import * as THREE from 'three';
import type { Catalog } from '../../data/catalog';
import type { Tier } from '../../core/tier';
import type { SimView } from '../../sim/protocol';
import { AgentLayer } from './agent-layer';
import { SimClient } from './sim-client';

/** Fixed seed: the same URL shows the same traffic (determinism, sim-system skill). */
const SIM_SEED = 0x50524148; // "PRAH"

export class Agents {
  readonly sim: SimClient;
  layer: AgentLayer | null = null;
  private readonly view: SimView = { quad: [0, 0, 0, 0, 0, 0, 0, 0], camX: 0, camZ: 0, camY: 0, draw: 0 };

  constructor(
    catalog: Catalog,
    private readonly tier: Tier,
    private readonly scene: THREE.Scene,
    time: number,
    speed: number,
  ) {
    const g = catalog.index.globals as Record<string, string | undefined>;
    const abs = (f: string | undefined) => (f ? new URL(catalog.base + f, document.baseURI).href : undefined);
    this.sim = new SimClient(
      SIM_SEED,
      tier.agentBudget,
      { network: abs(g.network), transit: abs(g.transit), macro: abs(g.macro), peds: abs(g.peds) },
      time,
      speed,
    );
  }

  /** Fill the shared view from the footprint corners and the camera. */
  private setView(corners: [number, number][], camera: THREE.Camera): SimView {
    for (let i = 0; i < 4; i++) {
      this.view.quad[2 * i] = corners[i]![0];
      this.view.quad[2 * i + 1] = corners[i]![1];
    }
    this.view.camX = camera.position.x;
    this.view.camY = camera.position.y;
    this.view.camZ = camera.position.z;
    this.view.draw = this.tier.agentDistance;
    return this.view;
  }

  update(
    now: number,
    time: number,
    speed: number,
    footprint: () => [number, number][],
    camera: THREE.PerspectiveCamera,
    viewportHeight: number,
  ): void {
    const sim = this.sim;
    if (!sim.ready) return;
    if (!this.layer) {
      this.layer = new AgentLayer(sim.capacity, {
        draw: this.tier.agentDistance,
        modelDist: this.tier.agentModelDistance,
      });
      this.scene.add(this.layer.mesh, this.layer.points);
    }
    if (sim.due(now)) sim.send(now, time, speed, this.setView(footprint(), camera));
    sim.update(now);
    this.layer.update(sim, camera, viewportHeight);
  }

  /** Pre-seed a jump target before the camera flies there (search, teleport). */
  jump(corners: [number, number][], camera: THREE.Camera): void {
    if (this.sim.ready) this.sim.jump(this.setView(corners, camera));
  }

  dispose(): void {
    this.sim.dispose();
    this.layer?.dispose();
  }
}
