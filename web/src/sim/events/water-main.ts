// A burst water main (M6 Part 6; emergency_rules.yaml rule-water-main-burst-pvk): water wells up in
// the street and spreads; the police close that stretch to every vehicle (trams too: water and soil wash
// onto the track), traffic goes round, and nobody walks through the water. Then the repair runs in phases
// (user 2026-12-22: "a hole will be dug by the repair crew, then … asphalted by other crew and the street
// will open"): the valve is shut and the water drains, a crew digs down to the pipe, mends it and fills
// the pit, a second crew lays the asphalt, and the street opens. The pipe repair takes pipe_repair_h 6–24
// (12 h here for the whole, an estimate; the shares of the phases are estimates too). Real streets often
// stay shut for days until they are resurfaced. Game time. The event row carries what the renderer draws
// (render/fx/puddle-layer.ts, works-layer.ts).
import { CLOSE_BUS, CLOSE_CAR, CLOSE_PED, CLOSE_TRAM, REASON } from '../closures';
import { isPedKind, KIND } from '../kinds';
import { ZONE_OUTSIDE } from '../lod-window';
import {
  EVENT,
  FLAG_DRAPE,
  FLAG_PARKED,
  FLAG_SOURCE,
  STAGE,
  WORKS,
  type MainToSim,
  type SimEvent,
} from '../protocol';
import type { SimSystem, SimWorld } from '../world';

const REPAIR_S = 12 * 3600;
/** The puddle grows to this radius (m) over SPREAD_S (game s) or the whole first phase; estimates. */
const PUDDLE_M = 16;
const SPREAD_S = 20 * 60;
/** Streets, tracks and lanes within this of the burst are closed (m; about 25 m either way). */
const CLOSE_R_M = 25;
/** The street must pass this near the spot (m). */
const ROAD_M = 120;
/** Each phase (WORKS.*) ends at this share of the whole repair. */
const ENDS = [0.08, 0.16, 0.42, 0.66, 0.76, 0.96, 1];
/** People keep this far from the water's edge (m); the closed walkways follow it in steps of PED_STEP_M. */
const PED_CLEAR_M = 1.5;
const PED_STEP_M = 4;
/** ... and this far from the pit (m). */
const PIT_CLEAR_M = 3;
/** Room left to the crossing street (m). */
const JUNCTION_M = 8;
/** The crews' vehicle stands this far along the street from the pit (m). */
const LORRY_M = 14;
const LORRY_CLEAR_M = 6;

/** The barriers stand near the end of the closed stretch, or short of the junction before it. */
function barrierAt(toEnd: number): number {
  return Math.max(Math.min(CLOSE_R_M - 3, toEnd - JUNCTION_M), 9);
}

interface Burst {
  t0: number;
  until: number;
  closure: number;
  /** The closed walkways: the closure and its radius (0 none). */
  walks: number;
  walksR: number;
  /** The street's direction and the pit's place right of its centreline. */
  h: number;
  lat: number;
  /** The crew's vehicle (agent slot, or -1), and the phase it came for. */
  lorry: number;
  lorryFor: number;
  row: SimEvent;
}

export class WaterMainSystem implements SimSystem {
  readonly name = 'waterMain';
  private readonly list: Burst[] = [];
  private readonly pt = new Float64Array(9);
  private owner = 0;
  started = 0;
  repaired = 0;

