// A power outage in a district (M6 Part 6; events_calendar.yaml past-blackout-2025-07-04,
// emergency_rules.yaml rule-dark-signals-power-outage). Every signal controller within the radius goes
// dark: drivers fall back to the priority rules (signs, then give way to the right; traffic/control.ts
// via Signals.on), people cross as at unsignalled crossings, and the heads are drawn unlit. The police
// send an officer to the busiest dark junctions (a police call answered by traffic, no street closed);
// once there, the junction runs the officer's longer phases. Trams in the district lose power and
// stop: their lines are held before it (a tram closure; transit/closed.ts). It lasts the chosen time
// (game time), then the power comes back.
import { CLOSE_TRAM, REASON } from '../closures';
import { CALL_OUTAGE, type Call } from '../emergency/calls';
import { KIND } from '../kinds';
import { EVENT, STAGE, type MainToSim, type SimEvent } from '../protocol';
import { POWER_DARK, POWER_OFFICER, POWER_ON, type Signals } from '../traffic/signals';
import type { SimSystem, SimWorld } from '../world';

/** Radius of the district cut off (m; estimate: the 10 Oct 2025 outage covered parts of three districts). */
const RADIUS_M = 700;
/** How long it lasts (game s): about 3 h, as on the right bank on 4 July 2025 (restored before 15:00). */
const DURATION_S = 3 * 3600;
/**
 * Junctions an officer directs: the share of dark junctions (emergency_rules manned_share_game 0.1,
 * an estimate; "busiest junctions only, number not published"), at least 1 and at most MAX_OFFICERS.
 */
const MANNED_SHARE = 0.1;
const MAX_OFFICERS = 3;
const BOARD_EVERY = 10;
/**
 * It lasts at least this long on the agents' clock (s), whatever the game clock says: the officers
 * drive there in agent time, which runs 60× slower than the game clock (3 game hours pass in 3 real
 * minutes at 1×, about as long as the police need to get there).
 */
const MIN_AGENT_S = 900;

interface Outage {
  id: number;
  x: number;
  z: number;
  r: number;
  /** Game time (ms) the power comes back, and the agent time (s) it lasts at least until. */
  until: number;
  untilAgent: number;
  /** Controller nodes cut off. */
  ctrls: number[];
  /** The officers' calls and their controllers. */
  calls: Call[];
  callCtrl: number[];
  closure: number;
  row: SimEvent;
}

export class OutageSystem implements SimSystem {
  readonly name = 'outage';
  private readonly list: Outage[] = [];
  started = 0;
  restored = 0;
  private dark = 0;
  private officer = 0;

