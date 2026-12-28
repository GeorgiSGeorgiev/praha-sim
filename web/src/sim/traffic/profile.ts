// What the simulation knows of one vehicle on the streets (M9 part 3): what it does now, what holds it, where it
// came into the scene and where it will go. A driver turns the same way each time they are asked (turns.ts Mind),
// so the way told here is the way driven, but for a street closed meanwhile.
import { KIND } from '../kinds';
import { FLAG_PARKED } from '../protocol';
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { LANE_W, linkPoint, type Links } from './links';
import type { Parking } from './parking';
import { STOP_LEADS } from './police-stops';
import { SCENE_CALL, SCENE_CRASH, SCENE_STOP, type Scene } from './scene-types';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';
import type { Utility } from './utility';

/** What a vehicle is doing (i18n `vehicle.do.*`). */
export type VehicleDoing =
  | 'parked'
  | 'delivers'
  | 'drives'
  | 'stands'
  | 'parking'
  | 'jam'
  | 'crashed'
  | 'checked'
  | 'sweeps'
  | 'grits'
  | 'washes'
  | 'bins'
  | 'binsRound'
  | 'patrols'
  | 'toCall'
  | 'atCall'
  | 'toCrash'
  | 'atCrash'
  | 'toCheck'
  | 'leads'
  | 'led'
  | 'atCheck'
  | 'returns'
  | 'towed';

/** How its way ends: a kerb space, a yard or garage, the edge of the area, or further than is told. */
export type WayEnd = 'space' | 'yard' | 'edge' | 'far' | 'site';

export interface RoadProfile {
  type: 'road';
  id: number;
  kind: number;
  doing: VehicleDoing;
  x: number;
  z: number;
  /** m/s. */
  speed: number;
  /** Seconds it has stood, and what for (WHY_*, i18n `waits.why.*`); 0 while it drives. */
  stood: number;
  why: number;
  /** Where it came into the scene; null for a parked one. */
  from: { x: number; z: number } | null;
  goal: { x: number; z: number; kind: number; end: WayEnd } | null;
  /** Its way there: x, y (0: on the ground) and z of the points (m), and its length. */
  way: number[];
  metres: number;
}

/** The way is followed this far (m), or over so many links; it is drawn over the first DRAWN_M. */
const FAR_M = 12000;
const MOST_LINKS = 400;
const DRAWN_M = 2500;
const STEP_M = 8;
/** Standing at least this long is worth a reason (s). */
const STOOD_S = 2;

const WORK: Partial<Record<number, VehicleDoing>> = {
  [KIND.sweeper]: 'sweeps',
  [KIND.gritter]: 'grits',
  [KIND.garbage]: 'binsRound',
  [KIND.police]: 'patrols',
  [KIND.tow]: 'returns',
  [KIND.ambulance]: 'returns',
  [KIND.fireEngine]: 'returns',
  [KIND.ladder]: 'returns',
};

export interface ProfileCtx {
  net: NetworkData;
  L: Links;
  V: Vehicles;
  win: TrafficWindow;
  parking: Parking | null;
  scenes: readonly Scene[];
  utility: Utility | null;
  hour: number;
}

export function roadProfile(c: ProfileCtx, w: SimWorld, id: number): RoadProfile | null {
  const A = w.agents;
  let slot = A.id.indexOf(id);
  if (slot < 0) return null;
  // a trailer goes where its lorry goes
  if (A.kind[slot] === KIND.trailer) slot = A.tow.indexOf(slot);
  if (slot < 0) return null;
  const { V } = c;
  const out: RoadProfile = {
    type: 'road',
    id,
    kind: A.kind[slot]!,
    doing: 'drives',
    x: A.pos[slot * 4]!,
    z: A.pos[slot * 4 + 2]!,
    speed: 0,
    stood: 0,
    why: 0,
    from: null,
    goal: null,
    way: [],
    metres: 0,
  };
  let i = -1;
  for (let k = 0; k < V.n && i < 0; k++) if (V.alive[k] && V.slot[k] === slot) i = k;
  if (i < 0) {
    if (!(A.flags[slot]! & FLAG_PARKED)) return null;
    out.doing = c.parking?.deliversAt(slot) ? 'delivers' : 'parked';
    return out;
  }
  out.speed = V.v[i]!;
  out.from = { x: V.born[2 * i]!, z: V.born[2 * i + 1]! };
  out.doing = doingOf(c, w, i, slot, out.kind);
  if (V.stopT[i]! > STOOD_S) {
    out.stood = V.stopT[i]!;
    out.why = V.why[i]!;
    if (out.doing === 'drives') out.doing = 'stands';
  }
  const held = out.doing === 'crashed' || out.doing === 'checked' || out.doing.startsWith('at');
  if (!held) wayAhead(c, w, i, out);
  return out;
}

