// The flood as every system sees it (M6 Part 5): the river's discharge now, whether the barriers stand,
// and per road and walkway edge the discharge that closes it (from flood.bin, events/flood.ts). Each
// system maps it to its own graph when `rev` changes, like the closures: traffic closes the flooded
// links, people's walkways shut and the people on them are led away.
import { NEVER_Q } from './data/flood';
import type { MetroGate } from './data/logistics';

export class FloodState {
  /** Discharge at Chuchle (m³/s); 0 = no flood. */
  q = 0;
  /** The flood barriers are up (their sections all built). */
  barriers = false;
  /** Bumped on every change of q, barriers or the data. */
  rev = 0;
  roadQ: Uint16Array | null = null;
  roadQBar: Uint16Array | null = null;
  walkQ: Uint16Array | null = null;
  walkQBar: Uint16Array | null = null;
  /** Metro stations the flood threatens (logistics.json, flood_protection.yaml); set by traffic. */
  metro: MetroGate[] = [];

  /** Whether road edge e is under water now. */
  roadClosed(e: number): boolean {
    const a = this.barriers ? this.roadQBar : this.roadQ;
    return !!a && this.q > 0 && a[e]! !== NEVER_Q && this.q >= a[e]!;
  }

  /** Whether walkway edge e is under water now. */
  walkClosed(e: number): boolean {
    const a = this.barriers ? this.walkQBar : this.walkQ;
    return !!a && this.q > 0 && a[e]! !== NEVER_Q && this.q >= a[e]!;
  }
}
