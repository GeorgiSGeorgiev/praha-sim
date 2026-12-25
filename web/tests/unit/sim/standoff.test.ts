// Vehicles that meet where they cannot pass get out of it by themselves (user 2026-12-25, bug 3;
// traffic/jams.ts): five small scenes, each to its end. In every one nobody is taken away, no body comes into
// another, nobody slides or turns on the spot, and the one that gives way does so once.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { KIND, KIND_LOOK } from '../../../src/sim/kinds';
import { overlap } from '../../../src/sim/obb';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';

const X = 750;
const Z = 750;

/** An empty town with the junction (750, 750) in view; `narrow`: the street east of it is one lane wide for both ways. */
function town(narrow = false) {
  const net = grid(8, 250);
  const w = createWorld(3, { vehicles: 100, peds: 0 }, {}, 600);
  const sys = new TrafficSystem();
  void sys.init(w, 0);
  sys.setNetwork(net, 100);
  const [a, b, c, d] = [X - 200, Z - 200, X + 200, Z + 200];
  w.window.set({ poly: [a, b, c, b, c, d, a, d], camX: X, camZ: Z, camY: 200, draw: 500 });
  w.time = Date.UTC(2026, 11, 2, 2, 0);
  w.speed = 1;
  const V = sys.veh!;
  const L = sys.links!;
  const A = w.agents;
  const P = A.pos;
  const mine: { i: number; id: number; x: number; z: number; h: number; back: number; turns: number }[] = [];
  let hook = (): void => {};
  let deepest = 0;
  let bad = '';
  const step = () => {
    w.tick++;
    w.dt = 0.1;
    w.obstacles.rebuild();
    hook();
    sys.tick(w, 0.1);
    // (the town stays empty but for the vehicles of the scene)
    for (let j = 0; j < V.n; j++)
      if (V.alive[j] && !mine.some((m) => m.i === j && m.id === A.id[V.slot[j]!])) sys.remove(w, j, false);
    A.endTick(FLAG_SOURCE);
    for (const m of mine) {
      if (!V.alive[m.i] || A.id[V.slot[m.i]!] !== m.id) {
        // (it may drive out of the area)
        if (Math.max(Math.abs(m.x - X), Math.abs(m.z - Z)) < 150) bad ||= 'taken away';
        continue;
      }
      if (V.far[m.i]) {
        // (out of sight: in longer steps)
        const o = V.slot[m.i]! * 4;
        [m.x, m.z, m.h] = [P[o]!, P[o + 2]!, P[o + 3]!];
        continue;
      }
      const o = V.slot[m.i]! * 4;
      const [x, z, h] = [P[o]!, P[o + 2]!, P[o + 3]!];
      const along = (x - m.x) * Math.cos(m.h) + (z - m.z) * Math.sin(m.h);
      const side = Math.abs(-(x - m.x) * Math.sin(m.h) + (z - m.z) * Math.cos(m.h));
      const dh = Math.abs(Math.atan2(Math.sin(h - m.h), Math.cos(h - m.h)));
      if (side > 0.03 + 0.3 * Math.abs(along)) bad ||= `slides ${side.toFixed(2)} on ${along.toFixed(2)} m`;
      if (dh > 0.02 + Math.abs(along) / 3.5) bad ||= `turns ${dh.toFixed(2)} on ${along.toFixed(2)} m`;
      if (Math.abs(along) > 1.6) bad ||= `jumps ${along.toFixed(1)} m`;
      if (along < -0.01) {
        if (m.back <= 0) m.turns++;
        m.back = 5;
      } else if (along > 0.01) m.back--;
      m.x = x;
      m.z = z;
      m.h = h;
      for (let s = 0; s < A.capacity; s++) {
        if (s * 4 === o || !A.owner[s]) continue;
        const [ka, kb] = [KIND_LOOK[V.kind[m.i]!]!, KIND_LOOK[A.kind[s]!]!];
        for (let c = deepest + 0.05; c < 1; c += 0.05) {
          const q = s * 4;
          const [la, wa, lb, wb] = [ka.length, ka.width, kb.length, kb.width].map((k) => (k - c) / 2);
          if (!overlap(x, z, h, la!, wa!, P[q]!, P[q + 2]!, P[q + 3]!, lb!, wb!)) break;
          deepest = c;
        }
      }
    }
  };
  step();
  /** The link from the junction's neighbour (dx, dz) blocks away to it, or away from it. */
  const link = (dx: number, dz: number, out = false): number => {
    for (let k = 0; k < L.n; k++) {
      const [p, q] = out ? [L.to[k]!, L.from[k]!] : [L.from[k]!, L.to[k]!];
      if (net.nodeX[q] !== X || net.nodeZ[q] !== Z) continue;
      if (net.nodeX[p] === X + 250 * dx && net.nodeZ[p] === Z + 250 * dz) return k;
    }
    throw new Error('no street');
  };
  if (narrow) L.offset0[link(1, 0)] = L.offset0[link(1, 0, true)] = 0;
  /** A vehicle on link l, its front s m along, going on to `next`. */
  const add = (l: number, s: number, next = -1, kind: number = KIND.car): number => {
    const i = sys['window']!.spawnAt(w, V, 0, kind, l, 0, s, 0, 0);
    V.next[i] = next;
    const o = V.slot[i]! * 4;
    // (its middle, from the first)
    const m = V.len[i]! / 2;
    P[o] = P[o]! - Math.cos(P[o + 3]!) * m;
    P[o + 2] = P[o + 2]! - Math.sin(P[o + 3]!) * m;
    w.obstacles.update(V.slot[i]!);
    mine.push({ i, id: A.id[V.slot[i]!]!, x: P[o]!, z: P[o + 2]!, h: P[o + 3]!, back: 0, turns: 0 });
    return i;
  };
  return {
    w,
    sys,
    V,
    L,
    link,
    add,
    mine,
    set hook(f: () => void) {
      hook = f;
    },
    jams: sys['jams']!.n,
    /** Runs until `over`, at most `s` seconds; how long it took. */
    until(over: () => boolean, s: number): number {
      let k = 0;
      while (k < s * 10 && !over()) {
        step();
        k++;
      }
      return k / 10;
    },
    check() {
      expect(bad).toBe('');
      expect(deepest).toBeLessThan(0.11);
      // nobody drives back and forth
      for (const m of mine) expect(m.turns).toBeLessThanOrEqual(1);
    },
  };
}

