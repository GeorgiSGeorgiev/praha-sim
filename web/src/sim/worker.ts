// Simulation worker shell: messages in, a 10 Hz fixed tick, transferable snapshots out.
import { SimCore } from './core';
import { TICK_MS, type MainToSim, type SimToMain } from './protocol';
import { createSystems } from './registry';

const core = new SimCore(createSystems);
const post = (m: SimToMain, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(m, transfer);
let last = 0;
// messages are handled in order, so a clock or window message never overtakes the init
let queue: Promise<void> = Promise.resolve();

self.onmessage = (ev: MessageEvent<MainToSim>) => {
  const msg = ev.data;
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
  const out = core.step(Math.min(now - last, 1000), () => performance.now());
  last = now;
  if (out && out.t === 'snap') post(out, [out.buf]);
}