  init(): void {}

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'outage') return;
    if (cmd.end) {
      for (const o of this.list.slice()) this.restore(w, o);
      return;
    }
    if (cmd.x === undefined || cmd.z === undefined) return;
    this.start(w, cmd.x, cmd.z, cmd.r ?? RADIUS_M, cmd.durationS ?? DURATION_S);
  }

  /** Cuts the power within r of (x, z); false when there are no signals yet (traffic not loaded). */
  start(w: SimWorld, x: number, z: number, r: number, durationS: number): boolean {
    const sig = w.signals;
    if (!sig) return false;
    const ctrls: number[] = [];
    const r2 = r * r;
    for (let k = 0; k < sig.ctrlList.length; k++) {
      const dx = sig.ctrlX[k]! - x;
      const dz = sig.ctrlZ[k]! - z;
      if (dx * dx + dz * dz > r2) continue;
      const c = sig.ctrlList[k]!;
      if (sig.power[c] !== POWER_ON) continue; // already in another outage
      sig.setPower(c, POWER_DARK);
      ctrls.push(k);
    }
    const id = w.events.newId();
    const o: Outage = {
      id,
      x,
      z,
      r,
      until: w.time + durationS * 1000,
      untilAgent: w.calls.now + Math.min(MIN_AGENT_S, durationS),
      ctrls,
      calls: [],
      callCtrl: [],
      closure: w.closures.add(REASON.outage, CLOSE_TRAM, [x, z], r, w.calls.now),
      row: {
        id,
        kind: EVENT.outage,
        x,
        z,
        stage: STAGE.reported,
        level: 0,
        units: 0,
        onSite: 0,
        age: 0,
        items: [],
      },
    };
    // the busiest junctions: the largest (by their radius, the widest junction boxes) get an officer
    const n = Math.min(MAX_OFFICERS, Math.max(1, Math.round(ctrls.length * MANNED_SHARE)), ctrls.length);
    const byR = ctrls
      .slice()
      .sort(
        (a, b) =>
          sig.ctrlR[b]! * sig.stages.count[sig.ctrlList[b]!]! -
          sig.ctrlR[a]! * sig.stages.count[sig.ctrlList[a]!]!,
      );
    for (let k = 0; k < n; k++) {
      const q = byR[k]!;
      o.calls.push(
        w.calls.open(CALL_OUTAGE, sig.ctrlX[q]!, sig.ctrlZ[q]!, [KIND.police], w.calls.now, false),
      );
      o.callCtrl.push(sig.ctrlList[q]!);
    }
    this.list.push(o);
    this.started++;
    this.board(w, o);
    return true;
  }

  tick(w: SimWorld): void {
    const sig = w.signals;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const o = this.list[k]!;
      if (w.time >= o.until && w.calls.now >= o.untilAgent) {
        this.restore(w, o);
        continue;
      }
      // an officer on site directs the junction
      if (sig)
        for (let j = 0; j < o.calls.length; j++)
          if (o.calls[j]!.onSite > 0) sig.setPower(o.callCtrl[j]!, POWER_OFFICER);
      if (w.tick % BOARD_EVERY === 0) this.board(w, o);
    }
    if (w.tick % BOARD_EVERY === 0) {
      const c = this.counts(sig);
      this.dark = c.dark;
      this.officer = c.officer;
    }
  }

  private restore(w: SimWorld, o: Outage): void {
    const sig = w.signals;
    if (sig) for (const k of o.ctrls) sig.setPower(sig.ctrlList[k]!, POWER_ON);
    for (const c of o.calls) c.ended = true;
    w.closures.remove(o.closure);
    w.events.remove(o.id);
    this.list.splice(this.list.indexOf(o), 1);
    this.restored++;
  }

  private board(w: SimWorld, o: Outage): void {
    const r = o.row;
    let onSite = 0;
    for (const c of o.calls) if (c.onSite > 0) onSite++;
    r.units = o.calls.length;
    r.onSite = onSite;
    r.stage = onSite > 0 ? STAGE.onSite : STAGE.reported;
    r.age = Math.round((o.until - w.time) / 1000);
    r.level = Math.min(1, o.ctrls.length / 40);
    r.items.length = 0;
    r.items.push(o.r, o.ctrls.length, Math.round((o.until - w.time) / 1000));
    for (const c of o.calls) r.items.push(c.x, c.z, c.onSite > 0 ? 1 : 0);
    w.events.set(r);
  }

  /** Signals a test can check: dark, directed. */
  counts(sig: Signals | null): { dark: number; officer: number } {
    let dark = 0;
    let officer = 0;
    if (sig)
      for (const o of this.list)
        for (const k of o.ctrls) {
          const p = sig.power[sig.ctrlList[k]!];
          if (p === POWER_DARK) dark++;
          else if (p === POWER_OFFICER) officer++;
        }
    return { dark, officer };
  }

  stats(): Record<string, number> {
    return {
      outages: this.list.length,
      started: this.started,
      restored: this.restored,
      dark: this.dark,
      officer: this.officer,
    };
  }

  query(w: SimWorld): unknown {
    return this.list.map((o) => ({
      id: o.id,
      x: o.x,
      z: o.z,
      r: o.r,
      junctions: o.ctrls.length,
      officers: o.calls.map((c) => ({ x: c.x, z: c.z, onSite: c.onSite, post: c.posts[0] ?? '' })),
      leftS: Math.round((o.until - w.time) / 1000),
      ...this.counts(w.signals),
    }));
  }
}