type Town = ReturnType<typeof town>;

/** A tram or bus that keeps to its line (x, z points) and stops before whatever stands on it. */
function transit(t: Town, kind: number, line: [number, number][]) {
  const A = t.w.agents;
  const slot = A.spawn(1, kind, 0);
  const look = KIND_LOOK[kind]!;
  const at = (d: number, out: Float64Array): boolean => {
    for (let k = 0; k + 1 < line.length; k++) {
      const [a, b] = [line[k]!, line[k + 1]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d <= len) {
        out[0] = a[0] + ((b[0] - a[0]) * d) / len;
        out[1] = 0;
        out[2] = a[1] + ((b[1] - a[1]) * d) / len;
        out[3] = Math.atan2(b[1] - a[1], b[0] - a[0]);
        return true;
      }
      d -= len;
    }
    return false;
  };
  const p = new Float64Array(5);
  const self = { slot, d: look.length / 2, moved: 0 };
  const put = () => {
    at(self.d, p);
    A.set(slot, p[0]!, 0, p[2]!, p[3]!);
    t.w.obstacles.update(slot);
  };
  t.w.trackAhead = (s, m, out) => s === slot && at(self.d + look.length / 2 + m, out);
  put();
  t.hook = () => {
    let free = 1;
    let by = -1;
    for (let m = 0.4; m < 3 && by < 0; m += 0.4) {
      if (!at(self.d + m, p)) break;
      const f = t.w.obstacles.hits(p[0]!, p[2]!, p[3]!, look.length / 2, look.width / 2, 1, slot, -1, -1, 0);
      if (f >= 0) {
        by = f;
        free = 0;
      }
    }
    A.waitFor[slot] = by;
    A.vel[slot] = free * 3;
    self.d += free * 0.3;
    self.moved = self.d - look.length / 2;
    put();
  };
  return self;
}

