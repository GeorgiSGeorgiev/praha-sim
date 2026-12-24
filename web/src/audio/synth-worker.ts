// Makes the sounds away from the page, one at a time, so no frame waits for them.
import { bell, make, type SoundName } from './synth';

self.onmessage = (ev: MessageEvent<{ name: string; hz?: number }>) => {
  const { name, hz } = ev.data;
  const a = hz ? bell(hz) : make(name as SoundName);
  (self as unknown as Worker).postMessage({ name, a }, [a.buffer]);
};
