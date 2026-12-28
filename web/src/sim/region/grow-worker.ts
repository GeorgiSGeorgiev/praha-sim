// The helper that works out what a larger region changes (grow.ts), off the simulation's own thread. It hands the
// result straight to the simulation (`port`), one order after the other.
import type { Change } from './diff';
import { Grower, parcel, type GrowOrder } from './grow';

/** What the simulation gets from the helper: parts of the changes, then the end of them. */
export type FromHelper = { part: Change[] } | { n: number };

const PART = 800;
const grower = new Grower();
let port: MessagePort | null = null;
let queue: Promise<void> = Promise.resolve();

self.onmessage = (ev: MessageEvent<{ port: MessagePort } | GrowOrder>) => {
  const m = ev.data;
  if ('port' in m) {
    port = m.port;
    return;
  }
  queue = queue
    .then(async () => {
      const changes = await grower.grow(m);
      // (in parts: the simulation reads one a tick)
      for (let i = 0; i < changes.length; i += PART) {
        const part = changes.slice(i, i + PART);
        port?.postMessage({ part }, parcel(part));
      }
      port?.postMessage({ n: m.n });
    })
    .catch((err: unknown) => (self as unknown as Worker).postMessage({ error: String(err) }));
};
