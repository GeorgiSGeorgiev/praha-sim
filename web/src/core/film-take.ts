// How a film shoot goes on (user 2026-12-27): the director walks to the actors and tells them what to do, the slate
// falls, action, cut; everybody goes back to their marks, and once more. Some takes the director stops halfway, some
// are good and the crew claps. All of it follows from the seconds since the shoot began, so the drawing, the panel
// and a test read the same, and a pause stops it. No three.js, no DOM.

export const PHASE = { rehearse: -1, talk: 0, slate: 1, action: 2, cut: 3, reset: 4 } as const;
export type Phase = (typeof PHASE)[keyof typeof PHASE];

/** Before the first take they go through it once, slower than later. */
const REHEARSE = 0.75;

export const TALK_S = 15;
export const SLATE_S = 4.5;
export const CUT_S = 4;
/** Back to the marks: people at an easy walk, cars slowly (m/s). */
export const BACK_MPS = 1.6;
export const BACK_CAR_MPS = 3.2;
/** Share of the takes that are stopped early, and where at the earliest and latest. */
const STOPPED = 0.28;
const STOP_AT = [0.35, 0.75] as const;

/** seconds, x, z, the way they look (null: along the way), what they do (ACT), height (m, else 0). */
export type Step = [number, number, number, number | null, number, number?];
export interface FilmPath {
  /** Which card (−1: nobody known: an extra, a double). */
  card: number;
  /** What they wear (render/street/film/dress.ts). */
  look: string;
  steps: Step[];
  /** They do not walk back to their mark: they are there again (out of the river, up on the ledge). */
  gone?: 1;
}

/** What someone does on a stretch or at a mark; drawn by render/street/film-acts.ts. */
export const ACT = {
  stand: 0,
  walk: 1,
  run: 2,
  aim: 3,
  fight: 4,
  fall: 5,
  hands: 6,
  sit: 7,
  dance: 8,
  look: 9,
  duck: 10,
  /** On something that slides; through the air to the next step; over a wall and down. */
  ride: 11,
  jump: 12,
  drop: 13,
  /** Pushed or sliding along: looks where the step says, not where it goes; half out of the door of a car. */
  skid: 14,
} as const;

export interface Take {
  /** Counted from 1. */
  n: number;
  phase: Phase;
  /** Seconds in the phase, and how long it lasts. */
  u: number;
  len: number;
  /** Seconds of action reached: what the actors show. */
  a: number;
  /** Seconds of action of this take; less than the scene when the director stopped it. */
  end: number;
  stopped: boolean;
  /** The last one of a good series: the crew claps. */
  good: boolean;
}

