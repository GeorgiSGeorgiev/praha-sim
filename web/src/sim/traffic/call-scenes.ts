// Scenes for emergency calls (M6; emergency/calls.ts): each new call gets a scene on the street
// nearest it, its units dispatched by travel time from their posts (dispatch.ts) and driving with blue
// lights. Once the first unit is on site the police close the street around the scene for every mode
// (sim/closures.ts: cars turn round, trams are held and replaced, people turn back). When the event
// ends the call, the units drive on and the street opens again. A call with no street near it is
// answered on timers alone.
import { CLOSE_ALL, REASON } from '../closures';
import type { Call } from '../emergency/calls';
import { SERVICE } from '../emergency/dispatch';
import type { NetworkData } from '../data/network';
import { KIND } from '../kinds';
import type { SimWorld } from '../world';
import { linkPoint, type Links } from './links';
import { nearestLink } from './query';
import type { Scene, Scenes, Site } from './scenes';
import { facadeSite, sideOf, sideSites } from './sides';

/** The street must pass this near the call (m). */
const CALL_ROAD_M = 150;
/** Without a street: units are on site this long after the call (s; estimate). */
const NO_ROAD_ARRIVE_S = 480;
/** Turnout (call to leaving the station, s; estimates: HZS crews leave within about a minute). */
const TURNOUT_S: Record<number, number> = {
  [SERVICE.fire]: 60,
  [SERVICE.ladder]: 60,
  [SERVICE.ambulance]: 90,
};
const POLICE_TURNOUT_S = 90;
/** Units are busy this long on site (s; estimate). */
const WORK_S = 1800;
/** The police close the street this far either side of the scene (m) and this wide (half, m). */
const CLOSE_ALONG_M = 45;
/** ... and a side street round its engine (m). */
const SIDE_ALONG_M = 25;
const CLOSE_HW_M = 9;

/** Streets at the facade tried until one has a way for the engines. */
const FACE_TRIES = 5;

const pt = new Float64Array(5);

function serviceOf(kind: number): number {
  if (kind === KIND.fireEngine) return SERVICE.fire;
  if (kind === KIND.ladder) return SERVICE.ladder;
  if (kind === KIND.ambulance) return SERVICE.ambulance;
  return SERVICE.police;
}

/** Opens scenes for calls not yet answered. */
export function answerCalls(w: SimWorld, net: NetworkData, L: Links, scenes: Scenes, t: number): void {
  for (const c of w.calls.list) {
    if (c.answered) continue;
    c.answered = true;
    // the street at the burning building's own facade; without an outline the one nearest its middle
    let face: Site | null = null;
    const no = new Set<number>();
    for (let k = 0; c.outline && k < FACE_TRIES; k++) {
      face = facadeSite(net, L, c.outline, no);
      if (!face || scenes.dispatch.reaches(serviceOf(c.kinds[0]!), face.l, face.s)) break;
      no.add(face.l >> 1); // no way there for them
      face = null;
    }
    if (face) {
      pt[0] = face.l;
      pt[1] = face.s;
    }
    if (!face && !nearestLink(net, L, c.x, c.z, CALL_ROAD_M, pt)) {
      for (let k = 0; k < c.kinds.length; k++) {
        c.arrived.push(t + NO_ROAD_ARRIVE_S);
        c.slots.push(-1);
      }
      c.onSite = c.kinds.length;
      c.firstOnSite = t + NO_ROAD_ARRIVE_S;
      continue;
    }
    const l = pt[0]!;
    const s = Math.min(Math.max(pt[1]!, 1), L.length[l]!);
    linkPoint(net, L, l, s, L.offset0[l]!, 0, pt);
    const sc = scenes.openCall(c, l, s, pt[0]!, pt[2]!, t);
    // the first engine, the ladder, the police and the ambulance come to the nearest street, the other
    // engines one to each other side of the building that has a street
    sc.side = sideOf(net, L, sc, c.x, c.z);
    if (c.outline)
      sc.sides = sideSites(net, L, c.outline, sc).filter((at) =>
        scenes.dispatch.reaches(SERVICE.fire, at.l, at.s),
      );
    for (const at of sc.sides ?? []) at.side = sideOf(net, L, at, c.x, c.z);
    if (c.building !== undefined) {
      sc.fire = c;
      for (const at of sc.sides ?? []) at.fire = c;
    }
    let engines = 0;
    for (const kind of c.kinds) {
      const side = kind === KIND.fireEngine ? sc.sides?.[engines++ - 1] : undefined;
      const sv = serviceOf(kind);
      scenes.units(sc, kind, sv, TURNOUT_S[sv] ?? POLICE_TURNOUT_S, t, true, WORK_S, side);
      const u = sc.units[sc.units.length - 1]!;
      c.posts.push(u.post?.name ?? '');
      c.travel.push(u.travel);
      c.bestTravel.push(scenes.dispatch.bestAny);
      c.arrived.push(NaN);
      c.slots.push(-1);
    }
  }
}

/** Closes the street `along` m either side of a site; the closure's id. */
function closeRound(w: SimWorld, net: NetworkData, L: Links, at: Site, along: number, t: number): number {
  linkPoint(net, L, at.l, Math.max(0, at.s - along), 0, 0, pt);
  const ax = pt[0]!;
  const az = pt[2]!;
  linkPoint(net, L, at.l, Math.min(L.length[at.l]!, at.s + along), 0, 0, pt);
  return w.closures.add(REASON.fire, CLOSE_ALL, [ax, az, pt[0]!, pt[2]!], CLOSE_HW_M, t);
}

/** A call scene's tick (its units already stepped); true when it is over. */
export function stepCall(
  w: SimWorld,
  net: NetworkData,
  L: Links,
  sc: Scene,
  t: number,
  seen: boolean,
): boolean {
  const c = sc.call as Call;
  let n = 0;
  let shown = 0;
  let first = NaN;
  for (let k = 0; k < sc.units.length; k++) {
    const u = sc.units[k]!;
    c.arrived[k] = u.arrived;
    c.slots[k] = u.vi >= 0 ? u.slot : -1;
    c.shown[k] = false;
    if (Number.isNaN(u.arrived)) continue;
    n++;
    // where the scene is seen only a unit that stands there counts (the card says how many are on site)
    if (!seen || u.vi >= 0) {
      c.shown[k] = true;
      shown++;
    }
    if (!(u.arrived >= first)) first = u.arrived;
  }
  c.onSite = shown;
  c.firstOnSite = first;
  // the police close the street round the scene once help is there
  if (n > 0 && sc.closure < 0 && !c.ended && c.closeStreet) {
    sc.closure = closeRound(w, net, L, sc, CLOSE_ALONG_M, t);
  }
  // ... and a side street once its engine stands there
  if (!c.ended && c.closeStreet)
    for (const u of sc.units)
      if (u.site && !Number.isNaN(u.arrived) && (u.site.closure ?? -1) < 0)
        u.site.closure = closeRound(w, net, L, u.site, SIDE_ALONG_M, t);
  return c.ended;
}
