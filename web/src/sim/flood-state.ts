// The flood as every system sees it (M6 Part 5): the river's discharge now, which barrier sections stand,
// and per road and walkway edge the discharge that closes it (from flood.bin, events/flood.ts). Each
// system maps it to its own graph when `rev` changes, like the closures: traffic closes the flooded
// links, people's walkways shut and the people on them are led away.
import { NEVER_Q } from './data/flood';
import { edgeSections, type FloodSections } from './data/flood-sections';
import type { MetroGate } from './data/logistics';

/** Vertices of a network's edges (network.bin, peds.bin). */
interface EdgeLines {
  vertStart: ArrayLike<number>;
  vx: ArrayLike<number>;
  vz: ArrayLike<number>;
}

export class FloodState {
  /** Discharge at Chuchle (m³/s); 0 = no flood. */
  q = 0;
  /** Every barrier section stands. */
  barriers = false;
  /** Bits of the sections that stand (data/flood-sections.ts). */
  up = 0;
  sections: FloodSections | null = null;
  /** Bumped on every change of q, the barriers or the data. */
  rev = 0;
  roadQ: Uint16Array | null = null;
  roadQBar: Uint16Array | null = null;
  walkQ: Uint16Array | null = null;
  walkQBar: Uint16Array | null = null;
  /** The section protecting each edge: set by the system that has the edges' lines (map*). */
  private roadSec: Int8Array | null = null;
  private walkSec: Int8Array | null = null;
  /** Metro stations the flood threatens (logistics.json, flood_protection.yaml); set by traffic. */
  metro: MetroGate[] = [];
  /** Metro stations shut now (scene x, z pairs) and whether the whole network is (events/flood-metro.ts). */
  metroShut: number[] = [];
  metroOff = false;
  metroRev = 0;
  /** The metro lines' stations in order (x, z pairs per line); set by transit. */
  metroLines: number[][] = [];
  /** Buildings and the people living in them (data/fire.ts, set by events/fire.ts). */
  homes: { x: ArrayLike<number>; z: ArrayLike<number>; people: ArrayLike<number> } | null = null;
  /** Buildings being evacuated now (indices into homes) and the barrier sections being worked on. */
  leaving: number[] = [];
  working: number[] = [];

  mapRoads(net: EdgeLines): void {
    if (!this.roadSec && this.sections && this.roadQ && this.roadQBar)
      this.roadSec = edgeSections(this.sections, net, this.roadQ, this.roadQBar);
  }

  mapWalks(net: EdgeLines): void {
    if (!this.walkSec && this.sections && this.walkQ && this.walkQBar)
      this.walkSec = edgeSections(this.sections, net, this.walkQ, this.walkQBar);
  }

  /** Whether road edge e is under water now. */
  roadClosed(e: number): boolean {
    return this.wet(e, this.roadQ, this.roadQBar, this.roadSec);
  }

  /** Whether walkway edge e is under water now. */
  walkClosed(e: number): boolean {
    return this.wet(e, this.walkQ, this.walkQBar, this.walkSec);
  }

  private wet(e: number, free: Uint16Array | null, bar: Uint16Array | null, sec: Int8Array | null): boolean {
    if (this.q <= 0 || !free) return false;
    const s = sec ? sec[e]! : -1;
    const kept = s >= 0 ? (this.up & (1 << s)) !== 0 : this.barriers;
    const a = kept ? bar : free;
    return !!a && a[e]! !== NEVER_Q && this.q >= a[e]!;
  }
}
