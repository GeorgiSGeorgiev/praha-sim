// The pedestrian window (split out of peds/index.ts): the edges in reach, the fill to the hour's
// density (hidden in the buffer, or at doors in view dissolving in) and the thinning over budget.
import { CLOSE_PED } from '../closures';
import { FLAG_DRAPE, FLAG_SOURCE } from '../protocol';
import { ZONE_OUTSIDE, ZONE_VISIBLE } from '../lod-window';
import { collectLinks, linkPoint } from '../traffic/links';
import type { SimWorld } from '../world';
import { ARCH, archKind, GOALS, HOURLY, sampleArch, sampleArchAt, SPEED } from './archetypes';
import { DOOR_EVERY_S, STREET_S, FILL_HEADROOM, PedState } from './state';

export abstract class PedPopulate extends PedState {
  /** Whether walkway edge e is shut by a closure. */
  shut(e: number): boolean {
    return e < 0;
  }

  protected collect(w: SimWorld): void {
    if (w.window.rev === this.listRev) return;
    this.listRev = w.window.rev;
    this.listN = collectLinks(this.links!, w.window.bbox, this.stamp, ++this.gen, this.list);
  }

  /** Where in the edge list the next fill starts. */
  private fillAt = 0;

  /** Edges below their density get one person per tick (hidden), doors in view now and then. */
  protected fill(w: SimWorld, seeding: boolean): void {
    const P = this.P!;
    const hourly = HOURLY[this.hour]! * w.weather.peds;
    // stop below the thinning threshold: filling to the cap made fill and thin trade people every tick
    const limit = this.room(w) - FILL_HEADROOM;
    // a third of the edges a tick, from where the last tick stopped (as traffic/window.ts); seeding: all
    const n = this.listN;
    const k0 = n ? this.fillAt % n : 0;
    const scan = seeding ? n : Math.ceil(n / 3);
    // the walkways round an open market first: in the centre the budget is used up before all are filled
    const more = this.fairs?.open ? this.fairs.more : null;
    if (more && (seeding || w.tick % 3 === 0))
      for (let q = 0; q < n && P.live < limit; q++) {
        const l = this.list[q]!;
        if (!(l & 1) && more[l >> 1]! > 1) this.fillEdge(w, l, hourly, limit, seeding);
      }
    let j = 0;
    for (; j < scan && P.live < limit; j++) {
      const l = this.list[k0 + j < n ? k0 + j : k0 + j - n]!;
      if (l & 1) continue; // one pass per edge
      const e = l >> 1;
      if (this.bikes && this.bikes.count[e]! < this.bikes.target(e))
        this.trySpawn(w, l, seeding, 0, ARCH.cyclist);
      if (this.life && this.life.count[e]! < this.life.target(e))
        this.trySpawn(w, l, seeding, 0, ARCH.homeless);
      this.fillEdge(w, l, hourly, limit, seeding);
    }
    this.fillAt = n ? (k0 + j) % n : 0;
  }

  /** Bring the walkway of link l up to the hour's density. */
  private fillEdge(w: SimWorld, l: number, hourly: number, limit: number, seeding: boolean): void {
    const P = this.P!;
    const d = this.data!;
    const e = l >> 1;
    const dens = this.spots!.dens[e]! * (this.fairs ? this.fairs.more[e]! : 1);
    if (!dens) return;
    const len = this.links!.length[l]!;
    const target = Math.floor(dens * hourly * len + (Math.imul(e + 3, 2654435761) >>> 8) / 16777216);
    // (as many tries as ticks since its last turn: the streets fill as fast as when all were seen each tick)
    for (let t = seeding ? 1 : 3; t > 0 && this.count[e]! < target && P.live < limit; t--) {
      this.counters.fillTries++;
      this.trySpawn(w, l | (w.rng.next() < 0.5 ? 1 : 0), seeding, 0);
    }
    // doors in view: people come out at about the rate they would leave a street of this
    // density (a few minutes each), and only while it is below its target
    if (seeding || this.count[e]! > target || this.t - this.lastDoor[e]! < DOOR_EVERY_S) return;
    const v = d.net.vertStart[e]!;
    if (w.window.zone(d.net.vx[v]!, d.net.vz[v]!) !== ZONE_VISIBLE) return;
    if (w.rng.next() > Math.min(1, (dens * hourly * len * DOOR_EVERY_S) / STREET_S)) return;
    this.lastDoor[e] = this.t;
    if (this.trySpawn(w, l, false, FLAG_SOURCE)) this.counters.doors++;
  }

