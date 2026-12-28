// Buskers, late drinkers and people without a home (user wish, fix round Part 5), portrayed as the
// ordinary people of the street they are: by time and kind of place, never by district. Buskers play
// where the city allows it, in its hours and in turn by river bank, and passers-by stop to listen;
// people who have had a drink walk home from the bars at night, a little slower and not quite straight;
// people without a home walk, sit on benches and wait at stops like anybody, with their things in a bag,
// as many as the city's mean gives. Nobody's mood changes because of any of them.
import { CLOSE_PED } from '../closures';
import { SPOT, WALK, type PedData } from '../data/peds';
import type { BuskerPlace, StreetLifeData } from '../data/street-life';
import { FLAG_SOURCE } from '../protocol';
import type { Links } from '../traffic/links';
import { nearestLink } from '../traffic/query';
import type { SimWorld } from '../world';
import { ARCH, POSE } from './archetypes';
import { ROLE, type GatherHost } from './gather';

/** Groups at one place stand this far apart (m). */
const APART_M = 22;
/** Looked at once a second. */
const EVERY_TICKS = 10;
/** Passers-by this near may stop (m), with this chance per second, for this long (s). */
const HEAR_M = 9;
const STOP_CHANCE = 0.12;
const LISTEN_S = [15, 60] as const;
/** The breaks at the end of a turn begin this many minutes before the hour. */
const BREAK_MIN = 5;
/** roleEv of busker k. */
const BUSKER_ID = -5000;
/** Swaying: metres to either side of their line, and rad/s. */
const SWAY_M = 0.22;
const SWAY_W = 1.1;

interface Pitch {
  x: number;
  z: number;
  place: BuskerPlace;
  /** The person playing here now, or -1; the pitch's walkway edge, and the way they face. */
  i: number;
  edge: number;
}

