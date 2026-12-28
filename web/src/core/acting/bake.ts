// A scene worked out before it is played: where everybody is and how they hold themselves, thirty times a second. The
// two of a fight are set to the right distance, the fist to the spot it hits, the soles to the ground, the barrel to
// what it shoots at. Drawing then only reads it, so a pause, a second take and a test all see the same thing.
import { ACT, type Spot, spotAt } from '../film-take';
import { HELD, MUZZLE } from './held';
import { type Ahead, type Foot, newFoot, place, step } from './feet';
import { MOVES, type Reply, takeIt, throwBody } from './moves';
import * as pose from './poses';
import { carryHands, HIP_Y, lower, mix, newRig, R, RIG, type Rig, type V3, within } from './rig'; // prettier-ignore
import { land } from './blows';
import { type Baked, clamp, DT, type Ground, HZ, type Part, type Play, type Size, toWorld, wrap } from './scene'; // prettier-ignore
import { aimAt, overShoulder, shotOf, target } from './shots';
import { aloft, downSince, fightWays, soften } from './ways';

const FADE_S = 0.24;
const TURN = 7.5;
const RISER = 0.16;
/** A step in the ground under one sole (m). */
const EDGE_M = 0.07;
export const RISE_S = 1.7;

/** The left hand on the thing the right one holds. */
function both(r: Rig, [a, u, o]: readonly [number, number, number]): void {
  const [e, w] = [r[R.aimUp]!, r[R.aimTo]!];
  const x = a * Math.cos(e) - u * Math.sin(e);
  r[R.handL] = r[R.handR]! + x * Math.cos(w) - o * Math.sin(w);
  r[R.handL + 1] = r[R.handR + 1]! + a * Math.sin(e) + u * Math.cos(e);
  r[R.handL + 2] = r[R.handR + 2]! + x * Math.sin(w) + o * Math.cos(w);
}

/** From (x, z) along the way to the middle of a tread, if an edge is under the sole there (m). */
function tread(ground: Ground, x: number, z: number, dx: number, dz: number): number {
  const at = (d: number): number => ground(x + dx * d, z + dz * d);
  const flat = (d: number): boolean =>
    Math.abs(at(d + 0.1) - at(d)) < EDGE_M && Math.abs(at(d - 0.08) - at(d)) < EDGE_M;
  if (flat(0)) return 0;
  for (let d = 0.04; d < 0.2; d += 0.04) {
    if (flat(d)) return d;
    if (flat(-d)) return -d;
  }
  return 0;
}

/** The ground a foot goes by: in the air from where it was to where it comes down, up early and down late (stairs). */
function under1(q: Foot, ground: Ground): number {
  if (!q.of) return ground(q.x, q.z);
  const [a, b] = [ground(q.x0, q.z0), ground(q.x1, q.z1)];
  const u = q.s / q.of;
  const at = (t: number): number => {
    const k = b > a ? clamp(t * 1.7) : clamp((t - 0.4) / 0.6);
    return a + (b - a) * k * k * (3 - 2 * k);
  };
  if (Math.abs(b - a) < 0.05) return at(u);
  // (and over the edge of each tread between)
  let over = 0;
  for (let t = 0.15; t < 0.9; t += 0.1) {
    const k = t * t * (3 - 2 * t);
    over = Math.max(over, ground(q.x0 + (q.x1 - q.x0) * k, q.z0 + (q.z1 - q.z0) * k) - at(t));
  }
  return at(u) + over * clamp(Math.min(u, 1 - u) * 6);
}

