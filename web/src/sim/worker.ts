// Simulation worker shell: messages in, a 10 Hz fixed tick, transferable snapshots out.
import { SimCore } from './core';
import { TICK_MS, type MainToSim, type SimToMain } from './protocol';
import type { Change } from './region/diff';
import type { FromHelper } from './region/grow-worker';
import { createSystems } from './registry';

const core = new SimCore(createSystems);
const post = (m: SimToMain, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(m, transfer);
let last = 0;
/** More of the city, on its way from the helper, and all there: taken over between two ticks. */
let changes: Change[] = [];
let ripe: { changes: Change[]; n: number } | null = null;
// messages are handled in order, so a clock or window message never overtakes the init
let queue: Promise<void> = Promise.resolve();

self.onmessage = (ev: MessageEvent<MainToSim>) => {
  const msg = ev.data;
  if (msg.t === 'grow-port') {
    msg.port.onmessage = (e: MessageEvent<FromHelper>) => {
      const m = e.data;
      if ('part' in m) changes = changes.concat(m.part);
      else {
        ripe = { changes, n: m.n };
        changes = [];
      }
    };
    return;
  }
  queue = queue
    .then(async () => {
      for (const out of await core.handle(msg)) post(out);
      if (msg.t === 'init' && core.world) {
        last = performance.now();
        setInterval(tick, TICK_MS);
      }
    })
    .catch((err: unknown) => post({ t: 'error', message: String(err) }));
};

function tick(): void {
  const now = performance.now();
  if (ripe && core.settled()) {
    const ok = ripe.n === core.lasting;
    const lost = ok ? core.grow(ripe.changes) : [];
    ripe = null;
    if (lost.length) console.warn('places lost while the region grew', lost.slice(0, 20));
    post({ t: 'grown', ok, lost: lost.length, ms: performance.now() - now });
  }
  const out = core.step(Math.min(now - last, 1000), () => performance.now());
  last = now;
  if (out && out.t === 'snap') post(out, [out.buf]);
}