describe('vehicles that meet where they cannot pass', () => {
  it('head-on in a narrow street: one backs out, the other passes, and it goes on', () => {
    const t = town(true);
    const into = t.link(1, 0, true);
    const a = t.add(into, 26);
    const b = t.add(into ^ 1, 250 - 34, t.link(-1, 0, true));
    const s = t.until(() => t.V.s[a]! > 150 && t.V.link[b] !== (into ^ 1), 150);
    expect(s).toBeLessThan(150);
    expect(t.jams.rings).toBeGreaterThan(0);
    expect(t.mine.filter((m) => m.turns > 0).length).toBeLessThanOrEqual(1);
    t.check();
  });

  it('the same with a queue behind each: the shorter one backs up, its last car first', () => {
    const t = town(true);
    const into = t.link(1, 0, true);
    for (const s of [26, 19]) t.add(into, s);
    for (const s of [34, 41, 48, 55]) t.add(into ^ 1, 250 - s, t.link(-1, 0, true));
    const s = t.until(
      () =>
        t.mine.slice(0, 2).every((m) => t.V.link[m.i] !== into || t.V.s[m.i]! > 120) &&
        t.mine.slice(2).every((m) => t.V.link[m.i] !== (into ^ 1)),
      240,
    );
    expect(s).toBeLessThan(240);
    expect(t.mine.filter((m) => m.turns > 0).length).toBeLessThanOrEqual(2);
    t.check();
  });

  it('a car on the rails before a tram: the car makes way, the tram never backs or leaves them', () => {
    const t = town();
    const from = t.link(-1, 0);
    // its nose over the track of the street it crosses
    const a = t.add(from, 249.5, t.link(1, 0, true));
    const tram = transit(t, KIND.tramT3, [
      [X + 1.6, Z + 30],
      [X + 1.6, Z - 60],
    ]);
    const s = t.until(() => tram.moved > 45 && t.V.link[a] !== from && t.V.s[a]! > 20, 120);
    expect(s).toBeLessThan(120);
    t.check();
  });

  it('a bus against a car in a narrow street: the car backs up to where the bus gets by', () => {
    const t = town(true);
    const into = t.link(1, 0, true);
    const a = t.add(into, 18);
    t.V.prev[a] = -1;
    const bus = transit(t, KIND.bus, [
      [X + 40, Z],
      [X + 6, Z],
      [X + 1, Z - 2],
      [X, Z - 7],
      [X, Z - 70],
    ]);
    const s = t.until(() => bus.moved > 70 && t.V.s[a]! > 60, 150);
    expect(s).toBeLessThan(150);
    expect(t.mine[0]!.turns).toBe(1);
    t.check();
  });

  it('a blocked junction, each of four in the way of the next: it opens', () => {
    const t = town();
    const ways: [number, number][] = [
      [-1, 0],
      [0, 1],
      [1, 0],
      [0, -1],
    ];
    for (const [x, z] of ways) t.add(t.link(x, z), 249.8, t.link(-x, -z, true));
    const s = t.until(
      () => t.mine.every((m) => t.V.link[m.i] !== t.link(0, 0 + 1) && t.V.s[m.i]! < 249 && t.V.s[m.i]! > 25),
      120,
    );
    expect(s).toBeLessThan(120);
    expect(t.jams.rings).toBeGreaterThan(0);
    t.check();
  });

  it('an ordinary queue is none: nobody manoeuvres', () => {
    const t = town();
    const from = t.link(-1, 0);
    const a = t.add(from, 200, t.link(1, 0, true));
    t.V.hold[a] = 200;
    for (const s of [193, 186, 179, 172]) t.add(from, s, t.link(1, 0, true));
    t.until(() => false, 60);
    expect(t.jams.rings).toBe(0);
    t.check();
  });
});