  init(_w: SimWorld, owner = 0): void {
    this.owner = owner;
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'waterMain') return;
    const pt = this.pt.fill(0);
    if (!w.nearestRoad || !w.nearestRoad(cmd.x, cmd.z, ROAD_M, pt)) return;
    const x = pt[0]!;
    const z = pt[1]!;
    const h = pt[4]!;
    // the pit is dug in the lane by the kerb; the street's width is drawn with the barriers
    const lat = Math.max(pt[5]! - 1.7, 0);
    const until = w.time + (cmd.repairS ?? REPAIR_S) * 1000;
    // a spot closure: every road and track within CLOSE_R_M
    const closure = w.closures.add(
      REASON.waterMain,
      CLOSE_CAR | CLOSE_TRAM | CLOSE_BUS,
      [x, z],
      CLOSE_R_M,
      w.calls.now,
    );
    const row: SimEvent = {
      id: w.events.newId(),
      kind: EVENT.waterMain,
      x,
      z,
      stage: STAGE.onSite,
      level: 0,
      units: 0,
      onSite: 0,
      age: 0,
      items: [
        0,
        Math.round((until - w.time) / 1000),
        WORKS.burst,
        0,
        h,
        lat,
        pt[5]!,
        pt[6]!,
        barrierAt(pt[7]!),
        barrierAt(pt[8]!),
      ],
    };
    this.list.push({
      t0: w.time,
      until,
      closure,
      walks: -1,
      walksR: 0,
      h,
      lat,
      lorry: -1,
      lorryFor: -1,
      row,
    });
    this.started++;
    w.events.set(row);
  }

  tick(w: SimWorld): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const b = this.list[k]!;
      if (w.time >= b.until) {
        w.closures.remove(b.closure);
        this.walks(w, b, 0, 0, 0);
        this.leave(w, b);
        w.events.remove(b.row.id);
        this.list.splice(k, 1);
        this.repaired++;
        continue;
      }
      if (w.tick % 10 !== 0) continue;
      const it = b.row.items;
      const total = b.until - b.t0;
      const p = Math.max(0, w.time - b.t0) / total;
      let phase = 0;
      while (phase < WORKS.clear && p >= ENDS[phase]!) phase++;
      const from = phase ? ENDS[phase - 1]! : 0;
      const g = Math.min(1, (p - from) / (ENDS[phase]! - from));
      const spread = Math.min(SPREAD_S, (ENDS[0]! * total) / 1000);
      let r = 0;
      if (phase === WORKS.burst) r = PUDDLE_M * Math.min(1, Math.sqrt((w.time - b.t0) / 1000 / spread));
      else if (phase === WORKS.drain) r = PUDDLE_M * (1 - g);
      it[0] = Math.round(r * 10) / 10;
      it[1] = Math.round((b.until - w.time) / 1000);
      it[2] = phase;
      it[3] = Math.round(g * 1000) / 1000;
      b.row.age = it[1];
      b.row.level = r / PUDDLE_M;
      w.events.set(b.row);
      // nobody walks through the water, nor over the pit
      if (r > 0) this.walks(w, b, Math.ceil(r / PED_STEP_M) * PED_STEP_M + PED_CLEAR_M, b.row.x, b.row.z);
      else {
        const x = b.row.x - Math.sin(b.h) * b.lat;
        const z = b.row.z + Math.cos(b.h) * b.lat;
        this.walks(w, b, phase < WORKS.clear ? PIT_CLEAR_M : 0, x, z);
      }
      this.crewVehicle(w, b, phase);
    }
  }

  /** Shuts the walkways within r of (x, z) (0: none); only when that changed. */
  private walks(w: SimWorld, b: Burst, r: number, x: number, z: number): void {
    if (r === b.walksR) return;
    if (b.walks >= 0) w.closures.remove(b.walks);
    b.walksR = r;
    b.walks = r > 0 ? w.closures.add(REASON.waterMain, CLOSE_PED, [x, z], r, w.calls.now) : -1;
  }

  /** The digging crew's lorry, then the asphalt crew's: parked in the closed stretch while they work. */
  private crewVehicle(w: SimWorld, b: Burst, phase: number): void {
    const want = phase < WORKS.dig || phase >= WORKS.clear ? -1 : phase === WORKS.asphalt ? 1 : 0;
    if (
      b.lorry >= 0 &&
      w.window.zone(w.agents.pos[b.lorry * 4]!, w.agents.pos[b.lorry * 4 + 2]!) === ZONE_OUTSIDE
    )
      this.leave(w, b);
    if (b.lorry >= 0 && b.lorryFor !== want) this.leave(w, b);
    if (want < 0 || b.lorry >= 0) return;
    const A = w.agents;
    // the diggers' tipper beyond the pit, the asphalt crew's lorry on the other side of it
    const along = want ? -LORRY_M : LORRY_M;
    const x = b.row.x + Math.cos(b.h) * along - Math.sin(b.h) * b.lat;
    const z = b.row.z + Math.sin(b.h) * along + Math.cos(b.h) * b.lat;
    if (w.window.zone(x, z) === ZONE_OUTSIDE) return;
    for (let s = 0; s < A.count; s++) {
      if (!A.owner[s] || isPedKind(A.kind[s]!)) continue;
      if (Math.hypot(A.pos[s * 4]! - x, A.pos[s * 4 + 2]! - z) < LORRY_CLEAR_M) return; // (tried again)
    }
    const fade = w.window.hidden(x, z) ? 0 : FLAG_SOURCE;
    const slot = A.spawn(this.owner, want ? KIND.truck : KIND.truck35, FLAG_PARKED | FLAG_DRAPE | fade);
    if (slot < 0) return;
    A.set(slot, x, 0, z, b.h);
    b.lorry = slot;
    b.lorryFor = want;
  }

  private leave(w: SimWorld, b: Burst): void {
    if (b.lorry < 0) return;
    const o = b.lorry * 4;
    w.agents.despawn(b.lorry, !w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!));
    b.lorry = -1;
  }

  stats(): Record<string, number> {
    return { bursts: this.list.length, started: this.started, repaired: this.repaired };
  }

  query(): unknown {
    return this.list.map((b) => ({
      id: b.row.id,
      x: b.row.x,
      z: b.row.z,
      r: b.row.items[0],
      left: b.row.items[1],
      phase: b.row.items[2],
      lorry: b.lorry,
      walksR: b.walksR,
    }));
  }
}