const hash = (i: number, k: number): number => {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** How long everybody needs to be back at their marks after `len` seconds of action. */
export const resetTime = (back: number): number => Math.max(9, back + 2.5);

/** The take that runs `t` seconds after the set stood; `len` the scene, `back` the way back (both s). */
export function takeAt(t: number, len: number, back: number, seed: number, out: Take): Take {
  const reset = resetTime(back);
  let left = Math.max(0, t);
  for (let n = 1; ; n++) {
    const stopped = n > 1 && hash(seed + n, 3) < STOPPED;
    const end = stopped ? len * (STOP_AT[0] + (STOP_AT[1] - STOP_AT[0]) * hash(seed + n, 4)) : len;
    const whole = TALK_S + SLATE_S + end + CUT_S + reset;
    if (left >= whole) {
      left -= whole;
      continue;
    }
    out.n = n;
    out.stopped = stopped;
    out.end = end;
    out.good = !stopped && hash(seed + n, 5) < 0.5;
    out.a = 0;
    const phases = [TALK_S, SLATE_S, end, CUT_S, reset];
    let k = 0;
    while (k < 4 && left >= phases[k]!) left -= phases[k++]!;
    out.phase = k as Phase;
    out.u = left;
    out.len = phases[k]!;
    if (k === PHASE.action) out.a = left;
    else if (k > PHASE.action) out.a = end;
    return out;
  }
}

/** The first take begins when the set stands (s). */
export const READY_S = 12;

interface Shoot {
  id: string;
  scene?: { len?: number; acts?: FilmPath[] };
}
/** How long the way back to the marks is (s). */
function wayBack(d: Shoot): number {
  let back = 0;
  for (const p of d.scene?.acts ?? []) if (!p.gone) back = Math.max(back, lengthOf(p.steps));
  return back / BACK_MPS;
}

/** When the director begins to explain the first take (s): the set stands, and they have gone through it once. */
export const firstTalk = (d: Shoot): number =>
  READY_S + (d.scene?.len ?? 20) / REHEARSE + resetTime(wayBack(d));

/** The take that runs `t` seconds after the shoot `d` was opened. */
export function shootAt(d: Shoot, t: number, out: Take): Take {
  let seed = 7;
  for (let i = 0; i < d.id.length; i++) seed = (seed * 31 + d.id.charCodeAt(i)) % 997;
  const first = firstTalk(d);
  const len = d.scene?.len ?? 20;
  takeAt(t - first, len, wayBack(d), seed, out);
  if (t < READY_S || t >= first) return out;
  out.phase = PHASE.rehearse;
  out.u = t - READY_S;
  out.len = first - READY_S;
  out.end = len;
  return out;
}

/** The moment the slate falls for the take that runs at `t`; before the first one: that of the first. */
export function takeStart(d: Shoot, t: number): number {
  const k = shootAt(d, t, newTake());
  if (k.phase === PHASE.rehearse || t < firstTalk(d)) return firstTalk(d) + TALK_S;
  const u = [0, TALK_S, TALK_S + SLATE_S, TALK_S + SLATE_S + k.end, TALK_S + SLATE_S + k.end + CUT_S];
  return t - k.u - u[k.phase]! + TALK_S;
}

export const newTake = (): Take => ({
  n: 1,
  phase: PHASE.talk,
  u: 0,
  len: 1,
  a: 0,
  end: 0,
  stopped: false,
  good: false,
});

export interface Spot {
  x: number;
  y: number;
  z: number;
  h: number;
  act: number;
  /** Seconds since this act began, metres gone so far on the whole way, m/s now. */
  since: number;
  way: number;
  speed: number;
}

const TURN_S = 0.3;
const mixAngle = (a: number, b: number, u: number): number =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * u;

/** The way they look while on stretch k (from step k to k + 1). */
function wayOf(p: readonly Step[], k: number): number {
  const i = Math.min(Math.max(k, 0), p.length - 1);
  const a = p[i]!;
  const b = p[i + 1];
  if (a[4] === ACT.skid && a[3] !== null) return a[3];
  if (b && Math.hypot(b[1] - a[1], b[2] - a[2]) > 0.05) return Math.atan2(b[2] - a[2], b[1] - a[1]);
  if (a[3] !== null) return a[3];
  return i > 0 ? wayOf(p, i - 1) : 0;
}

/** Where someone of the scene is after `a` seconds of action. */
export function spotAt(p: readonly Step[], a: number, out: Spot): Spot {
  let k = 0;
  let way = 0;
  while (k + 1 < p.length && p[k + 1]![0] <= a) {
    way += Math.hypot(p[k + 1]![1] - p[k]![1], p[k + 1]![2] - p[k]![2]);
    k++;
  }
  const s = p[k]!;
  const e = p[k + 1] ?? s;
  const span = e[0] - s[0];
  const u = span > 0 ? Math.min(1, Math.max(0, (a - s[0]) / span)) : 0;
  const d = Math.hypot(e[1] - s[1], e[2] - s[2]);
  out.x = s[1] + (e[1] - s[1]) * u;
  out.z = s[2] + (e[2] - s[2]) * u;
  out.y = (s[5] ?? 0) + ((e[5] ?? 0) - (s[5] ?? 0)) * u;
  out.way = way + d * u;
  out.speed = span > 0 ? d / span : 0;
  out.act = s[4];
  out.since = a - s[0];
  // turned round over the last and first moments of a stretch
  let h = wayOf(p, k);
  if (k > 0 && a - s[0] < TURN_S) h = mixAngle(wayOf(p, k - 1), h, 0.5 + (0.5 * (a - s[0])) / TURN_S);
  else if (p[k + 1] && e[0] - a < TURN_S) h = mixAngle(h, wayOf(p, k + 1), 0.5 - (0.5 * (e[0] - a)) / TURN_S);
  out.h = h;
  return out;
}

/** Metres of the whole way of a scene. */
export function lengthOf(p: readonly Step[]): number {
  let d = 0;
  for (let k = 0; k + 1 < p.length; k++) d += Math.hypot(p[k + 1]![1] - p[k]![1], p[k + 1]![2] - p[k]![2]);
  return d;
}

const CORNER_M = 0.5;
/** The way of the next stretch of any length before or after stretch k; null: none. */
function stretch(p: readonly Step[], k: number, dir: 1 | -1): number | null {
  for (let i = k + dir; i >= 0 && i + 1 < p.length; i += dir) {
    const [a, b] = [p[i]!, p[i + 1]!];
    if (Math.hypot(b[1] - a[1], b[2] - a[2]) > 0.05) return Math.atan2(b[2] - a[2], b[1] - a[1]);
  }
  return null;
}

/** `m` metres along the way, seen going back. */
export function backAt(p: readonly Step[], m: number, out: Spot): Spot {
  let left = Math.max(0, m);
  let k = 0;
  for (; k + 1 < p.length; k++) {
    const d = Math.hypot(p[k + 1]![1] - p[k]![1], p[k + 1]![2] - p[k]![2]);
    if (left <= d && d > 0.05) break;
    left -= d;
  }
  if (k + 1 >= p.length) {
    const e = p[p.length - 1]!;
    [out.x, out.z] = [e[1], e[2]];
    out.y = e[5] ?? 0;
    out.h = wayOf(p, p.length - 2) + Math.PI;
  } else {
    const [a, b] = [p[k]!, p[k + 1]!];
    const d = Math.hypot(b[1] - a[1], b[2] - a[2]);
    out.x = a[1] + ((b[1] - a[1]) * left) / d;
    out.z = a[2] + ((b[2] - a[2]) * left) / d;
    out.y = (a[5] ?? 0) + (((b[5] ?? 0) - (a[5] ?? 0)) * left) / d;
    out.h = Math.atan2(a[2] - b[2], a[1] - b[1]);
    // round a corner in a wide step
    const near = Math.min(CORNER_M, d / 2);
    const next = left < near ? stretch(p, k, -1) : d - left < near ? stretch(p, k, 1) : null;
    if (next !== null) {
      const u = 0.5 - (0.5 * Math.min(left, d - left)) / near;
      out.h = mixAngle(out.h, next + Math.PI, u);
    }
  }
  out.way = m;
  out.act = m > 0.02 ? ACT.walk : ACT.stand;
  out.speed = m > 0.02 ? BACK_MPS : 0;
  out.since = 0;
  return out;
}

/** Where someone is at this moment of the shoot: at their mark, in the scene, on the way back. */
export function inTake(p: readonly Step[], k: Take, back: number, out: Spot): Spot {
  if (k.phase === PHASE.rehearse) {
    const len = k.end / REHEARSE;
    if (k.u >= len) return goBack(p, k.u - len, k.end, back, out);
    // (only where they go and look: nobody falls, shoots or fights)
    spotAt(p, k.u * REHEARSE, out);
    out.speed *= REHEARSE;
    out.since /= REHEARSE;
    if (out.act === ACT.skid) out.act = ACT.sit;
    else if (out.speed > 0.05) out.act = out.speed > 2.2 ? ACT.run : ACT.walk;
    else if (out.act !== ACT.sit && out.act !== ACT.look) out.act = ACT.stand;
    return out;
  }
  if (k.phase <= PHASE.slate) {
    spotAt(p, 0, out);
    if (out.act !== ACT.sit) out.act = ACT.stand;
    return out;
  }
  if (k.phase === PHASE.action) return spotAt(p, k.a, out);
  if (k.phase !== PHASE.cut) return goBack(p, k.u, k.end, back, out);
  spotAt(p, k.end, out);
  // they get up, lower what they hold, stand about
  out.since = k.u;
  if (k.u > 1.2 && out.act !== ACT.sit) out.act = ACT.stand;
  out.speed = 0;
  if (out.act === ACT.run || out.act === ACT.walk) out.act = ACT.stand;
  return out;
}

/** `u` seconds on the way back to the mark, after the scene has gone on until `end`. */
function goBack(p: readonly Step[], u: number, end: number, back: number, out: Spot): Spot {
  spotAt(p, end, out);
  const from = out.way;
  const h = out.h;
  const m = from - Math.max(0, u - 0.6) * back;
  if (m > 0) {
    backAt(p, m, out);
    const turn = Math.min(1, u / 0.6);
    out.h = mixAngle(h, out.h, turn);
    if (u < 0.6) {
      out.act = ACT.stand;
      out.speed = 0;
    }
    return out;
  }
  // back at the mark, turned to it again
  const gone = Math.max(0, u - 0.6 - from / back);
  // (the way they came: that of the first stretch, backwards)
  if (from > 0.02) backAt(p, 0.01, out);
  const last = from > 0.02 ? out.h : h;
  spotAt(p, 0, out);
  out.h = mixAngle(last, out.h, Math.min(1, gone / 0.5));
  if (out.act !== ACT.sit) out.act = ACT.stand;
  out.speed = 0;
  return out;
}
