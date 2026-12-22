// How a scene ends (split out of scenes.ts): units and held vehicles drive on, the street reopens.
import { KIND } from '../kinds';
import { FLAG_LADDER_LOWERING, FLAG_LADDER_RAISING } from '../protocol';
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import type { Links } from './links';
import type { Routes } from './routes';
import { SCENE_CRASH, type Scene, type Unit } from './scene-types';
import { setKind } from './scene-units';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

export interface EndCtx {
  readonly net: NetworkData;
  readonly L: Links;
  readonly routes: Routes;
  readonly pt: Float64Array;
}

/** The scene is over: units and held vehicles drive on; crashed cars still there are taken away (fade). */
export function finish(c: EndCtx, w: SimWorld, V: Vehicles, win: TrafficWindow, sc: Scene): void {
  if (sc.type === SCENE_CRASH) win.close(sc.l, false);
  lift(w, sc);
  for (let k = 0; k < sc.vis.length; k++) {
    const i = sc.vis[k]!;
    if (!V.alive[i]) continue;
    V.hold[i] = Infinity;
    if (!V.crash[i]) continue;
    w.agents.despawn(sc.slots[k]!, !w.window.hidden(sc.x, sc.z));
    V.remove(i);
  }
  // (a stopped lorry's keep mark is cleared by enforcement.ts)
  for (const u of sc.units) driveOff(c, w, V, u);
  // a call answered: it leaves the list
  if (sc.call) {
    const k = w.calls.list.indexOf(sc.call);
    if (k >= 0) w.calls.list.splice(k, 1);
  }
}

/** Unit u's work is done: it drives on as ordinary traffic. */
export function driveOff(c: EndCtx, w: SimWorld, V: Vehicles, u: Unit): void {
  if (u.gone || u.vi < 0 || !V.alive[u.vi] || V.slot[u.vi] !== u.slot) return;
  u.gone = true;
  V.hold[u.vi] = Infinity;
  V.standLat[u.vi] = NaN;
  V.v0f[u.vi] = 1;
  V.blue[u.vi] = 0;
  V.keep[u.vi] = 0;
  if (V.kind[u.vi] === KIND.ladderUp) {
    setKind(w, V, u.vi, KIND.ladder);
    w.agents.flags[u.slot] = w.agents.flags[u.slot]! & ~(FLAG_LADDER_RAISING | FLAG_LADDER_LOWERING);
  }
  c.routes.set(u.slot, null);
}

function lift(w: SimWorld, sc: Scene): void {
  if (sc.closure >= 0) w.closures.remove(sc.closure);
  sc.closure = -1;
  if ((sc.closure2 ?? -1) >= 0) w.closures.remove(sc.closure2!);
  sc.closure2 = -1;
  for (const s of sc.sides ?? []) {
    if ((s.closure ?? -1) >= 0) w.closures.remove(s.closure!);
    s.closure = -1;
  }
}
