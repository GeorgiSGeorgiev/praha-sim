// The two officers of a police stop on foot: out at the doors of their car, along the stopped vehicle to the driver's
// door, and back again (police-stops.ts).
import { KIND, KIND_LOOK } from '../kinds';
import { FLAG_DRAPE, FLAG_SOURCE, POSE_SHIFT } from '../protocol';
import type { SimWorld } from '../world';
import type { Vehicles } from './vehicles';

/** Officers walk at this pace (m/s); they stand this far from the vehicle's side (m). */
const WALK_V = 1.35;
const BESIDE_M = 0.45;
/** Look of an officer on foot (kinds.ts: police patrol). */
const OFFICER = 23;
const STANDS = 1 << POSE_SHIFT;

export class Officers {
  /** Agent slots and ids of those on foot, and how far each has walked (m). */
  readonly list: { slot: number; id: number; d: number }[] = [];

  /** The two officers get out at the doors of their car. */
  stepOut(w: SimWorld, V: Vehicles, owner: number, i: number, p: number): void {
    for (let k = 0; k < 2; k++) {
      const slot = w.agents.spawn(owner, OFFICER, FLAG_SOURCE);
      if (slot < 0) return;
      this.list.push({ slot, id: w.agents.id[slot]!, d: 0 });
      this.put(w, V, i, p, k, false);
    }
  }

  /** Officer k where they are on their way: from their door along the vehicle's left side to the driver's, or its right. */
  private put(w: SimWorld, V: Vehicles, i: number, p: number, k: number, back: boolean): number {
    const A = w.agents;
    const m = this.list[k]!;
    const side = k ? 1 : -1;
    const [a, b] = [V.slot[p]! * 4, V.slot[i]! * 4];
    const P = A.pos;
    const ph = P[a + 3]!;
    const ih = P[b + 3]!;
    // (a lorry's own middle is that of its tractor)
    const look = KIND_LOOK[V.kind[i]!]!;
    const pw = side * (0.9 + BESIDE_M);
    const iw = side * (look.width / 2 + BESIDE_M);
    const tail = V.kind[i] === KIND.tractor ? look.length / 2 - V.len[i]! : -look.length / 2;
    const nose = look.length / 2 - (k ? look.length * 0.55 : 1.6);
    const way = [
      [P[a]! + Math.cos(ph) * 0.4 - Math.sin(ph) * pw, P[a + 2]! + Math.sin(ph) * 0.4 + Math.cos(ph) * pw],
      [P[b]! + Math.cos(ih) * tail - Math.sin(ih) * iw, P[b + 2]! + Math.sin(ih) * tail + Math.cos(ih) * iw],
      [P[b]! + Math.cos(ih) * nose - Math.sin(ih) * iw, P[b + 2]! + Math.sin(ih) * nose + Math.cos(ih) * iw],
    ] as const;
    let left = m.d;
    let len = 0;
    let [x, z] = way[0];
    let h = ih;
    for (let q = 0; q < 2; q++) {
      const [ax, az] = way[q]!;
      const [bx, bz] = way[q + 1]!;
      const g = Math.hypot(bx - ax, bz - az) || 1;
      len += g;
      if (left > 0) {
        const f = Math.min(1, left / g);
        x = ax + (bx - ax) * f;
        z = az + (bz - az) * f;
        h = Math.atan2(bz - az, bx - ax);
      }
      left -= g;
    }
    const at = m.d >= len;
    // at the door they face the driver
    if (at && !back) h = ih - (side * Math.PI) / 2;
    else if (back) h += Math.PI;
    A.set(m.slot, x, P[a + 1]! + (P[b + 1]! - P[a + 1]!) * Math.min(1, m.d / len), z, h);
    A.level[m.slot] = A.level[V.slot[i]!]!;
    const keep = A.flags[m.slot]! & FLAG_SOURCE;
    A.flags[m.slot] = keep | (A.flags[V.slot[i]!]! & FLAG_DRAPE) | (at && !back ? STANDS : 0);
    A.vel[m.slot] = at && !back ? 0 : WALK_V;
    return len;
  }

  /** They walk up, or back to their car; `since`: seconds of this part of the stop. */
  walk(w: SimWorld, V: Vehicles, i: number, p: number, back: boolean, since: number): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const m = this.list[k]!;
      if (w.agents.id[m.slot] !== m.id) {
        this.list.splice(k, 1);
        continue;
      }
      // (the second one gets out a moment later)
      if (!back && since < 1 + 1.5 * k) continue;
      const len = this.put(w, V, i, p, k, back);
      m.d = back ? Math.min(m.d, len) - WALK_V * w.dt : Math.min(len, m.d + WALK_V * w.dt);
      if (back && m.d <= 0) {
        w.agents.despawn(m.slot, true);
        this.list.splice(k, 1);
      }
    }
  }

  end(w: SimWorld): void {
    for (const m of this.list) if (w.agents.id[m.slot] === m.id) w.agents.despawn(m.slot, true);
    this.list.length = 0;
  }
}
