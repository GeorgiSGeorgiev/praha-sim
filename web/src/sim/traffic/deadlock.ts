// Rings of cars blocking each other (user 2026-12-09, item 15: "sometimes the traffic gets into
// deadlocks"). Cars never drive through each other any more (traffic/vehicles.ts), so two cars whose
// noses stand in each other's way in a junction box, or a ring of them round a block, would wait for
// ever. Every RING_EVERY ticks the stopped cars' blockers (whatever car each one waits for: the one
// ahead in its lane, the last one on the link it turns into, a car body in its way, the holder of a
// junction movement; Vehicles.whySlot; through trams and buses, AgentPool.waitFor) are followed; a chain that returns to its start is a deadlock, and one car of it leaves: one out of view
// if there is one, else it dissolves where it stands (like a car turning into a gateway) — the ring
// then drives on. No car reverses or passes through another.
import type { SimWorld } from '../world';
import type { Vehicles } from './vehicles';

/** A car stopped this long behind another car may be part of a ring (s). */
const RING_WAIT_S = 8;
/** In view its cars first look for a way out by themselves (escape.ts), this long (s). */
const ESCAPE_S = 22;
/** ... and one dissolves only when neither helped for this long (s). */
const LAST_S = 75;
/**
 * Trams and buses passed through when following a ring: a whole queue of them (at Klárov a ring ran
 * through ten trams queued behind a car waiting for room past them, user 2026-12-17).
 */
const TRANSIT_HOPS = 40;
/** Longest ring followed. */
const RING_MAX = 64;
const RING_EVERY = 10;

/** Members of the ring found last (vehicle indices). */
const ring = new Int32Array(RING_MAX);
/** Agent slot → vehicle index (-1 none), rebuilt per check. */
let bySlot = new Int32Array(0);

/** The head of a queue that has stood for less than this (s): the queue is moving, however slowly. */
const MOVING_S = 60;

/**
 * Vehicle i waits in a queue that is moving: the car at its head (behind however many others, trams and
 * buses) has not stood long. Such a car is held up by traffic, not stuck: it waits its turn (user
 * 2026-12-23: cars in the slow queues of the rush hour dissolved after 150 s).
 */
export function inMovingQueue(w: SimWorld, V: Vehicles, i: number): boolean {
  let s = V.whySlot[i]!;
  for (let q = 0; q < RING_MAX && s >= 0; q++) {
    const k = s < bySlot.length ? bySlot[s]! : -1;
    if (k === i) return false;
    if (k < 0) s = w.agents.waitFor[s]!;
    else if (V.slot[k] !== s || !V.alive[k]) return false;
    else if (V.stopT[k]! < MOVING_S) return true;
    else s = V.whySlot[k]!;
  }
  return false;
}

/** One car of every deadlocked ring is removed via `remove(i, fade)`; returns how many. */
export function breakDeadlocks(
  w: SimWorld,
  V: Vehicles,
  remove: (i: number, fade: boolean) => void,
  ask?: (i: number) => boolean,
  otherWay?: (i: number) => boolean,
): number {
  if (w.tick % RING_EVERY !== 0) return 0;
  const cap = w.agents.capacity;
  if (bySlot.length < cap) bySlot = new Int32Array(cap);
  bySlot.fill(-1, 0, cap);
  for (let i = 0; i < V.n; i++) if (V.alive[i] && V.slot[i]! >= 0) bySlot[V.slot[i]!] = i;
  let broken = 0;
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i] || V.stopT[i]! < RING_WAIT_S || V.whySlot[i]! < 0) continue;
    let n = 0;
    let j = i;
    let closed = false;
    while (n < RING_MAX) {
      ring[n++] = j;
      // through a tram or bus: on to whatever it waits for (a car in its way)
      let s = V.whySlot[j]!;
      let k = bySlot[s]!;
      for (let hop = 0; k < 0 && hop < TRANSIT_HOPS && s >= 0; hop++) {
        s = w.agents.waitFor[s]!;
        k = s >= 0 ? bySlot[s]! : -1;
      }
      if (k < 0 || !V.alive[k] || V.stopT[k]! < RING_WAIT_S || V.whySlot[k]! < 0) break;
      if (k === i) {
        closed = true;
        break;
      }
      j = k;
    }
    if (!closed) continue;
    // each ring once: from its highest index
    let top = -1;
    for (let r = 0; r < n; r++) top = Math.max(top, ring[r]!);
    if (top !== i) continue;
    // not one that must stay (a police car on a call, a lorry being stopped): one out of view first
    let victim = -1;
    for (let r = 0; r < n; r++) {
      const j = ring[r]!;
      if (V.keep[j]) continue;
      const o = V.slot[j]! * 4;
      if (victim < 0 || w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!)) victim = j;
      if (w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!)) break;
    }
    if (victim < 0) continue;
    const o = V.slot[victim]! * 4;
    const seen = !w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!);
    if (seen && ask) {
      let least = Infinity;
      for (let r = 0; r < n; r++) {
        ask(ring[r]!);
        least = Math.min(least, V.stopT[ring[r]!]!);
      }
      if (least < ESCAPE_S) continue;
      // one of them takes another exit, and the ring opens
      let opened = false;
      for (let r = 0; r < n && !opened && otherWay; r++) opened = otherWay(ring[r]!);
      if (opened || least < LAST_S) continue;
    }
    remove(victim, seen);
    broken++;
  }
  return broken;
}
