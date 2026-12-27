// The follow camera (core/chase.ts) in a made-up old town: narrow lanes, right-angled corners, houses of 18 m,
// a bridge over the way. Many walks and drives; the camera is never inside anything, turns and rises within its limits, and
// nothing jumps.
import { describe, expect, it } from 'vitest';
import { Chase, glide, RISE, TURN, type ChaseStyle } from '../../src/core/chase';
import { Rng } from '../../src/core/rng';

const LANE = 7;
const BLOCK = 46;
const HIGH = 18;
let ARCADES = false;
/** Streets every BLOCK metres both ways, houses between. */
const town = (x: number, z: number): number => {
  const [a, b] = [Math.abs(x - BLOCK * Math.round(x / BLOCK)), Math.abs(z - BLOCK * Math.round(z / BLOCK))];
  if (ARCADES) {
    // some streets go through under a house, 14 m deep
    if (b < LANE / 2 && Math.abs(a - 16) < 7 && Math.round(z / BLOCK) % 3 === 1) return HIGH;
    // others are wider to one side, and along the other the houses stand over the pavement where they walk
    const dz = z - BLOCK * Math.round(z / BLOCK);
    if (Math.round(z / BLOCK) % 3 === 2 && a >= LANE / 2 && dz > -11 && dz < LANE / 2)
      return dz < -1 ? 0 : HIGH;
  }
  if (a >= LANE / 2 && b >= LANE / 2) return HIGH;
  // a covered bridge across one lane
  return Math.abs(x - 20) < 2 && b < LANE / 2 && Math.abs(z) < 5 ? 9 : 0;
};

/** A way through the streets: a corner every one to three blocks. */
function way(r: Rng): [number, number][] {
  const p: [number, number][] = [[0, 0]];
  let d = r.int(0, 4);
  for (let k = 0; k < 30; k++) {
    const n = r.int(1, 4) * BLOCK;
    const [x, z] = p.at(-1)!;
    p.push([x + [1, 0, -1, 0][d]! * n, z + [0, 1, 0, -1][d]! * n]);
    d = (d + (r.next() < 0.5 ? 1 : 3)) % 4;
  }
  return p;
}

const PERSON: ChaseStyle = { dist: 9, pitch: 0.36, high: 1.3, turns: true };
const CAR: ChaseStyle = { dist: 17, pitch: 0.38, high: 1, turns: true };

function follow(style: ChaseStyle, speed: number, seed: number, seconds: number, fps: number) {
  const r = new Rng(seed);
  const pts = way(r);
  let [i, s, stop, t0] = [1, 0, 0, 0];
  const f = { x: 0, y: 0, z: 0, way: [] as number[] };
  const c = new Chase(style, f, { x: 60, y: 90, z: 80, tx: 5, ty: 0, tz: 4 });
  const worst = { inside: 0, turn: 0, turnA: 0, rise: 0, jump: 0, off: 0 };
  let turn = 0;
  let was: number[] | null = null;
  let step: number[] = [0, 0, 0];
  const dt = 1 / fps;
  for (let t = 0; t < seconds; t += dt) {
    const left = Math.hypot(pts[i]![0] - f.x, pts[i]![1] - f.z);
    const gone = Math.hypot(pts[i - 1]![0] - f.x, pts[i - 1]![1] - f.z);
    if (stop > 0) stop -= dt;
    else {
      // slower round the corners
      s += Math.min(speed, 4 + 0.45 * Math.min(left, gone)) * dt;
      if (r.next() < 0.05 * dt) stop = r.range(1, 9);
    }
    let [ax, az] = pts[i - 1]!;
    let [bx, bz] = pts[i]!;
    let l = Math.hypot(bx - ax, bz - az);
    if (s > l && i + 1 < pts.length) {
      s -= l;
      i++;
      [ax, az] = pts[i - 1]!;
      [bx, bz] = pts[i]!;
      l = Math.hypot(bx - ax, bz - az);
    }
    const u = Math.min(1, s / l);
    f.x = ax + (bx - ax) * u;
    f.z = az + (bz - az) * u;
    f.way = pts.slice(i, i + 4).flatMap(([x, z]) => [x, 0, z]);
    c.step(dt, f, town);
    const [x, y, z] = c.pos;
    worst.inside = Math.max(worst.inside, town(x, z) + 0.3 - y);
    worst.turn = Math.max(worst.turn, Math.abs(c.turning));
    worst.turnA = Math.max(worst.turnA, Math.abs(c.turning - turn) / dt);
    worst.rise = Math.max(worst.rise, Math.abs(c.rising));
    turn = c.turning;
    if (t > 4) {
      worst.off = Math.max(worst.off, Math.hypot(c.at[0] - f.x, c.at[2] - f.z));
      if (was) {
        const now = [x - was[0]!, y - was[1]!, z - was[2]!];
        if (t0 > 0) worst.jump = Math.max(worst.jump, Math.hypot(...now.map((v, k) => v - step[k]!)) / dt);
        step = now;
        t0 = t;
      }
      was = [x, y, z];
    }
  }
  return worst;
}

