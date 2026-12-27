// The camera that goes with a person, a vehicle or an animal (M9 part 8). It is calm: where it looks and how it
// is turned are smoothed apart from each other, small turns and stops are ignored, a sharp corner becomes one
// wide swing with limits on its speed. It never enters a house: it looks a few seconds ahead along the way they
// will take and rises early where a house would stand between, so it does not have to jump. No three.js here.

/** What stands around: the height of the highest solid thing at (x, z), or the ground (m). */
export type RoofAt = (x: number, z: number) => number;

/** How a kind of thing is followed. */
export interface ChaseStyle {
  /** From it to the camera (m), and how high the camera stands over it (rad). */
  dist: number;
  pitch: number;
  /** The point looked at, over its feet or wheels (m). */
  high: number;
  /** The camera comes round behind it; else it keeps its direction. */
  turns: boolean;
}

/** Turning (rad/s, rad/s²), rising and sinking (rad/s, rad/s²). */
export const TURN = { v: 0.5, a: 0.55 } as const;
export const RISE = { v: 0.42, a: 0.6, down: 0.16 } as const;
const STEEPEST = 1.43;
/** Turns smaller than this (rad) are left alone until they add up; done when this near. */
const IGNORE = 0.24;
const DONE = 0.035;
/** Looks ahead in so many steps of so long (s). */
const AHEAD = 11;
const AHEAD_S = 0.5;
/** Air between the camera's line of sight and a roof or wall (m), and round the camera itself. */
const AIR_M = 1.1;
const ROUND: readonly (readonly [number, number])[] = [
  [0, 0],
  ...Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const),
];
const STEP_M = 1.4;
/** The plan keeps this much room to each side of the line of sight (m); the camera itself needs ROUND_M. */
const SIDES = [0, 1.5, -1.5] as const;
const ROUND_M = 0.5;
const WIDE_M = 0.9;
/** A wall pushes it aside by this much at most (m). */
const PUSH_M = 2.5;
const PUSH_W = 7;
/** Something over the followed one itself (a bridge, an arcade) hides it, the camera need not clear it (m). */
const OVER_M = 2.6;
/** One looks in under a roof this deep (an arcade); under a deeper one nobody is seen (a passage through a house). */
const COVER_M = 4.5;
/** Views from the side that are tried for somebody under a roof or close to a wall (rad), and what each radian of it costs. */
const LOOKS = [0, 0.25, -0.25, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1, Math.PI] as const;
const LOOK_COST = 0.22;
/** So much steeper than usual (rad) is worth a look from the side. */
const HEMMED = 0.35;
const ON_FOOT = 3;
/** Over a house it has to cross, it flies this high (m), rises (m/s, m/s²) and sinks (m/s) like this. */
const OVER_ROOF_M = 6;
const LIFT = { v: 8, a: 6, down: 2.5 } as const;
/** It comes to its place in about this long (s), longer from far away (s per m), but never longer than that. */
const COME_S = 2.6;
const COME_PER_M = 1 / 130;
const COME_MOST_S = 5;
/** Farther off than so many times its place, what stands on the line of sight does not matter yet. */
const FAR = 2.5;

const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Speed of a value on its way to a goal `d` away: limited, and it slows down in time. */
export function glide(v: number, d: number, dt: number, most: number, a: number): number {
  const want = Math.sign(d) * Math.min(most, (a / most) * Math.abs(d), Math.sqrt(a * Math.abs(d)));
  return v + clamp(want - v, -a * dt, a * dt);
}

/**
 * The least height over (x, y, z) (rad, from `least` on) from which a camera `dist` away in direction `h` behind
 * it sees it past the roofs.
 */