function doingOf(c: ProfileCtx, w: SimWorld, i: number, slot: number, kind: number): VehicleDoing {
  const { V } = c;
  for (const sc of c.scenes) {
    for (const u of sc.units) {
      if (u.vi !== i || u.slot !== slot || u.gone) continue;
      const there = u.arrived > 0;
      if (sc.type === SCENE_CALL) return there ? 'atCall' : 'toCall';
      if (sc.type === SCENE_STOP) return there ? 'atCheck' : sc.stage === STOP_LEADS ? 'leads' : 'toCheck';
      return there ? 'atCrash' : 'toCrash';
    }
    if (sc.slots.includes(slot)) {
      if (sc.type === SCENE_CRASH) return 'crashed';
      // (nothing of it as long as the police are only on their way)
      if (sc.type === SCENE_STOP && sc.stage === STOP_LEADS) return 'led';
      if (sc.type === SCENE_STOP && sc.secured) return 'checked';
    }
  }
  if (kind === KIND.washer) return w.flood.muddy(V.link[i]! >> 1, w.time) ? 'washes' : 'drives';
  if (kind === KIND.garbage && c.utility?.emptying(slot)) return 'bins';
  const work = WORK[kind];
  if (work) return work;
  if (V.man[i]) return 'jam';
  return V.park[i]! >= 0 ? 'parking' : 'drives';
}

/** The links ahead to where its way ends, and their points. */
function wayAhead(c: ProfileCtx, w: SimWorld, i: number, out: RoadProfile): void {
  const { V, L, net } = c;
  const pt = new Float64Array(6);
  const slot = V.slot[i]!;
  const way = [out.x, w.agents.pos[slot * 4 + 1]! || 0, out.z]; // (NaN: on the ground)
  const chosen = [V.next[i]!, V.next2[i]!, V.next3[i]!];
  const been = new Set<number>();
  let l = V.link[i]!;
  let from = V.ent[i]!;
  let s = Math.min(V.s[i]!, L.length[l]!);
  let lat = V.lat[i]!;
  let end: WayEnd = 'far';
  for (let q = 0; q < MOST_LINKS && out.metres < FAR_M; q++) {
    // (its own space at the kerb is on the link it is on or the next one)
    const space = V.park[i]! >= 0 && c.parking?.linkOf(V.park[i]!) === l ? c.parking.spS[V.park[i]!]! : -1;
    const to = space >= s ? space : L.length[l]!;
    if (out.metres < DRAWN_M) {
      const n = Math.max(1, Math.ceil((to - s) / STEP_M));
      for (let k = 1; k <= n; k++) {
        linkPoint(net, L, l, s + ((to - s) * k) / n, lat, 0, pt);
        way.push(pt[0]!, Number.isNaN(pt[1]!) ? 0 : pt[1]!, pt[2]!);
      }
    } else linkPoint(net, L, l, to, lat, 0, pt);
    out.metres += to - s;
    if (space >= s) {
      end = 'space';
      break;
    }
    been.add(l);
    let n = chosen[q] ?? -1;
    if (n < 0) n = c.win.foresee(w, V, i, l, from, c.hour);
    if (n < 0) {
      end = c.win.atEdge(l) ? 'edge' : 'yard';
      break;
    }
    if (been.has(n)) break;
    from = l;
    l = n;
    s = 0;
    lat = L.offset0[l]! + (L.lanes[l]! - 1) * LANE_W * 0.5;
  }
  if (out.doing.startsWith('to')) end = 'site';
  out.goal = { x: pt[0]!, z: pt[2]!, kind: 0, end };
  out.way = way.map((v) => Math.round(v * 10) / 10);
}
