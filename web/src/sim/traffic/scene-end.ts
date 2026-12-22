// How a scene ends (split out of scenes.ts): a crash secured (its cars to the kerb, the lane open again),
// and a scene over (units and held vehicles drive on, the street reopens).
import { KIND } from '../kinds';
import { FLAG_LADDER_LOWERING, FLAG_LADDER_RAISING } from '../protocol';
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { LANE_W, linkPoint, type Links } from './links';
import type { Routes } from './routes';
import { SCENE_CRASH, type Scene } from './scene-types';
import { setKind } from './scene-units';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

export interface EndCtx {
  readonly net: NetworkData;
  readonly L: Links;
  readonly routes: Routes;
  readonly pt: Float64Array;
}

/** The police have secured a crash: its cars go to the kerb and the lane opens again. */
export function secure(c: EndCtx, w: SimWorld, V: Vehicles, win: TrafficWindow, sc: Scene): void {
  sc.secured = true;
  win.close(sc.l, false);
  lift(w, sc);
  const L = c.L;
  const kerb = L.offset0[sc.l]! + (L.lanes[sc.l]! - 1) * LANE_W + LANE_W / 2 + 1.1;
  for (let k = 0; k < sc.vis.length; k++) {
    const i = sc.vis[k]!;
    const slot = sc.slots[k]!;
    linkPoint(c.net, L, sc.l, Math.max(0, V.s[i]! - V.len[i]! / 2), kerb, 0, c.pt);
    const o = slot * 4;
    const y = Number.isNaN(c.pt[1]!) ? w.agents.pos[o + 1]! : c.pt[1]!;
    w.agents.set(slot, c.pt[0]!, y, c.pt[2]!, c.pt[3]!);
    V.remove(i);
    sc.aside.push(slot);
  }
  sc.vis.length = 0;
  sc.slots.length = 0;
  sc.ids.length = 0;
}

/** The scene is over: units and held vehicles drive on, cars at the kerb are loaded (fade). */
export function finish(c: EndCtx, w: SimWorld, V: Vehicles, win: TrafficWindow, sc: Scene): void {
  if (!sc.secured && sc.type === SCENE_CRASH) win.close(sc.l, false);
  lift(w, sc);
  for (const i of sc.vis) if (V.alive[i]) V.hold[i] = Infinity;
  // (a stopped lorry's keep mark is cleared by enforcement.ts)
  for (const slot of sc.aside) w.agents.despawn(slot, !w.window.hidden(sc.x, sc.z));
  for (const u of sc.units) {
    if (u.vi < 0 || !V.alive[u.vi] || V.slot[u.vi] !== u.slot) continue;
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
  // a call answered: it leaves the list
  if (sc.call) {
    const k = w.calls.list.indexOf(sc.call);
    if (k >= 0) w.calls.list.splice(k, 1);
  }
}

function lift(w: SimWorld, sc: Scene): void {
  if (sc.closure >= 0) w.closures.remove(sc.closure);
  sc.closure = -1;
  for (const s of sc.sides ?? []) {
    if ((s.closure ?? -1) >= 0) w.closures.remove(s.closure!);
    s.closure = -1;
  }
}