export function bake(play: Play, sizes: readonly Size[], ground: Ground, rail: Ground | null = null): Baked {
  const acts = play.acts ?? [];
  const n = Math.ceil((play.len ?? 20) * HZ) + 1;
  const parts: Part[] = (play.fights ?? [])
    .filter((f) => f[2] >= 0)
    .map(([t, a, b, name, reply], k) => ({
      t,
      a,
      b,
      name,
      move: MOVES[name]!,
      reply: reply as Reply,
      side: k % 2 ? -1 : 1,
    })) // prettier-ignore
    .sort((p, q) => p.t - q.t);
  const rises = (play.fights ?? []).filter((f) => f[2] < 0);
  const shots = [...(play.shots ?? [])].sort((p, q) => p[0] - q[0]);
  const ways = fightWays(play, parts);
  const root = acts.map(() => new Float32Array(n * 4));
  const rig = acts.map(() => new Float32Array(n * RIG));
  const stands = acts.map(() => new Uint8Array(n));
  const spot: Spot = { x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 };

  // ---- where they are and which way they look
  const extra = acts.map(() => new Float32Array(n));
  const act = acts.map(() => new Uint8Array(n));
  const since = acts.map(() => new Float32Array(n));
  acts.forEach((_, i) => {
    const w = ways[i]!;
    const at = root[i]!;
    for (let f = 0; f < n; f++) {
      spotAt(w, f * DT, spot);
      at[f * 4] = spot.x;
      at[f * 4 + 1] = spot.z;
      at[f * 4 + 3] = spot.h;
      extra[i]![f] = spot.y;
      act[i]![f] = spot.act;
      // (one act over several stretches is one)
      let k = 0;
      while (k + 1 < w.length && w[k + 1]![0] <= f * DT) k++;
      while (k > 0 && w[k - 1]![4] === spot.act) k--;
      since[i]![f] = f * DT - w[k]![0];
    }
    soften(at, act[i]!, n);
  });
  const mine = acts.map((_, i) => parts.filter((p) => p.a === i || p.b === i));
  acts.forEach((_, i) => {
    const at = root[i]!;
    let h = at[3]!;
    for (let f = 0; f < n; f++) {
      const t = f * DT;
      let want = at[f * 4 + 3]!;
      const fight = mine[i]!.find((p) => p.t + 0.4 >= t) ?? mine[i]![mine[i]!.length - 1];
      const own = mine[i]!;
      const lies = downSince(i, t, parts, rises) >= 0;
      if (lies) want = h;
      else if (fight && t > own[0]!.t - 0.9 && t < own[own.length - 1]!.t + 0.7) {
        const o = root[fight.a === i ? fight.b : fight.a]!;
        want = Math.atan2(o[f * 4 + 1]! - at[f * 4 + 1]!, o[f * 4]! - at[f * 4]!);
      } else if (act[i]![f] === ACT.aim) {
        const s = shotOf(shots, i, t);
        if (s) {
          const o = s[2] >= 0 ? root[s[2]]! : null;
          want = Math.atan2((o ? o[f * 4 + 1]! : s[4]) - at[f * 4 + 1]!, (o ? o[f * 4]! : s[3]) - at[f * 4]!);
        }
      }
      if (f) h += clamp(wrap(want - h), -TURN * DT, TURN * DT);
      else h = want;
      at[f * 4 + 3] = h;
    }
  });

  // ---- the bodies, the feet on the ground
  const tmp = newRig();
  const old = newRig();
  const now = newRig();
  const up = newRig();
  acts.forEach((p, i) => {
    // (who only stands there is drawn as anybody who stands)
    if (p.steps.length < 2 && !mine[i]!.length) return;
    const at = root[i]!;
    const seed = i * 1.7 + 0.6;
    const has = (name: string): boolean => (p.items ?? []).some((q) => q[2] === name);
    // (field glasses go up to the eyes slowly, and come down again)
    const glasses = has('binoculars');
    const fade = glasses ? 0.7 : FADE_S;
    const armed = (p.items ?? []).some((q) => q[2] === 'gun') || shots.some((s) => s[1] === i);
    const feet: [Foot, Foot] = [newFoot(), newFoot()];
    const base = [0, 0];
    let was = 1;
    let landed = -9;
    for (let f = 0; f < n; f++) {
      const t = f * DT;
      const o = f * 4;
      const [x, z, h] = [at[o]!, at[o + 1]!, at[o + 3]!];
      const g0 = Math.max(0, f - 2);
      const g1 = Math.min(n - 1, f + 2);
      const [vx, vz] = [(at[g1 * 4]! - at[g0 * 4]!) / ((g1 - g0) * DT), (at[g1 * 4 + 1]! - at[g0 * 4 + 1]!) / ((g1 - g0) * DT)]; // prettier-ignore
      const v = Math.hypot(vx, vz);
      const spin = wrap(at[g1 * 4 + 3]! - at[g0 * 4 + 3]!) / ((g1 - g0) * DT);
      const make = (r: Rig, what: number, s: number): Rig => {
        switch (what) {
          case ACT.walk:
          case ACT.run:
            return pose.going(r, 0, v, spin);
          case ACT.aim:
            return pose.aiming(r, t, seed, 0);
          case ACT.fight:
            return pose.guard(r, t, seed);
          case ACT.fall:
            return pose.falling(r, s, seed, t);
          case ACT.hands:
            return pose.cheering(r, t, seed);
          case ACT.sit:
            return pose.sitting(r, t, seed);
          case ACT.look:
            return glasses ? pose.glassing(r, t, seed, true) : pose.pointing(r, t, seed, 0.25);
          case ACT.duck:
            return pose.ducked(r, t, seed, armed);
          case ACT.ride:
            return pose.riding(r, t, seed);
          case ACT.skid:
            return pose.dragged(r, t, seed);
          case ACT.jump:
            return pose.flying(r, s / 0.6);
          case ACT.drop:
            return pose.toppling(r, s);
          default:
            return glasses ? pose.glassing(r, t, seed, false) : pose.standing(r, t, seed);
        }
      };
      const what = act[i]![f]!;
      const s = since[i]![f]!;
      make(now, what, s);
      if (s < fade && f > 0) {
        const k = Math.round((t - s) * HZ) - 1;
        if (k >= 0 && act[i]![k] !== what) {
          make(old, act[i]![k]!, since[i]![k]! + s);
          mix(old, now, pose.ease(s / fade), now);
        }
      }
      const hold = sizes[i]!.hold;
      if (hold && what !== ACT.fall) {
        const [hx, hy, hz] = hold === 1 ? [0.21, 1.1, 0.15] : [0.08, 1.86, 0.18];
        now[R.handR] = hx;
        now[R.handR + 1] = hy;
        now[R.handR + 2] = hz;
      }
      const bag = sizes[i]!.bag;
      // (seated, a bag stands on the ground beside, the hand on it)
      if (bag && what === ACT.sit) {
        const k = bag === 'left' ? R.handL : R.handR;
        [now[k], now[k + 1], now[k + 2]] = [0.06, 0.93, bag === 'left' ? -0.3 : 0.3];
      }
      if (what === ACT.jump) landed = t;
      if (t - landed > 0 && t - landed < 0.8) {
        // (the knees take it)
        const k = pose.ease((t - landed) / 0.12) * pose.ease((0.8 - (t - landed)) / 0.55);
        now[R.hipY] = now[R.hipY]! - 0.33 * k;
        now[R.lean] = now[R.lean]! + 0.5 * k;
        now[R.handL + 1] = now[R.handL + 1]! + 0.3 * k;
        now[R.handR + 1] = now[R.handR + 1]! + 0.3 * k;
      }
      let free = what === ACT.fall || what === ACT.sit || what === ACT.skid || what === ACT.ride || what === ACT.jump || what === ACT.drop ? 1 : 0; // prettier-ignore
      // what the others do to them, and they to the others
      for (const q of parts) {
        const e = t - q.t;
        if (e < -0.8 || e > 1.6) continue;
        if (q.a === i) throwBody(now, q.move, e);
        else if (q.b === i && q.reply !== 'thrown') takeIt(now, q.move.zone, q.reply, e, q.side, q.name === 'jab' || q.name === 'prod' ? 0.55 : 1); // prettier-ignore
      }
      for (const q of shots) {
        const e = t - q[0];
        if (q[2] === i && e > 0 && e < 1.5) takeIt(now, 'chest', 'takes', e, 1, 0.75);
      }
      const down = downSince(i, t, parts, rises);
      if (down >= 0) {
        const thrown = parts.find(
          (q) => q.b === i && q.reply === 'thrown' && t >= q.t && t - q.t < down + 0.2,
        );
        if (thrown && down < 0.66) {
          // over the hip: heels over head, then flat on the back
          const u = down / 0.66;
          pose.flying(tmp, 0.5);
          tmp[R.hipY] = HIP_Y + 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.15)) - 0.7 * u * u;
          tmp[R.spin] = 4.71 * pose.ease(u);
          mix(now, tmp, pose.ease(down / 0.12), now);
        } else {
          pose.falling(tmp, thrown ? down + 0.1 : down, seed, t);
          if (thrown) {
            const k = pose.ease((down - 0.66) / 0.14);
            pose.flying(old, 0.5);
            old[R.hipY] = 0.14;
            old[R.spin] = 4.71 - Math.PI * 2;
            mix(old, tmp, k, now);
          } else mix(now, tmp, pose.ease(down / 0.16), now);
        }
        free = 1;
      }
      const rise = rises.find((q) => q[1] === i && t >= q[0] && t < q[0] + RISE_S);
      if (rise) {
        pose.falling(tmp, 3, seed, t);
        pose.guard(up, t, seed);
        const u = (t - rise[0]) / RISE_S;
        pose.rising(now, u, tmp, up, old);
        free = u < 0.7 ? 1 : 0;
      }

      // ---- the feet
      const { wide, high } = sizes[i]!;
      const [c, si] = [Math.cos(h), Math.sin(h)];
      const under = ground(x, z);
      const lift = extra[i]![f]!;
      const flat = what === ACT.ride || what === ACT.jump || what === ACT.drop || lift < 0;
      const own: Ahead = (sec, right) => {
        const k = Math.min(n - 1, f + Math.round(sec * HZ));
        const a = at[k * 4 + 3]!;
        const j = right ? R.footR : R.footL;
        const [fx, fz] = [now[j]! * wide, now[j + 2]! * wide];
        return [
          at[k * 4]! + fx * Math.cos(a) - fz * Math.sin(a),
          at[k * 4 + 1]! + fx * Math.sin(a) + fz * Math.cos(a),
        ];
      };
      const slope = v > 0.3 ? (extra[i]![g1]! - extra[i]![g0]!) / ((g1 - g0) * DT) / v : 0;
      const [dx, dz] = v > 0.05 ? [vx / v, vz / v] : [0, 0];
      if (free || f === 0) {
        for (const right of [false, true]) {
          const [fx, fz] = own(0, right);
          place(feet[right ? 1 : 0], fx, fz);
          base[right ? 1 : 0] = lift;
        }
      } else {
        for (const right of [false, true]) {
          const q = feet[right ? 1 : 0];
          const before = q.of;
          step(q, feet[right ? 0 : 1], right, DT, v, dx, dz, own, (hx, hz) => tread(ground, hx, hz, dx, dz));
          if (before === 0 && q.of > 0) {
            // (on stairs a foot comes down on a step)
            const to = lift + slope * (Math.hypot(q.x1 - x, q.z1 - z) + v * q.of);
            base[right ? 1 : 0] = Math.abs(slope) > 0.2 ? Math.ceil(to / RISER - 0.35) * RISER : to;
          } else if (Math.abs(slope) < 0.02) base[right ? 1 : 0]! += (lift - base[right ? 1 : 0]!) * 0.3;
        }
      }
      // the body stands as high as the ground is on the whole, not as each step of it
      const up0 = aloft(ways[i]!, t, ground, rail);
      let y = Number.isNaN(up0) ? under + lift : up0;
      if (!flat) {
        const [a, b] = [0, 1].map((k) => ground(feet[k]!.x, feet[k]!.z) + base[k]!) as [number, number];
        const mean = Math.abs(slope) > 0.2 ? lift + under : (a + b) / 2;
        y = f && !was ? at[o - 2]! + (mean - at[o - 2]!) * 0.35 : mean;
        was = 0;
      } else was = 1;
      at[o + 2] = y;
      const walk = v > 0.4 ? clamp(v / 1.1) : 0;
      let plants = 0;
      for (const right of [false, true]) {
        const q = feet[right ? 1 : 0];
        const j = right ? R.footR : R.footL;
        const toeAt = right ? R.toeR : R.toeL;
        if (free) {
          // lying, sitting: the pose has the feet; on a slope they follow it
          if (!flat) now[j + 1] = now[j + 1]! + (ground(q.x, q.z) + lift - y) / high;
          else if (what === ACT.ride && rail) now[j + 1] = now[j + 1]! + (rail(q.x, q.z) - rail(x, z)) / high;
          continue;
        }
        const [wx, wz] = [q.x - x, q.z - z];
        now[j] = (wx * c + wz * si) / wide;
        now[j + 2] = clamp((-wx * si + wz * c) / wide, -0.6, 0.6);
        const lifted = now[j + 1]!;
        now[j + 1] = (under1(q, ground) + base[right ? 1 : 0]! + q.up - y) / high + lifted;
        now[toeAt] = now[toeAt]! + q.toe;
        if (q.of === 0) plants |= right ? 2 : 1;
      }
      stands[i]![f] = free && what !== ACT.fall ? 0 : plants;
      if (!free) lower(now);
      if (walk && !free && !hold) {
        // the arms go against the legs
        const sw = clamp((now[R.footR]! - now[R.footL]!) / 0.62, -1.2, 1.2) * walk;
        const run = clamp((v - 1.9) / 1.3);
        const far = 0.17 + 0.09 * run;
        // (an arm with a bag hangs, and swings little)
        const [fl, fr] = [bag === 'left' ? 0.25 * far : far, bag === 'right' ? 0.25 * far : far];
        now[R.handL] = now[R.handL]! + fl * sw;
        now[R.handR] = now[R.handR]! - fr * sw;
        now[R.handL + 1] = now[R.handL + 1]! + 0.12 * run * sw * (bag ? 0.25 : 1);
        now[R.handR + 1] = now[R.handR + 1]! - 0.12 * run * sw * (bag ? 0.25 : 1);
        now[R.twist] = now[R.twist]! + 0.11 * sw;
      }
      if (what !== ACT.aim && !((what === ACT.duck || what === ACT.skid) && armed))
        now[R.aimUp] = now[R.aimUp]! - (hold ? 0 : 0.7);
      carryHands(now);
      rig[i]!.set(now, f * RIG);
    }
  });

  // ---- fists, feet and barrels on their marks
  const blows = parts.map((q) => land(q, root, rig, sizes, n, stands));
  const fired = shots.map((s) => ({ t: s[0], from: s[1], to: s[2], what: s[6], muzzle: [0, 0, 0] as V3, hit: [0, 0, 0] as V3 })); // prettier-ignore
  acts.forEach((_, i) => {
    for (let f = 0; f < n; f++) {
      const t = f * DT;
      const r = rig[i]!.subarray(f * RIG, f * RIG + RIG);
      const s = act[i]![f] === ACT.aim ? shotOf(shots, i, t) : null;
      if (s) aimAt(r, i, f, s, shots, root, rig, sizes);
      if (act[i]![f] === ACT.skid) overShoulder(r, i, f, shots, root, rig, sizes);
      if (stands[i]![f]) lower(r);
      const two = (acts[i]!.items ?? []).find((q) => HELD[q[2]]?.left && t >= q[0] && t < q[1]);
      if (two && act[i]![f] !== ACT.fall) both(r, HELD[two[2]]!.left!);
      within(r);
      fired.forEach((q) => {
        if (q.from !== i || Math.round(q.t * HZ) !== f) return;
        const [e, a] = [r[R.aimUp]!, r[R.aimTo]!];
        const d: V3 = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
        toWorld(root[i]!, f, sizes[i]!, [r[R.handR]! + d[0] * MUZZLE.ahead, r[R.handR + 1]! + d[1] * MUZZLE.ahead + MUZZLE.over, r[R.handR + 2]! + d[2] * MUZZLE.ahead], q.muzzle); // prettier-ignore
        const row = shots.find((k) => k[0] === q.t && k[1] === i)!;
        target(row, f, root, rig, sizes, q.hit);
      });
    }
  });
  return { n, root, rig, stands, shots: fired, blows };
}