export function pitchNeeded(
  roof: RoofAt,
  x: number,
  y: number,
  z: number,
  h: number,
  dist: number,
  least: number,
): number {
  const [c, s] = [Math.cos(h), Math.sin(h)];
  let need = Math.tan(least);
  for (const side of SIDES) {
    let covered = true;
    for (let d = STEP_M; d <= dist * Math.cos(Math.atan(need)) + 1.5; d += STEP_M) {
      const r = roof(x - c * d - s * side, z - s * d + c * side);
      // (and beside a wall the line along it stays free)
      if (covered && d < COVER_M && r > y + OVER_M) continue;
      covered = false;
      const t = (r + AIR_M - y) / d;
      if (t > need) need = t;
    }
  }
  return Math.min(STEEPEST, Math.atan(need));
}

/** Critically damped: p[i] goes to `to` with its speed p[i + 1], whatever the length of the frame. */
function spring(p: number[], i: number, to: number, dt: number): void {
  const d = p[i]! - to;
  const e = Math.exp(-PUSH_W * dt);
  const t = (p[i + 1]! + PUSH_W * d) * dt;
  p[i] = to + (d + t) * e;
  p[i + 1] = (p[i + 1]! - PUSH_W * t) * e;
}

/** The lowest height (m) for a camera at (x, z): over the roofs and walls right beside it. */
export function clearOf(roof: RoofAt, x: number, z: number, air: number, r = ROUND_M): number {
  let y = -Infinity;
  for (const [dx, dz] of ROUND) y = Math.max(y, roof(x + dx * r, z + dz * r) + air);
  return y;
}

const clearWide = (roof: RoofAt, x: number, z: number): number => clearOf(roof, x, z, 0.5, WIDE_M);

/** The followed one now: its place, and points of the way ahead (x, y, z …) with its speed along it (m/s). */
export interface Followed {
  x: number;
  y: number;
  z: number;
  /** The way ahead, from it on; empty: not known. */
  way: ArrayLike<number>;
}

export interface ChaseStart {
  /** The camera now, and the point it looks at. */
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
}

export class Chase {
  /** The camera, and the point it looks at. */
  readonly pos: [number, number, number] = [0, 0, 0];
  readonly at: [number, number, number] = [0, 0, 0];
  /** Its direction (rad, from the camera to the point), and how fast it turns; the same for its height. */
  heading: number;
  turning = 0;
  pitch: number;
  rising = 0;
  private dist: number;
  private readonly q: [number, number, number];
  private readonly v: [number, number, number] = [0, 0, 0];
  private readonly last: [number, number, number];
  /** Where the point looked at comes from, and how far it has come (0–1). */
  private readonly from: [number, number, number];
  private come = 0;
  private readonly comeS: number;
  /** How much farther off than its place it began (m). */
  private readonly fromDist: number;
  private goal: number;
  private swings = false;
  /** Metres and radians it is over its plan, for what the plan missed. */
  private lift = 0;
  private extra = 0;
  /** Planned height over the houses it has to cross (m): wanted, now, and its speed. */
  private wantUp = 0;
  private up = 0;
  private upping = 0;
  /** Looks from the side by this much (rad), at somebody under a roof; how long it is needed yet (s). */
  private side = 0;
  private sideFor = 0;
  private readonly plan = new Float64Array(4 * (AHEAD + 1));
  /** Pushed aside by (x, its speed, z, its speed). */
  private readonly push: [number, number, number, number] = [0, 0, 0, 0];
  private readonly out: [number, number] = [0, 0];
  private wide: number;
  private readonly p: [number, number, number] = [0, 0, 0];
  private wait = 0;
  private need = 0;
  /** Their usual speed (m/s): one who stands will walk on, and the camera is ready for it. */
  private pace = 0;

  constructor(
    readonly style: ChaseStyle,
    f: Followed,
    c: ChaseStart,
    /** Reduced motion: it stands high above and never turns. */
    private readonly calm = false,
  ) {
    this.q = [f.x, f.y + style.high, f.z];
    this.last = [f.x, f.y, f.z];
    this.from = [c.tx - this.q[0], c.ty - this.q[1], c.tz - this.q[2]];
    const [dx, dy, dz] = [c.tx - c.x, c.ty - c.y, c.tz - c.z];
    this.dist = Math.max(1, Math.hypot(dx, dy, dz));
    this.heading = this.goal = Math.atan2(dz, dx);
    this.pitch = clamp(Math.asin(clamp(-dy / this.dist, -1, 1)), 0.02, STEEPEST);
    this.wide = 1;
    this.fromDist = this.dist - this.away;
    this.comeS = Math.min(COME_MOST_S, COME_S + Math.hypot(...this.from) * COME_PER_M);
    if (calm) {
      this.come = 1;
      this.pitch = 1.2;
      this.dist = this.away;
    }
  }

