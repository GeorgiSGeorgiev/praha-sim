// Where everybody goes: the two of a fight kept at the distance of their blows, ways without jolts, flights.
import { ACT, type Step } from '../film-take';
import { clamp, type FightRow, type Ground, type Part, type Play } from './scene';

const G = 9.81;

/** The ways of the two in a fight: at each blow as far apart as it reaches, then as far back as it throws. */
export function fightWays(play: Play, parts: readonly Part[]): Step[][] {
  const ways = play.acts!.map((p) => p.steps.map((s) => [...s] as Step));
  for (let i = 0; i < ways.length; i++) {
    const mine = parts.filter((p) => p.a === i || p.b === i);
    if (!mine.length) continue;
    const [t0, t1] = [mine[0]!.t - mine[0]!.move.wind - 0.35, mine[mine.length - 1]!.t + 0.9];
    ways[i] = ways[i]!.filter((s) => s[0] <= t0 || s[0] >= t1 || s[4] === ACT.fight);
  }
  const last = (i: number, t: number): Step => {
    let out = ways[i]![0]!;
    for (const s of ways[i]!) if (s[0] <= t) out = s;
    return out;
  };
  const add = (i: number, t: number, x: number, z: number): void => {
    const w = ways[i]!;
    const p = last(i, t);
    let k = w.indexOf(p) + 1;
    const at = Math.max(t, p[0] + 0.02);
    // (whoever still walks up is there by then)
    while (k < w.length && w[k]![0] <= at) k++;
    w.splice(k, 0, [at, x, z, null, ACT.fight]);
  };
  for (const { a, b, t, move, reply } of parts) {
    const [A, B] = [last(a, t), last(b, t)];
    const far = Math.max(0.05, Math.hypot(B[1] - A[1], B[2] - A[2]));
    const [dx, dz] = [(B[1] - A[1]) / far, (B[2] - A[2]) / far];
    const gap = Math.abs(far - move.reach);
    const lead = 0.11 + Math.max(move.wind * 0.7, gap / 2.2);
    add(a, t - lead, A[1], A[2]);
    const [ax, az] = [B[1] - dx * move.reach, B[2] - dz * move.reach];
    add(a, t - 0.11, ax, az);
    add(a, t + 0.17, ax, az);
    if (reply === 'thrown') {
      const [c, s] = [Math.cos(2.2), Math.sin(2.2)];
      add(b, t, B[1], B[2]);
      add(b, t + 0.66, ax + (dx * c - dz * s) * 0.95, az + (dx * s + dz * c) * 0.95);
    } else {
      const go =
        reply === 'takes' || reply === 'drops' ? move.push : reply === 'blocks' ? move.push * 0.4 : 0.06;
      add(b, t + 0.1, B[1], B[2]);
      add(b, t + 0.42, B[1] + dx * go, B[2] + dz * go);
    }
  }
  return ways;
}

/** Height of somebody or something that slides on a rail or flies from one step to the next; NaN: on the ground. */
export function aloft(w: readonly Step[], t: number, ground: Ground, rail: Ground | null): number {
  let k = 0;
  while (k + 1 < w.length && w[k + 1]![0] <= t) k++;
  const [s, e] = [w[k]!, w[k + 1]];
  const top = (q: Step, on: boolean): number =>
    (on && rail ? rail(q[1], q[2]) : ground(q[1], q[2])) + (q[5] ?? 0);
  const u = e ? clamp((t - s[0]) / (e[0] - s[0])) : 0;
  if (s[4] === ACT.ride && rail) {
    const [x, z] = e ? [s[1] + (e[1] - s[1]) * u, s[2] + (e[2] - s[2]) * u] : [s[1], s[2]];
    return rail(x, z) + (s[5] ?? 0);
  }
  if (s[4] !== ACT.jump || !e) return NaN;
  const [y0, y1] = [top(s, k > 0 && w[k - 1]![4] === ACT.ride), top(e, false)];
  const T = e[0] - s[0];
  return y0 + (y1 - y0) * u + 0.5 * G * T * T * u * (1 - u);
}

/** Starts and stops are not at once: the way over a fifth of a second. */
export function soften(at: Float32Array, act: Uint8Array, n: number): void {
  const src = at.slice();
  const W = 3;
  for (let f = 0; f < n; f++) {
    let ok = true;
    let [x, z] = [0, 0];
    for (let k = -W; k <= W; k++) {
      const g = clamp(f + k, 0, n - 1);
      ok &&= act[g] !== ACT.ride && act[g] !== ACT.jump && act[g] !== ACT.drop;
      x += src[g * 4]!;
      z += src[g * 4 + 1]!;
    }
    if (!ok) continue;
    at[f * 4] = x / (2 * W + 1);
    at[f * 4 + 1] = z / (2 * W + 1);
  }
}

/** Seconds since somebody was knocked down; −1: up. */
export function downSince(i: number, t: number, parts: readonly Part[], rises: readonly FightRow[]): number {
  let since = -1;
  for (const p of parts) {
    if (p.b !== i || (p.reply !== 'drops' && p.reply !== 'thrown')) continue;
    const s = t - p.t - (p.reply === 'drops' ? 0.09 : 0);
    if (s < 0) continue;
    const up = rises.find((r) => r[1] === i && r[0] > p.t);
    if (!up || t < up[0]) since = s;
  }
  return since;
}
