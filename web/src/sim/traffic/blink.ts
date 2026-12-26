// Turn signals (M6b Part 2, user 2026-12-18: "vehicles should use turn signals that work correctly,
// before left turns at junctions or before non-trivial detours; also useful for debugging"). Every other
// tick, after the vehicles moved, every vehicle's indicator is set in its agent flags (FLAG_BLINK_L/R; the
// renderer flashes the lamps on that side amber):
// - inside a junction or its turn curve: kept as it was set before the node;
// - on the way to a kerb space and into it: right;
// - turning round at a closure, or standing at one about to: left;
// - away from its lane's centre (pulling out of a kerb space, changing lane, stepping round): towards the lane;
// - within BLINK_M of a junction where it turns: left or right (a U-turn there: left); a node where
//   the road only bends is no junction;
// - else off.
import { KIND } from '../kinds';
import { FLAG_BLINK_L, FLAG_BLINK_R } from '../protocol';
import type { SimWorld } from '../world';
import type { ClosedLinks } from './closed';
import type { KerbPark } from './kerb-park';
import { TURN_BACK, TURN_LEFT, TURN_RIGHT, TURN_STRAIGHT, type Junctions } from './junctions';
import { LANE_W, type Links } from './links';
import { WHY_CLOSED, type Vehicles } from './vehicles';

/** Indicate this far before the node (m): about 3 s at town speed, as a driver does. */
const BLINK_M = 35;
/** Off its lane's centre by more than this, it is moving across (m). */
const ACROSS_M = 0.7;
const MASK = FLAG_BLINK_L | FLAG_BLINK_R;

export function blinkers(
  w: SimWorld,
  V: Vehicles,
  L: Links,
  J: Junctions,
  closed: ClosedLinks | null,
  kerbs: KerbPark | null = null,
): void {
  const F = w.agents.flags;
  // half the vehicles each tick (a lamp 0.1 s later is not seen), those out of view every farRate-th
  const rm = V.farRate - 1;
  for (let i = w.tick & 1; i < V.n; i += 2) {
    if (V.far[i] && (((i >> 1) + (w.tick >> 1)) & rm) !== 0) continue;
    // (a ladder truck at work carries its ladder's motion in these bits: traffic/scenes.ts)
    if (!V.alive[i] || V.kind[i] === KIND.ladderUp || V.crash[i]! > 1) continue;
    const slot = V.slot[i]!;
    const was = F[slot]! & MASK;
    let b = 0;
    const l = V.link[i]!;
    if ((closed && closed.turning(i)) || V.why[i] === WHY_CLOSED) b = FLAG_BLINK_L;
    // to a kerb space, and into it: right (out of it: left, as it is off its lane)
    else if (V.park[i]! >= 0 && (V.man[i] || (kerbs && kerbs.stop[i]! - V.s[i]! < BLINK_M))) b = FLAG_BLINK_R;
    // in a roundabout: right before the way out, nothing on the way in or round
    else if (L.round[l]! >= 0) b = V.next[i]! >= 0 && L.round[V.next[i]!]! < 0 ? FLAG_BLINK_R : 0;
    else if (V.prev[i]! >= 0 || J.internal(l)) b = was;
    else {
      const off = L.offset0[l]! + V.lane[i]! * LANE_W - V.lat[i]!;
      if (Math.abs(off) > ACROSS_M) b = off < 0 ? FLAG_BLINK_L : FLAG_BLINK_R;
      else {
        const n = V.next[i]!;
        const toEnd = L.length[l]! - V.s[i]!;
        if (n >= 0 && toEnd < BLINK_M && L.round[n]! < 0) {
          // only at a junction (a node where the road merely bends is no turn: user 2026-12-21, cars
          // blinked on curves); a junction just past a short link ahead is signalled already now
          let a = l;
          let m = n;
          if (!J.isJunction[L.to[l]!]) {
            const n2 = V.next2[i]!;
            a = n2 >= 0 && toEnd + L.length[n]! < BLINK_M && J.isJunction[L.to[n]!] ? n : -1;
            m = n2;
          } else if (J.internal(n) && V.next2[i]! >= 0) m = V.next2[i]!;
          const t = a >= 0 && m >= 0 ? J.turn(a, m) : TURN_STRAIGHT;
          b = t === TURN_LEFT || t === TURN_BACK ? FLAG_BLINK_L : t === TURN_RIGHT ? FLAG_BLINK_R : 0;
        }
      }
    }
    if (b !== was) F[slot] = (F[slot]! & ~MASK) | b;
  }
}
