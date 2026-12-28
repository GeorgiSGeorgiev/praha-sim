// The simulation's region grows while it runs (sim/region/): the streets that come are those of a city built in one
// go, and whoever is in the streets already drives and walks on. Skipped without the built data.
import { describe, expect, it } from 'vitest';
import type { LineEdit } from '../../../src/edits/lines';
import type { SimCore } from '../../../src/sim/core';
import { FLAG_JUMP, FLAG_LEAVING, PROTOCOL_VERSION, type MainToSim } from '../../../src/sim/protocol';
import { difference } from '../../../src/sim/region/diff';
import { emptyCity, Grower, parcel } from '../../../src/sim/region/grow';
import { squareAt, squareCorner } from '../../../src/sim/region/squares';
import { hasPilot, pilotFetch, pilotIndex, pilotUrls } from '../pilot';

const T = Date.UTC(2026, 11, 16, 16, 0, 0);
const init = (region: number[][]): Extract<MainToSim, { t: 'init' }> => ({
  t: 'init',
  v: PROTOCOL_VERSION,
  seed: 1,
  budget: { vehicles: 1200, peds: 700, parked: 900 },
  data: { ...pilotUrls(), region },
  time: T,
  speed: 1,
});
const all = (): number[] => Object.keys(pilotIndex().squares!.bytes).map(Number);
const within = (q: number, r: number): boolean => {
  const [x, z] = squareCorner(q);
  return Math.hypot(x + 500, z + 500) < r;
};
const view = (x: number, z: number): MainToSim => {
  const poly = [x - 400, z - 400, x + 400, z - 400, x + 400, z + 400, x - 400, z + 400];
  return { t: 'window', view: { poly, camX: x, camZ: z + 300, camY: 200, draw: 900 } };
};

