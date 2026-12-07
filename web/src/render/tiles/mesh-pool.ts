// A small pool of mesh workers; requests resolve with transferred tile payloads.
import type { WorldEdits } from '../../edits/model';
import type {
  ClipsMessage,
  EditsMessage,
  PassagesMessage,
  TilePayload,
  TileRequest,
  TileResponse,
} from '../worker/protocol';

interface Pending {
  resolve: (t: TilePayload) => void;
  reject: (e: Error) => void;
}

export class MeshPool {
  private readonly workers: Worker[] = [];
  private readonly busy: number[] = [];
  private readonly pending = new Map<number, Pending>();
  private readonly owner = new Map<number, number>();
  private nextId = 1;
  /** Requests wait for the landmark clips, so no tile is meshed before the workers have them. */
  private ready: Promise<void>;

  constructor(
    size: number,
    clips: Promise<Float64Array | null> = Promise.resolve(null),
    edits: Promise<WorldEdits | null> = Promise.resolve(null),
    passages: Promise<Float32Array | null> = Promise.resolve(null),
  ) {
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('../worker/mesh-worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev: MessageEvent<TileResponse>) => this.done(ev.data);
      w.onerror = (ev) => console.error('mesh worker error', ev.message);
      this.workers.push(w);
      this.busy.push(0);
    }
    this.ready = Promise.all([clips, edits, passages]).then(([c, e, p]) => {
      for (const w of this.workers) w.postMessage({ clips: c } satisfies ClipsMessage);
      for (const w of this.workers) w.postMessage({ passages: p } satisfies PassagesMessage);
      if (e) for (const w of this.workers) w.postMessage({ edits: e } satisfies EditsMessage);
    });
  }

  /** New world edits for every tile meshed from now on (messages to a worker keep their order). */
  setEdits(e: WorldEdits): void {
    this.ready = this.ready.then(() => {
      for (const w of this.workers) w.postMessage({ edits: e } satisfies EditsMessage);
    });
  }

  get inFlight(): number {
    return this.pending.size;
  }

  get size(): number {
    return this.workers.length;
  }

  request(url: string, tx: number, tz: number, lod: number): Promise<TilePayload> {
    const id = this.nextId++;
    let wi = 0;
    for (let i = 1; i < this.busy.length; i++) if (this.busy[i]! < this.busy[wi]!) wi = i;
    this.busy[wi]!++;
    this.owner.set(id, wi);
    const msg: TileRequest = { id, url, tx, tz, lod };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      void this.ready.then(() => this.workers[wi]!.postMessage(msg));
    });
  }

  private done(r: TileResponse): void {
    const p = this.pending.get(r.id);
    const wi = this.owner.get(r.id);
    if (wi !== undefined) this.busy[wi]!--;
    this.pending.delete(r.id);
    this.owner.delete(r.id);
    if (!p) return;
    if (r.ok) p.resolve(r.tile);
    else p.reject(new Error(r.error));
  }

  dispose(): void {
    for (const w of this.workers) w.terminate();
  }
}
