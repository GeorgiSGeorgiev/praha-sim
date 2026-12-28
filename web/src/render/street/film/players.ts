// Those before the camera while it runs: their moves as worked out ahead (core/acting/bake.ts) on the ground as it lies
// here, what they have in the hand, their shots; and how they get up again after "cut".
import {
  aloft,
  bake,
  type Baked,
  type Ground,
  sample,
  type Seen,
  type Size,
} from '../../../core/acting/bake';
import { hangsFrom } from '../../../core/acting/held';
import { ease, rising, standing } from '../../../core/acting/poses';
import { mix, newRig, R, type Rig } from '../../../core/acting/rig';
import { faults } from '../../../core/acting/check';
import { ACT, type Spot, spotAt, type Step } from '../../../core/film-take';
import type { FilmScene } from '../../../core/street-events';
import type { Dress } from '../looks';
import type { Stage } from '../stage';
import type { Footing } from './footing';

/** Worked out again when the ground under them has moved so far (m). */
const MOVED_M = 0.02;
const LOOK_S = 1.2;
const RISE_S = 2.1;

export class Players {
  baked: Baked | null = null;
  readonly seen: Seen = { x: 0, y: 0, z: 0, h: 0 };
  private readonly rig: Rig = newRig();
  private readonly end: Rig = newRig();
  private readonly up: Rig = newRig();
  private readonly spare: Rig = newRig();
  private readonly marks: [number, number][] = [];
  private known: number[] = [];
  private asked = -9;
  private readonly held: string[] = [];
  private readonly armed: [number, number][];

  constructor(
    private readonly s: FilmScene,
    private readonly dress: readonly Dress[],
    /** What they wear once they have changed (`then` of the scene). */
    private readonly changed: readonly (Dress | null)[] = [],
  ) {
    for (const p of s.acts ?? [])
      for (const q of p.steps) if (this.marks.length < 60) this.marks.push([q[1], q[2]]);
    this.armed = (s.acts ?? []).map((p, i) => this.gunTime(p.steps, i));
  }

  /** From when to when somebody has the pistol in the hand: around all they aim. */
  private gunTime(steps: readonly Step[], i: number): [number, number] {
    let [from, to] = [Infinity, -1];
    // (who has it written down when they hold it)
    if (this.s.acts![i]!.items?.some((q) => q[2] === 'gun')) return [from, to];
    steps.forEach((s, k) => {
      if (s[4] !== ACT.aim) return;
      from = Math.min(from, s[0] - 0.35);
      to = Math.max(to, steps[k + 1]?.[0] ?? 1e3);
    });
    for (const q of this.s.shots ?? []) if (q[1] === i) from = Math.min(from, q[0] - 0.5);
    // (who goes down keeps it, who puts up the hands has let it go)
    const next = steps.find((s) => s[0] >= to);
    if (next && next[4] !== ACT.hands && next[4] !== ACT.stand) to = 1e3;
    return [from, to];
  }

  /** The scene for the ground as it is drawn now. */
  ready(S: Stage, F: Footing, t: number, y0: number): Baked {
    if (this.baked && Math.abs(t - this.asked) < LOOK_S) return this.baked;
    this.asked = t;
    const now = this.marks.map(([x, z]) => F.level(S, x, z, y0) - y0);
    if (this.baked && now.every((y, k) => Math.abs(y - this.known[k]!) < MOVED_M)) return this.baked;
    this.known = now;
    const sizes: Size[] = (this.sizes = this.dress.map((d, i) => ({
      ...S.kit.sizeOf(d, i + 11),
      hold: d.hold === 1 ? 1 : d.hold === 2 ? 2 : 0,
      bag: hangsFrom([...d.worn.map((w) => w[0]), ...(this.s.acts![i]!.items ?? []).map((q) => q[2])]),
    })));
    const [ground, rail] = heights(S, F, y0);
    return (this.baked = bake(this.s, sizes, ground, F.rails.length ? rail : null));
  }

  /** Player i after `a` seconds of action, `u` seconds after "cut" (−1: before it). */
  draw(S: Stage, i: number, a: number, u: number, hi: number, y0: number, time: number): Seen {
    const b = this.baked!;
    const p = sample(b, i, a, this.seen, this.rig);
    const r = u < 0 ? this.rig : this.after(u, time, i);
    const change = this.s.acts![i]!.then;
    const d = change && a >= change[0] ? this.changed[i] : null;
    S.kit.player(d ?? this.dress[i]!, p.x, p.y + y0, p.z, p.h, i + 11, hi, r, this.holds(i, a, u));
    return p;
  }

  /** On the ground they wait a moment and get up; the others let go of what they were doing. */
  private after(u: number, time: number, i: number): Rig {
    const { rig, end, up, spare } = this;
    standing(up, time, i * 1.7 + 0.6);
    // (hands of a rig that was worked out are already where they are)
    end.set(rig);
    if (rig[R.hipY]! < 0.3 && rig[R.lean]! < -0.6) {
      const k = (u - 0.5 - 0.35 * (i % 3)) / RISE_S;
      return k <= 0 ? rig : k >= 1 ? up : rising(rig, k, end, up, spare);
    }
    return mix(end, up, ease((u - 0.25 - 0.12 * (i % 3)) / 0.7), rig);
  }

  private holds(i: number, a: number, u: number): readonly string[] {
    this.held.length = 0;
    for (const [t0, t1, what] of this.s.acts![i]!.items ?? []) if (a >= t0 && a < t1) this.held.push(what);
    const [g0, g1] = this.armed[i]!;
    if (!this.held.length && a >= g0 && a < g1 && u < 2.6) this.held.push('gun');
    return this.held;
  }

  /** Soles that slide or hang, blows and shots that miss, in words. */
  faults(S: Stage, F: Footing, y0: number): string[] {
    if (!this.baked) return [];
    const [ground] = heights(S, F, y0);
    const acts = this.s.acts!;
    const what = (i: number, t: number): number => spotAt(acts[i]!.steps, t, this.spot).act;
    const own = acts.map(
      (p, i) => p.steps.length > 1 || (this.s.fights ?? []).some((f) => f[1] === i || f[2] === i),
    );
    return faults(this.baked, this.sizes, ground, what)
      .filter(
        (q) =>
          own[q.who] &&
          !(q.t >= (acts[q.who]!.inside?.[0] ?? 1e9) && q.t <= (acts[q.who]!.inside?.[1] ?? 0)) &&
          !(q.what === 'floats' && spotAt(acts[q.who]!.steps, q.t, this.spot).y > 0.3),
      )
      .map((q) => `${acts[q.who]!.look} ${q.who} ${q.what} ${q.m.toFixed(2)} m at ${q.t}`);
  }
  private readonly spot: Spot = { x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 };
  private sizes: Size[] = [];

  /** Did somebody lie on the ground when it was stopped at `a`? */
  down(a: number): number {
    const b = this.baked;
    if (!b) return -1;
    for (let i = 0; i < b.root.length; i++) {
      sample(b, i, a, this.seen, this.rig);
      if (this.rig[R.hipY]! < 0.3 && this.rig[R.lean]! < -0.6) return i;
    }
    return -1;
  }
}

/** The ground and the rail over the height of the set, for core/acting. */
export function heights(S: Stage, F: Footing, y0: number): [Ground, Ground] {
  return [
    (x, z) => F.level(S, x, z, y0) - y0,
    (x, z) => (F.rail(S, x, z, y0)?.y ?? F.level(S, x, z, y0)) - y0,
  ];
}
export { aloft };