describe('the follow camera', () => {
  it('glides to its goal without going past it', () => {
    let [x, v] = [0, 0];
    let most = 0;
    for (let k = 0; k < 600; k++) {
      v = glide(v, 1.5 - x, 1 / 60, TURN.v, TURN.a);
      x += v / 60;
      most = Math.max(most, x);
    }
    expect(x).toBeCloseTo(1.5, 2);
    expect(most).toBeLessThan(1.53);
  });

  for (const [name, style, speed] of [
    ['a person', PERSON, 1.4],
    ['a car', CAR, 9],
  ] as const)
    it(`goes with ${name} through narrow streets: never inside a house, always calm`, () => {
      for (let seed = 1; seed <= 12; seed++)
        for (const fps of [60, 14]) {
          const w = follow(style, speed, seed, 240, fps);
          const at = `${name} ${seed} at ${fps}/s ${JSON.stringify(w)}`;
          expect(w.inside, at).toBeLessThanOrEqual(0);
          expect(w.turn, at).toBeLessThanOrEqual(TURN.v + 1e-6);
          expect(w.turnA, at).toBeLessThanOrEqual(TURN.a + 1e-6);
          expect(w.rise, at).toBeLessThanOrEqual(RISE.v + 1e-6);
          expect(w.off, at).toBeLessThan(speed * 0.9 + 1);
          // (change of speed from one frame to the next, m/s)
          // (at 14 frames a second in lanes of 7 m it may hop once: rare, and never into a wall)
          expect(w.jump * (1 / fps), at).toBeLessThan(fps === 60 ? 0.25 : 3);
        }
    });

  it('looks in under arcades, and flies over a house that somebody walks through', () => {
    ARCADES = true;
    for (const [style, speed] of [
      [PERSON, 1.4],
      [CAR, 9],
    ] as const)
      for (let seed = 1; seed <= 12; seed++) {
        const w = follow(style, speed, seed, 240, 60);
        const at = `${speed} ${seed} ${JSON.stringify(w)}`;
        expect(w.inside, at).toBeLessThanOrEqual(0);
        expect(w.turn, at).toBeLessThanOrEqual(TURN.v + 1e-6);
        // (no car drives in an arcade: there it may hop a little)
        expect(w.jump / 60, at).toBeLessThan(speed > 2 ? 1 : 0.3);
      }
    ARCADES = false;
  });

  it('stands high and never turns with reduced motion', () => {
    const f = { x: 0, y: 0, z: 0, way: [] };
    const c = new Chase(PERSON, f, { x: 9, y: 9, z: 9, tx: 0, ty: 0, tz: 0 }, true);
    const h = c.heading;
    for (let k = 0; k < 300; k++) {
      f.x += 0.05;
      c.step(1 / 30, f, town);
      expect(c.heading).toBe(h);
    }
    expect(c.pos[1]).toBeGreaterThan(20);
  });
});
