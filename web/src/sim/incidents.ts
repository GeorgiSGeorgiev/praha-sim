// Incidents (user 2026-12-09): a collision between two road users is recorded, not hidden, so the
// police (enforcement, M5) can later be sent to it. The movers avoid every overlap they can; what
// is left (a car pulling out in front of a tram that cannot stop in time, a body found inside
// another) lands here. A ring buffer of the latest; one pair is recorded once per DEDUPE_TICKS.
import type { AgentPool } from './agents';

/** Two vehicle bodies touched or overlapped (or a vehicle could not stop short of one). */
export const INC_COLLISION = 1;
/** A vehicle ran into a person. */
export const INC_PERSON = 2;
/** A crash from the accident model (traffic/accidents.ts), opened as a scene the police go to. */
export const INC_CRASH = 3;

const CAP = 256;
/** The same two agents are recorded again only after this many ticks (a minute of real time). */
const DEDUPE_TICKS = 600;
/** Entries scanned back for a repeat of the same pair. */
const DEDUPE_SCAN = 32;

export class Incidents {
  /** Incidents recorded since the start (the ring keeps the last CAP). */
  total = 0;
  private readonly tick = new Int32Array(CAP);
  private readonly time = new Float64Array(CAP);
  private readonly x = new Float32Array(CAP);
  private readonly z = new Float32Array(CAP);
  private readonly type = new Uint8Array(CAP);
  private readonly kindA = new Uint8Array(CAP);
  private readonly kindB = new Uint8Array(CAP);
  private readonly idA = new Uint32Array(CAP);
  private readonly idB = new Uint32Array(CAP);

  /**
   * Records an incident between agent slots a and b (b −1: none) at (x, z); returns false if the
   * same pair was recorded within the last DEDUPE_TICKS. Agents are matched by id, so a reused slot
   * is a new pair.
   */
  record(
    A: AgentPool,
    tick: number,
    time: number,
    type: number,
    a: number,
    b: number,
    x: number,
    z: number,
  ): boolean {
    const ia = A.id[a]!;
    const ib = b >= 0 ? A.id[b]! : 0;
    for (let k = 1; k <= Math.min(DEDUPE_SCAN, this.total); k++) {
      const p = (this.total - k) % CAP;
      if (tick - this.tick[p]! > DEDUPE_TICKS) break;
      if ((this.idA[p] === ia && this.idB[p] === ib) || (this.idA[p] === ib && this.idB[p] === ia))
        return false;
    }
    const p = this.total % CAP;
    this.tick[p] = tick;
    this.time[p] = time;
    this.x[p] = x;
    this.z[p] = z;
    this.type[p] = type;
    this.kindA[p] = A.kind[a]!;
    this.kindB[p] = b >= 0 ? A.kind[b]! : 0;
    this.idA[p] = ia;
    this.idB[p] = ib;
    this.total++;
    return true;
  }

  /** The kept incidents, oldest first (tools, later the police): [tick, time, type, x, z, kind a, kind b]. */
  rows(): number[][] {
    const out: number[][] = [];
    for (let k = Math.max(0, this.total - CAP); k < this.total; k++) {
      const p = k % CAP;
      out.push([
        this.tick[p]!,
        this.time[p]!,
        this.type[p]!,
        this.x[p]!,
        this.z[p]!,
        this.kindA[p]!,
        this.kindB[p]!,
      ]);
    }
    return out;
  }
}