describe.skipIf(!hasPilot)('the region grows', () => {
  it('to the city built in one go, and the streets stay alive', { timeout: 240_000 }, async () => {
    const near = all().filter((q) => within(q, 2000));
    const more = all().filter((q) => !within(q, 2000) && within(q, 3300));
    const back = pilotFetch();
    try {
      const said: MainToSim[] = [{ t: 'projects', done: ['dvorecky-most'] }];
      const grower = new Grower();
      const changes = await grower.grow({ init: init([near]), said, n: 1, add: more });
      const sent = structuredClone(changes, { transfer: parcel(changes) as ArrayBuffer[] });
      // an empty city takes them over: it is the larger one, table for table
      const small = await emptyCity(init([near]), said, [near]);
      const large = await emptyCity(init([near]), said, [near, more]);
      expect(small.grow(structuredClone(sent))).toEqual([]);
      small.world!.tick = large.world!.tick;
      const left = difference(small.root(), large.root()).map((c) => c.p.join('.'));
      // (counted up by the growth itself, or milliseconds; the noise is worked out again)
      expect(
        left.filter((p) => !/\.(rev|panelRev|railMs|prof|solid)$|^s\.mood\.|^w\.agents/.test(p)),
      ).toEqual([]);

      // … also when the player has drawn a street meanwhile
      const drawn = await emptyCity(init([near]), said, [near]);
      const line: LineEdit = { op: 'add', kind: 'road', cls: 6, w: 6, pts: [-60, -40, 60, -40] };
      await drawn.handle({ t: 'edits', lines: [line] });
      for (let i = 0; i < 60; i++) drawn.step(0);
      expect(drawn.grow(structuredClone(sent))).toEqual([]);
      const net = (c: SimCore): number =>
        (c.root() as { s: { traffic: { net: { edgeFrom: unknown[] } } } }).s.traffic.net.edgeFrom.length;
      expect(net(drawn)).toBeGreaterThan(net(large));
      for (let i = 0; i < 60; i++) drawn.step(0);
      await drawn.handle({ t: 'edits', lines: [] });
      for (let i = 0; i < 60; i++) drawn.step(0);
      drawn.world!.tick = large.world!.tick;
      const rest = difference(drawn.root(), large.root()).map((c) => c.p.join('.'));
      // (its clocks have run on; the streets and all that is worked out about them must be the same)
      const streets = /^s\.traffic\.(net|links|junctions|moves|path|tracks|gates|demand|base|parking\.[^t])/;
      expect(rest.filter((p) => streets.test(p) && !p.endsWith('.rev'))).toEqual([]);

      // a running one: who is there goes on
      const live = await emptyCity(init([near]), said, [near]);
      await live.handle(view(0, 0));
      const tick = async (n: number): Promise<void> => {
        for (let i = 0; i < n; i++) live.step(100);
      };
      await tick(100);
      // … with all kinds of things going on
      await live.handle({ t: 'flood', q: 4500 });
      await live.handle({ t: 'accident', x: 0, z: 0 });
      await live.handle({ t: 'fire', x: 100, z: 100 });
      await live.handle({ t: 'waterMain', x: -100, z: 0 });
      await live.handle({ t: 'close', line: [200, 0, 400, 0], hw: 20, modes: 3, reason: 1 });
      await tick(100);
      await live.handle({ t: 'flood', q: 100 });
      await tick(20);
      const old = sizes(live);
      const A = live.world!.agents;
      const here = (): Map<number, [number, number]> => {
        const m = new Map<number, [number, number]>();
        for (let s = 0; s < A.count; s++)
          if (A.owner[s] && !(A.flags[s]! & FLAG_LEAVING))
            m.set(A.id[s]!, [A.pos[4 * s]!, A.pos[4 * s + 2]!]);
        return m;
      };
      const before = here();
      expect(before.size).toBeGreaterThan(800);
      expect(live.grow(sent)).toEqual([]);
      const now = here();
      const stay = sizes(live);
      for (const n of stay.dims) old.dims.delete(n);
      // (these two see to it themselves when they are next written)
      const own = /\.(mudUntil|densStamp|densVal)$/;
      expect(ofSize(live, old.dims).filter((p) => !own.test(p))).toEqual([]);
      // nobody leaves or moves by it (heads of lights at the old end of the region may change)
      let gone = 0;
      for (const [id, p] of before) {
        const q = now.get(id);
        if (!q) gone++;
        else expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBe(0);
      }
      expect(gone).toBeLessThan(5);
      // (a few in the buffer are always put elsewhere, unseen)
      const jumps = async (): Promise<string[]> => {
        const from = here();
        await tick(1);
        const out: string[] = [];
        for (const [id, q] of here()) {
          const p = from.get(id);
          const s = A.id.indexOf(id);
          // (who fades out here and in there is marked as such: that happens at any time)
          if (A.flags[s]! & FLAG_JUMP) continue;
          if (p && Math.hypot(q[0] - p[0], q[1] - p[1]) > 5 && live.world!.window.zone(p[0], p[1]) === 0) {
            out.push(`${id} kind ${A.kind[s]} at ${p.map(Math.round).join()} to ${q.map(Math.round).join()}`);
          }
        }
        return out;
      };
      expect(await jumps()).toEqual([]);
      expect(await jumps()).toEqual([]);
      await tick(100);
      expect(here().size).toBeGreaterThan(800);
      // … and there is life in the new streets, with cars in the squares that came
      await live.handle(view(2600, 300));
      await tick(120);
      const cars = carsIn(live, new Set(more));
      expect(cars).toBeGreaterThan(40);
    } finally {
      back();
    }
  });
});

/** Cars on the move or parked in these squares. */
function carsIn(core: SimCore, squares: Set<number>): number {
  const A = core.world!.agents;
  let n = 0;
  for (let s = 0; s < A.count; s++)
    if (A.owner[s] === 2 && squares.has(squareAt(A.pos[4 * s]!, A.pos[4 * s + 2]!))) n++;
  return n;
}

/** The sizes tables about the streets and footways have. */
function sizes(core: SimCore): { dims: Set<number> } {
  type Net = { edgeFrom: { length: number }; nodeX: { length: number } };
  const s = (core.root() as { s: Record<string, { net?: Net; data?: { net?: Net } }> }).s;
  const dims = new Set<number>();
  for (const net of [s.traffic!.net!, s.peds!.data!.net!])
    for (const n of [net.edgeFrom.length, net.nodeX.length]) for (const k of [1, 2, 3, 4]) dims.add(k * n);
  return { dims };
}

/** Where a table still has one of these sizes. */
function ofSize(core: SimCore, dims: Set<number>): string[] {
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
