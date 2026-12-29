// Loads the zoo when the camera comes near it, once; until then it costs nothing but this.
import type { ZooLayer, ZooNow, ZooWorld } from './layer';
import type { ZooFile } from './data';

/** The middle of the zoo, and how near the camera has to come (m). */
const MIDDLE = [-1140, -3390] as const;
const COME_M = 2600;

export class ZooGate {
  layer: ZooLayer | null = null;
  private asked = false;
  private gone = false;

  constructor(
    private readonly world: ZooWorld,
    private readonly url: string | undefined,
  ) {}

  update(now: ZooNow): void {
    if (this.layer) return this.layer.update(now);
    if (this.asked || !this.url) return;
    const p = now.camera.position;
    if (Math.hypot(p.x - MIDDLE[0], p.z - MIDDLE[1]) > COME_M) return;
    this.asked = true;
    void Promise.all([
      import('./layer'),
      fetch(this.url).then((r) =>
        r.ok ? (r.json() as Promise<ZooFile>) : Promise.reject(new Error(`HTTP ${r.status}`)),
      ),
    ])
      .then(([m, zoo]) => {
        if (!this.gone && zoo.version === 1) this.layer = new m.ZooLayer(zoo, this.world);
      })
      .catch((err) => console.warn('zoo not loaded', err));
  }

  /** Nothing of it is on its way. */
  get idle(): boolean {
    return !this.asked || (!!this.layer && this.layer.idle);
  }

  stats(): Record<string, unknown> {
    return this.layer?.stats() ?? {};
  }

  dispose(): void {
    this.gone = true;
    this.layer?.dispose();
  }
}