  /** How fast the point looked at moves (m/s). */
  get speed(): readonly [number, number, number] {
    return this.v;
  }

  /** How far off it stays (m). */
  get away(): number {
    return this.style.dist * this.wide * (this.calm ? 3 : 1);
  }

  /** Nearer or farther by hand (the wheel). */
  zoom(k: number): void {
    this.wide = clamp(this.wide * k, 0.6, 4);
  }

  /** Has it come to its place? */
  get there(): boolean {
    return this.come >= 1;
  }

  /** The point `m` metres along the way ahead (or straight on). */
  private along(f: Followed, m: number): [number, number, number] {
    const { way } = f;
    const p = this.p;
    [p[0], p[1], p[2]] = [f.x, f.y, f.z];
    let left = m;
    for (let i = 0; i + 2 < way.length && left > 0; i += 3) {
      const [dx, dz] = [way[i]! - p[0], way[i + 2]! - p[2]];
      const l = Math.hypot(dx, dz);
      const t = l > left ? left / l : 1;
      p[0] += dx * t;
      p[2] += dz * t;
      left -= l;
    }
    if (left > 0 && !way.length) {
      const v = Math.hypot(this.v[0], this.v[2]);
      if (v > 0.3) {
        p[0] += (this.v[0] / v) * left;
        p[2] += (this.v[2] / v) * left;
      }
    }
    return p;
  }

  step(dt: number, f: Followed, roof: RoofAt): void {
    const { q, v, last, style } = this;
    if (dt <= 0) return;
    // the point looked at: its own smoothed speed, so it neither lags behind nor copies each stop and side step
    const k = Math.min(1, dt / 0.55);
    const now = [f.x, f.y, f.z] as const;
    for (let i = 0; i < 3; i++) {
      const u = (now[i]! - last[i]!) / dt;
      // (a jump of the simulation is no speed)
      v[i]! += ((Math.abs(u) > 60 ? v[i]! : u) - v[i]!) * k;
      last[i] = now[i]!;
      q[i]! += v[i]! * dt + (now[i]! + (i === 1 ? style.high : 0) - q[i]!) * Math.min(1, dt * 1.6);
    }
    const speed = Math.hypot(v[0], v[2]);
    this.pace = Math.max(speed, this.pace * Math.exp(-dt / 90));
    if (!this.calm) this.turn(dt, f, speed, roof);
    this.come = Math.min(1, this.come + dt / this.comeS);
    const near = 1 - this.come * this.come * this.come * (this.come * (6 * this.come - 15) + 10);
    // (both come in together: a low camera would have to climb over every roof on the way)
    if (this.there) this.dist += (this.away - this.dist) * Math.min(1, dt * 1.9);
    else this.dist = this.away + this.fromDist * near;
    const { at, pos, from } = this;
    for (let i = 0; i < 3; i++) at[i] = q[i]! + from[i]! * near;
    // whatever the plan missed: it glides over that too, and never goes through
    // (from far off nobody is made out yet, and hundreds of roofs lie on the line: it only has to stay over those below)
    const miss = this.calm || this.dist > this.away * FAR ? 0 : pitchNeeded(roof, at[0], at[1], at[2], this.heading, this.dist, this.pitch) - this.pitch; // prettier-ignore
    this.extra += (miss - this.extra) * Math.min(1, dt * (miss > this.extra ? 5 : 0.8));
    const pitch = Math.min(STEEPEST, this.pitch + this.extra);
    const flat = this.dist * Math.cos(pitch);
    pos[0] = at[0] - flat * Math.cos(this.heading);
    pos[2] = at[2] - flat * Math.sin(this.heading);
    const rise = this.calm ? 0 : this.wantUp - this.up;
    this.upping = glide(
      this.upping,
      Math.abs(rise) < 0.02 ? 0 : rise,
      dt,
      rise > 0 ? LIFT.v : LIFT.down,
      LIFT.a,
    );
    this.up = Math.max(0, this.up + this.upping * dt);
    const y = at[1] + this.dist * Math.sin(pitch) + this.up;
    // a wall it brushes pushes it aside, softly; if that is not enough, up
    const [px, pz] = this.aside(roof, pos[0], pos[2], y);
    const push = this.push;
    spring(push, 0, px, dt);
    spring(push, 2, pz, dt);
    pos[0] += push[0];
    pos[2] += push[2];
    const over = Math.max(0, clearOf(roof, pos[0], pos[2], 0.4) - y);
    this.lift = Math.max(over, this.lift * Math.exp(-0.8 * dt));
    pos[1] = y + this.lift;
  }