  /** One person on link l at a random point: hidden (or anywhere in the window while seeding), or at a door. */
  protected trySpawn(w: SimWorld, l0: number, seeding: boolean, flags: number, own = -1): boolean {
    const l = own >= 0 && w.rng.next() < 0.5 ? l0 ^ 1 : l0;
    const L = this.links!;
    const d = this.data!;
    if (!L.valid[l] || this.shut(l >> 1)) return false;
    const e = l >> 1;
    const s = w.rng.next() * L.length[l]!;
    const sign = this.sideOf(l, w.rng.next() < 0.5 ? 1 : -1);
    const off = w.rng.next() - 0.5;
    linkPoint(d.net, L, l, s, d.side[e]! * sign + off * d.width[e]!, 0, this.pt);
    const x = this.pt[0]!;
    const z = this.pt[2]!;
    if (!flags && !(seeding ? w.window.zone(x, z) !== ZONE_OUTSIDE : w.window.hidden(x, z))) return false;
    // a seeding spawn in view dissolves in: on a slow machine seeding can outlast the jump fade
    // every seeding spawn dissolves in: the window the sim seeds by can lag the camera after a fly-to, and an
    // unfaded spawn there popped in once its first frame was drawn on the ground (e2e pan test, 2026-12-09)
    if (seeding) flags |= FLAG_SOURCE;
    const r1 = w.rng.next();
    const r2 = w.rng.next();
    // (bad weather keeps tourists in more or less than the others)
    const tour = d.tourist && Math.min(1, (d.tourist[e]! * w.weather.tourists) / w.weather.peds);
    let a =
      own >= 0 ? own : tour === undefined ? sampleArch(this.hour, r1) : sampleArchAt(this.hour, tour, r1, r2);
    if (own < 0 && this.life) a = this.life.late(e, a, w.rng.next());
    const i = this.spawnAt(w, l, s, sign, off, flags, a);
    if (i < 0) return false;
    if (own === ARCH.cyclist) return true;
    this.nextGoal(w, i);
    return true;
  }

  /** Person of archetype a on link l at s, side `sign`, spread `off` (−0.5…0.5); index or -1. */
  spawnAt(w: SimWorld, l: number, s: number, sign: number, off: number, flags: number, a: number): number {
    const P = this.P!;
    const d = this.data!;
    const e = l >> 1;
    linkPoint(d.net, this.links!, l, s, d.side[e]! * sign + off * d.width[e]!, 0, this.pt);
    const x = this.pt[0]!;
    const z = this.pt[2]!;
    // (nobody comes out of a door on a film set)
    if (w.closures.shuts(CLOSE_PED, x, z)) return -1;
    const i = P.add();
    if (i < 0) return -1;
    const slot = w.agents.spawn(this.owner, archKind(a), flags);
    if (slot < 0) {
      P.remove(i);
      return -1;
    }
    P.slot[i] = slot;
    P.bornX[i] = x;
    P.bornZ[i] = z;
    P.arch[i] = a;
    P.link[i] = l;
    P.s[i] = s;
    P.sign[i] = sign;
    P.off[i] = off;
    P.v[i] = SPEED[a]! * (0.85 + 0.3 * w.rng.next());
    P.goals[i] = GOALS[a]! + 1;
    w.agents.set(slot, x, Number.isNaN(this.pt[1]!) ? 0 : this.pt[1]!, z, this.pt[3]!);
    if (Number.isNaN(this.pt[1]!)) w.agents.flags[slot] = w.agents.flags[slot]! | FLAG_DRAPE;
    this.tally(i, l, 1);
    this.counters.spawned++;
    return i;
  }

  /** People there may be now: the budget, and in bad weather as much less as fewer are out (in the busy
   * centre the budget decides how many there are, not the demand). */
  protected room(w: SimWorld): number {
    return Math.round(this.P!.cap * Math.min(1, w.weather.peds));
  }

  /** Near the budget: hidden people go first. */
  protected thin(w: SimWorld): void {
    const P = this.P!;
    const pos = w.agents.pos;
    let excess = P.live - (this.room(w) - 8) + 32;
    for (let i = 0; i < P.n && excess > 0; i++) {
      if (!P.alive[i]) continue;
      const o = P.slot[i]! * 4;
      if (!w.window.hidden(pos[o]!, pos[o + 2]!)) continue;
      this.counters.thinned++;
      this.remove(w, i, false);
      excess--;
    }
  }
}
