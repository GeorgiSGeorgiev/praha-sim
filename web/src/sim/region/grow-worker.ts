// The helper that works out what a larger region changes (grow.ts), off the simulation's own thread. It hands the
// result straight to the simulation (`port`), one order after the other.
import { Grower, parcel, type GrowOrder } from './grow';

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
      port?.postMessage({ changes }, parcel(changes));
    })
    .catch((err: unknown) => (self as unknown as Worker).postMessage({ error: String(err) }));
};