  /** The smallest step aside from (x, z) to where height y is free of walls; none if there is none near. */
  private aside(roof: RoofAt, x: number, z: number, y: number): readonly [number, number] {
    const o = this.out;
    o[0] = o[1] = 0;
    if (this.calm || clearWide(roof, x, z) <= y) return o;
    for (let r = 0.25; r <= PUSH_M; r += 0.25)
      for (let k = 0; k < 16; k++) {
        const [dx, dz] = [r * Math.cos((k * Math.PI) / 8), r * Math.sin((k * Math.PI) / 8)];
        if (clearWide(roof, x + dx, z + dz) > y) continue;
        [o[0], o[1]] = [dx, dz];
        return o;
      }
    return o;
  }

  /** Comes round behind the followed one, and rises where a house would be in between. */
  private turn(dt: number, f: Followed, speed: number, roof: RoofAt): void {
    const { style } = this;
    const reach = Math.max(style.dist * 0.9, speed * 2.4);
    if (style.turns && (speed > 0.35 || !this.there)) {
      const p = this.along(f, reach);
      const [dx, dz] = [p[0] - this.q[0], p[2] - this.q[2]];
      if (Math.hypot(dx, dz) > reach * 0.35) {
        const to = wrap(Math.atan2(dz, dx) + this.side);
        const off = Math.abs(wrap(to - this.heading));
        if (off > IGNORE) this.swings = true;
        if (this.swings) this.goal = to;
        if (off < DONE) this.swings = false;
      }
    }
    // (what has to be seen of the houses changes slowly: ten looks a second are enough)
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.1;
      if (style.turns) this.under(f, this.pace, reach, roof);
      let need = style.pitch;
      // the swing to come, played through: where it will be, facing where, and what stands in between
      let [h, w] = [this.heading, this.turning];
      for (let k = 0; k <= AHEAD; k++) {
        const m = this.pace * k * AHEAD_S;
        const [x, y, z] = this.along(f, m);
        const eye = k ? y + style.high : this.q[1];
        need = Math.max(need, pitchNeeded(roof, x, eye, z, h, this.away, style.pitch));
        this.plan.set([x, eye, z, h], 4 * k);
        const p = this.along(f, m + reach);
        let to = wrap(this.goal - h);
        if (style.turns && Math.hypot(p[0] - x, p[2] - z) > reach * 0.35) {
          const off = wrap(Math.atan2(p[2] - z, p[0] - x) + this.side - h);
          if (this.swings || Math.abs(off) > IGNORE) to = off;
        }
        w = glide(w, to, AHEAD_S, TURN.v, TURN.a);
        h += w * AHEAD_S;
      }
      this.need = need;
      this.wantUp = this.over(roof, need);
      if (!style.turns) this.elsewhere(roof);
    }
    // it swings no further than it can see from its height now: up first, then round
    let to = wrap(this.goal - this.heading);
    const lead = Math.sign(to) * Math.min(Math.abs(to), 0.12 + Math.abs(this.turning) * 0.6);
    if (this.there && Math.abs(to) > DONE && this.need > this.pitch + 0.1) {
      const [x, y, z] = this.q;
      if (pitchNeeded(roof, x, y, z, this.heading + lead, this.away, this.style.pitch) > this.pitch + this.extra + 0.05) to = 0; // prettier-ignore
    }
    this.turning = glide(this.turning, to, dt, TURN.v, TURN.a);
    this.heading = wrap(this.heading + this.turning * dt);
    const up = this.need - this.pitch;
    this.rising = glide(this.rising, Math.abs(up) < 0.01 ? 0 : up, dt, up > 0 ? RISE.v : RISE.down, RISE.a);
    this.pitch = clamp(this.pitch + this.rising * dt, 0.02, STEEPEST);
  }

  /** Somebody under a roof or close to a wall now or soon: from the side one sees best from, as long as it lasts. */
  private under(f: Followed, speed: number, reach: number, roof: RoofAt): void {
    const { q, style } = this;
    this.sideFor -= 0.1;
    const now = [q[0], q[1], q[2]] as const;
    const soon = [...this.along(f, speed * 2.5)] as [number, number, number];
    soon[1] += style.high;
    const far = this.along(f, speed * 2.5 + reach);
    const on = Math.hypot(far[0] - soon[0], far[2] - soon[2]) > reach * 0.35;
    const h = on ? Math.atan2(far[2] - soon[2], far[0] - soon[0]) : wrap(this.goal - this.side);
    const hidden = (p: readonly [number, number, number]): boolean =>
      roof(p[0], p[2]) > p[1] + OVER_M ||
      // (who goes on foot goes along the walls; what drives has the middle of the street)
      (speed < ON_FOOT &&
        pitchNeeded(roof, p[0], p[1], p[2], h, this.away, style.pitch) > style.pitch + HEMMED);
    if (hidden(now) || hidden(soon)) {
      let least = Infinity;
      let best = 0;
      for (const o of LOOKS) {
        let c = Math.abs(o) * LOOK_COST - (o === this.side ? 0.3 : 0);
        for (const p of [now, soon])
          c += 0.5 * pitchNeeded(roof, p[0], p[1], p[2], h + o, this.away, style.pitch);
        if (c < least) [least, best] = [c, o];
      }
      if (best !== this.side) this.swings = true;
      this.side = best;
      this.sideFor = 2;
    } else if (this.sideFor <= 0 && this.side) {
      this.side = 0;
      this.swings = true;
    }
  }

  /** How much higher than planned it has to be to come over the houses under it in the next seconds. */
  private over(roof: RoofAt, need: number): number {
    const { plan } = this;
    let up = 0;
    // (as it stands now, and as it will)
    for (const p of [this.pitch + this.extra, Math.max(need, this.pitch)]) {
      const [flat, high] = [this.away * Math.cos(p), this.away * Math.sin(p)];
      for (let i = 0; i < plan.length; i += 4) {
        const x = plan[i]! - flat * Math.cos(plan[i + 3]!);
        const z = plan[i + 2]! - flat * Math.sin(plan[i + 3]!);
        const y = plan[i + 1]! + high;
        // (a wall it only brushes pushes it aside)
        if (roof(x, z) + 0.4 > y) up = Math.max(up, clearOf(roof, x, z, OVER_ROOF_M) - y);
      }
    }
    return up;
  }

  /** An animal between houses: from the side with the best view, and it stays there. */
  private elsewhere(roof: RoofAt): void {
    if (this.need < 1 || Math.abs(this.turning) > 0.01) return;
    // (under the eaves of a narrow lane every better side is worth it)
    const [x, y, z] = this.q;
    let best = this.need - (roof(x, z) > y + OVER_M ? 0.04 : 0.3);
    for (let k = 0; k < 8; k++) {
      const h = this.heading + (k * Math.PI) / 4;
      const n = pitchNeeded(roof, this.q[0], this.q[1], this.q[2], h, this.away, this.style.pitch);
      if (n < best) [best, this.goal] = [n, wrap(h)];
    }
  }
}