export interface Seen {
  x: number;
  y: number;
  z: number;
  h: number;
}
/** How player i is after `t` seconds of action. */
export function sample(b: Baked, i: number, t: number, out: Seen, r: Rig): Seen {
  const u = clamp(t * HZ, 0, b.n - 1.001);
  const f = Math.floor(u);
  const k = u - f;
  const at = b.root[i]!;
  const o = f * 4;
  out.x = at[o]! + (at[o + 4]! - at[o]!) * k;
  out.z = at[o + 1]! + (at[o + 5]! - at[o + 1]!) * k;
  out.y = at[o + 2]! + (at[o + 6]! - at[o + 2]!) * k;
  out.h = at[o + 3]! + wrap(at[o + 7]! - at[o + 3]!) * k;
  const g = b.rig[i]!;
  // (a body thrown over has gone once round when it lands)
  const jump = Math.abs(g[(f + 1) * RIG + R.spin]! - g[f * RIG + R.spin]!) > 3;
  for (let j = 0; j < RIG; j++)
    r[j] = jump ? g[f * RIG + j]! : g[f * RIG + j]! + (g[(f + 1) * RIG + j]! - g[f * RIG + j]!) * k;
  return out;
}

export { HZ } from './scene';
export { aloft } from './ways';
export type { Baked, Blow, FightRow, Ground, Play, Player, Shot, ShotRow, Size } from './scene';