export class StreetLife {
  readonly pitches: Pitch[] = [];
  /** Walkway edges with a bar or restaurant on them or next to them. */
  private readonly bars: Uint8Array;
  /** ... within an area with many bars. */
  private readonly area: Uint8Array;
  /** People without a home per edge now (they are counted apart, state.ts tally). */
  readonly count: Int32Array;
  private share = 0;
  private perM = 0;
  private month = 1;
  private hours = 12;
  private readonly pt = new Float64Array(5);
  listened = 0;

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
    private readonly life: StreetLifeData,
  ) {
    const net = d.net;
    const E = net.edgeFrom.length;
    this.bars = new Uint8Array(E);
    this.area = new Uint8Array(E);
    this.count = new Int32Array(E);
    for (let k = 0; k < d.spotKind.length; k++) {
      if (d.spotKind[k] !== SPOT.food) continue;
      const e = d.spotEdge[k]!;
      this.bars[e] = 1;
      for (const l of [2 * e, 2 * e + 1])
        for (let q = L.outStart[L.to[l]!]!; q < L.outStart[L.to[l]! + 1]!; q++)
          this.bars[L.outList[q]! >> 1] = 1;
    }
    for (let e = 0; e < E; e++) {
      const v = net.vertStart[e]!;
      for (const [x, z, r] of life.drunk.areas)
        if (Math.hypot(net.vx[v]! - x, net.vz[v]! - z) < r) this.area[e] = 1;
    }
    for (const place of life.buskers) this.addPitches(place);
  }

  /** The groups of a place stand in a row along its walkway. */
  private addPitches(place: BuskerPlace): void {
    const [x, z, , , , groups] = place;
    if (!nearestLink(this.d.net, this.L, x, z, 60, this.pt)) return;
    const l = this.pt[0]!;
    const e = l >> 1;
    const v0 = this.d.net.vertStart[e]!;
    const v1 = this.d.net.vertStart[e + 1]! - 1;
    const dx = this.d.net.vx[v1]! - this.d.net.vx[v0]!;
    const dz = this.d.net.vz[v1]! - this.d.net.vz[v0]!;
    const n = Math.hypot(dx, dz) || 1;
    for (let k = 0; k < groups; k++) {
      const off = (k - (groups - 1) / 2) * APART_M;
      this.pitches.push({ x: x + (dx / n) * off, z: z + (dz / n) * off, place, i: -1, edge: -1 });
    }
  }

  /** `weekday` 0 Sunday … 6 Saturday. */
  setTime(month: number, weekday: number, hours: number): void {
    this.month = month;
    this.hours = hours;
    const h = Math.floor(hours) % 24;
    // the night belongs to the day before until six
    const day = h < 6 ? (weekday + 6) % 7 : weekday;
    const D = this.life.drunk;
    this.share = (D.share[h] ?? 0) * (day === 5 || day === 6 ? D.weekend : 1);
    const winterNight = (month === 12 || month <= 3) && (h >= 20 || h < 7);
    this.perM = this.life.homeless.perM * (winterNight ? this.life.homeless.winterNight : 1);
  }

  /** People without a home edge e should have now. */
  target(e: number): number {
    const c = this.d.net.edgeCls[e]!;
    if (!this.perM || c === WALK.crossing || c === WALK.steps) return 0;
    return Math.floor(this.perM * this.L.length[2 * e]! + (Math.imul(e + 29, 2654435761) >>> 8) / 16777216);
  }

  /** The archetype of a person appearing on edge e who would be `a`: some have had a drink. */
  late(e: number, a: number, r: number): number {
    if (!this.share || !this.bars[e] || a === ARCH.police || a === ARCH.dog || a === ARCH.jogger) return a;
    return r < this.share * (this.area[e] ? this.life.drunk.area : 1) ? ARCH.drunk : a;
  }

  /** Metres beside their line someone who has had a drink walks now. */
  sway(i: number, t: number): number {
    return SWAY_M * Math.sin(SWAY_W * t + i * 1.7) * (0.6 + 0.4 * Math.sin(0.37 * t + i));
  }

  /** Whether a place's buskers play now. */
  playing(p: BuskerPlace): boolean {
    const h = Math.floor(this.hours) % 24;
    if (h < p[2] || h >= p[3]) return false;
    // (turns by river bank: odd and even hours, ending before the hour does)
    if (p[4] >= 0 && h % 2 !== p[4]) return false;
    return p[4] < 0 || (this.hours % 1) * 60 < 60 - BREAK_MIN;
  }

  tick(w: SimWorld, h: GatherHost): void {
    if (w.tick % EVERY_TICKS !== 0) return;
    const P = h.P;
    if (!P) return;
    for (let k = 0; k < this.pitches.length; k++) {
      const p = this.pitches[k]!;
      const id = BUSKER_ID - k;
      if (p.i >= 0 && (!P.alive[p.i] || P.roleEv[p.i] !== id || P.role[p.i] !== ROLE.busker)) p.i = -1;
      const on =
        !w.closures.shuts(CLOSE_PED, p.x, p.z) &&
        this.playing(p.place) &&
        !(this.month <= 2 && p.place[4] >= 0); // (nobody on the quays in deep winter)
      if (p.i >= 0) {
        if (on) this.listen(w, h, p);
        else {
          // the turn is over: they pack up and walk off
          P.role[p.i] = 0;
          P.roleEv[p.i] = 0;
          P.timer[p.i] = 0.1;
          P.goals[p.i] = 3;
          p.i = -1;
        }
        continue;
      }
      if (!on || w.window.farOutside(p.x, p.z)) continue;
      if (!nearestLink(this.d.net, this.L, p.x, p.z, 40, this.pt)) continue;
      const l = this.pt[0]!;
      const flags = w.window.hidden(p.x, p.z) ? 0 : FLAG_SOURCE;
      const i = h.spawnAt(w, l, this.pt[1]!, 1, 0.38, flags, ARCH.busker);
      if (i < 0) return;
      P.role[i] = ROLE.busker;
      P.roleEv[i] = id;
      P.pose[i] = POSE.stand;
      P.timer[i] = 1e7;
      P.goalEdge[i] = l >> 1;
      p.i = i;
      p.edge = l >> 1;
    }
  }

  /** Passers-by stop a while and turn to the music. */
  private listen(w: SimWorld, h: GatherHost, p: Pitch): void {
    const P = h.P!;
    const b = p.i;
    if (P.far[b] || !P.placed[b]) return;
    const x = P.dispX[b]!;
    const z = P.dispZ[b]!;
    let n = 0;
    for (let i = 0; i < P.n; i++) if (P.alive[i] && P.hears[i] === b + 1 && P.timer[i]! > 0) n++;
    for (let i = 0; i < P.n && n < this.life.audience; i++) {
      if (!P.alive[i] || i === b || P.timer[i]! > 0 || P.role[i] || P.link[i]! >> 1 !== p.edge) continue;
      const a = P.arch[i]!;
      if (a === ARCH.jogger || a === ARCH.cyclist || a === ARCH.police || a === ARCH.busker) continue;
      const dx = P.dispX[i]! - x;
      const dz = P.dispZ[i]! - z;
      if (dx * dx + dz * dz > HEAR_M * HEAR_M || dx * dx + dz * dz < 1.5 * 1.5) continue;
      if (w.rng.next() > STOP_CHANCE) continue;
      P.hears[i] = b + 1;
      P.pose[i] = POSE.stand;
      P.timer[i] = LISTEN_S[0] + (LISTEN_S[1] - LISTEN_S[0]) * w.rng.next();
      n++;
      this.listened++;
    }
  }
}
