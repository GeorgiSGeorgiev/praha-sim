// The region of the simulation grows (M9 round 2): the squares near the camera come first, more follow as it goes
// on, and nobody in the streets notices. A helper (grow-worker.ts) does the long work with `Grower`: it builds an
// empty city with the squares held and another with the new ones too, and compares them (diff.ts). The running
// simulation takes the differences over between two ticks (core.ts, graft.ts).
import { SimCore } from '../core';
import type { MainToSim } from '../protocol';
import { createSystems } from '../registry';
import { difference, type Change, type Sent, type Typed } from './diff';

type Init = Extract<MainToSim, { t: 'init' }>;

/** One step of growth, as the main thread asks for it. */
export interface GrowOrder {
  /** How the running simulation began, its region as it is now. */
  init: Init;
  /** What the city looks like now: finished projects, new houses, the weather, the clock. */
  said: readonly MainToSim[];
  /** The squares to add. */
  add: readonly number[];
}

/** Ticks until everything that is worked out little by little must be there. */
const SETTLE_TICKS = 3000;
/** … and the least of them (what is looked at every 50th tick has been looked at). */
const LEAST_TICKS = 55;
const FAR_M = 1e6;

const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** The city with nobody in it: the camera is far away. */
export async function emptyCity(
  init: Init,
  said: readonly MainToSim[],
  region: number[][],
): Promise<SimCore> {
  const core = new SimCore(createSystems);
  await core.handle({ ...init, data: { ...init.data, region } });
  const [a, b] = [FAR_M, FAR_M + 1];
  await core.handle({
    t: 'window',
    view: { poly: [a, a, b, a, b, b, a, b], camX: a, camY: 10, camZ: a, draw: 10 },
  });
  for (const m of said) await core.handle(m);
  for (let n = 0; n < LEAST_TICKS || !core.settled(); n++) {
    if (n > SETTLE_TICKS) throw new Error('the larger region did not settle');
    core.step(0);
    if (n % 4 === 3) await pause(); // (what still loads comes in between)
  }
  return core;
}

export class Grower {
  /** The city built last, for the next step. */
  private kept: { key: string; core: SimCore } | null = null;

  /** What the running simulation has to take over; it can be sent with `parcel`. */
  async grow(o: GrowOrder): Promise<Change[]> {
    const had = o.init.data.region ?? [];
    const key = JSON.stringify([had, o.said.filter((m) => m.t === 'projects' || m.t === 'built')]);
    const small =
      this.kept?.key === key ? this.kept.core : await emptyCity(o.init, o.said, had as number[][]);
    this.kept = null;
    const region = [...had, [...o.add]];
    const large = await emptyCity(o.init, o.said, region);
    // (both at the same hour: the smaller one may have been kept for long)
    if (small.world!.tick !== large.world!.tick) small.world!.tick = large.world!.tick;
    const out = difference(small.root(), large.root());
    this.kept = { key: JSON.stringify([region, JSON.parse(key)[1]]), core: large };
    return out;
  }
}

/** Copies what belongs to the helper's own city, so that all of it can be handed over without another copy. */
export function parcel(changes: readonly Change[]): Transferable[] {
  const out = new Set<ArrayBufferLike>();
  const copy = <T extends Typed>(a: T): T => {
    const c = a.slice() as T;
    out.add(c.buffer);
    return c;
  };
  const sent = (s: Sent): void => {
    if (s.t === 'typed') s.v = copy(s.v);
    else if ('of' in s && s.t !== 'set') s.of.forEach(sent);
  };
  for (const c of changes) {
    if (c.k === 'some') {
      for (const a of [c.at, c.a, c.b]) out.add(a.buffer);
    } else if (c.k === 'long') {
      c.b = copy(c.b);
      if (c.at) for (const a of [c.at, c.a]) out.add(a.buffer);
      else c.a = copy(c.a);
    } else if (c.k === 'more' || c.k === 'map') c.of.forEach(sent);
    else if (c.k === 'new') sent(c.of);
  }
  return [...out] as ArrayBuffer[];
}
