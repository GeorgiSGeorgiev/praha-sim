// A burst water main (M6 Part 6; emergency_rules.yaml rule-water-main-burst-pvk): water wells up in
// the street at the burst and spreads into a puddle; the police close the street there to every
// vehicle (trams too: water and soil wash onto the track) and the people walk round. PVK repairs the
// pipe (pipe_repair_h 6–24, an estimate: 12 h here) and the street opens. Game time. The puddle's
// radius goes on the event board for the renderer (render/fx/puddle-layer.ts).
import { CLOSE_BUS, CLOSE_CAR, CLOSE_TRAM, REASON } from '../closures';
import { EVENT, STAGE, type MainToSim, type SimEvent } from '../protocol';
import type { SimSystem, SimWorld } from '../world';

/** Repair (game s): the middle of pipe_repair_h 6–24 (estimate). */
const REPAIR_S = 12 * 3600;
/** The puddle grows to this radius (m) over SPREAD_S (game s); estimates. */
const PUDDLE_M = 16;
const SPREAD_S = 20 * 60;
/** Streets, tracks and lanes within this of the burst are closed (m; about 25 m either way). */
const CLOSE_R_M = 25;
/** The street must pass this near the spot (m). */
const ROAD_M = 120;

interface Burst {
  t0: number;
  until: number;
  closure: number;
  row: SimEvent;
}

export class WaterMainSystem implements SimSystem {
  readonly name = 'waterMain';
  private readonly list: Burst[] = [];
  private readonly pt = new Float64Array(5);
  started = 0;
  repaired = 0;

  init(): void {}

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'waterMain') return;
    if (!w.nearestRoad || !w.nearestRoad(cmd.x, cmd.z, ROAD_M, this.pt)) return;
    const x = this.pt[0]!;
    const z = this.pt[1]!;
    const id = w.events.newId();
    const until = w.time + (cmd.repairS ?? REPAIR_S) * 1000;
    // a spot closure: every road and track within CLOSE_R_M (people walk round the puddle)
    const closure = w.closures.add(
      REASON.waterMain,
      CLOSE_CAR | CLOSE_TRAM | CLOSE_BUS,
      [x, z],
      CLOSE_R_M,
      w.calls.now,
    );
    const row: SimEvent = {
      id,
      kind: EVENT.waterMain,
      x,
      z,
      stage: STAGE.onSite,
      level: 0,
      units: 0,
      onSite: 0,
      age: 0,
      items: [0],
    };
    this.list.push({ t0: w.time, until, closure, row });
    this.started++;
    w.events.set(row);
  }

  tick(w: SimWorld): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const b = this.list[k]!;
      if (w.time >= b.until) {
        w.closures.remove(b.closure);
        w.events.remove(b.row.id);
        this.list.splice(k, 1);
        this.repaired++;
        continue;
      }
      if (w.tick % 10 !== 0) continue;
      const r = PUDDLE_M * Math.min(1, Math.sqrt(Math.max(0, w.time - b.t0) / 1000 / SPREAD_S));
      b.row.items[0] = Math.round(r * 10) / 10;
      b.row.items[1] = Math.round((b.until - w.time) / 1000);
      b.row.age = b.row.items[1]!;
      b.row.level = r / PUDDLE_M;
      w.events.set(b.row);
    }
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
    }));
  }
}
