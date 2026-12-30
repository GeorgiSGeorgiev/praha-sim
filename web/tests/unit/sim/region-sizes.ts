// For the tests of the growing region: which tables still have the size they had before it.
import type { SimCore } from '../../../src/sim/core';

/** The sizes tables about the streets and footways have. */
export function sizes(core: SimCore): { dims: Set<number> } {
  type Net = { edgeFrom: { length: number }; nodeX: { length: number } };
  const s = (core.root() as { s: Record<string, { net?: Net; data?: { net?: Net } }> }).s;
  const dims = new Set<number>();
  for (const net of [s.traffic!.net!, s.peds!.data!.net!])
    for (const n of [net.edgeFrom.length, net.nodeX.length]) for (const k of [1, 2, 3, 4]) dims.add(k * n);
  return { dims };
}

/** Where a table still has one of these sizes. */
export function ofSize(core: SimCore, dims: Set<number>): string[] {
  const out: string[] = [];
  const seen = new Set<object>();
  const walk = (o: unknown, path: string): void => {
    if (o === null || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (ArrayBuffer.isView(o)) {
      if (dims.has((o as Uint8Array).length)) out.push(path);
    } else if (o instanceof Map) for (const [k, v] of o) walk(v, `${path}.${String(k)}`);
    else for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
  };
  walk(core.root(), '');
  return out;
}
