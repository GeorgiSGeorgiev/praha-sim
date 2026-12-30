// How detailed each tree is drawn. Every tree has a place on one scale, 0 the full model … 3 the picture on a card,
// which it keeps while the camera turns or a tree leaves the picture: only the way from the camera to the tree (and
// the zoom) moves it, up and down at clearly different distances, one step after the other. Between two whole steps
// it is on its way: sprays grow into those of the next model or shrink away (tree-look.ts), over a time, not over a
// distance, so no tree ever stands half changed. (User 2026-12-30: trees changed while the camera turned: their
// models were made apart from each other, and the change hung on the distance itself, with no room to and fro.)
import * as THREE from 'three';

/** A tree goes to the next simpler model beyond `out`, and back nearer than `into` (m, for a tree 16 m high). */
export const TREE_STEPS = [
  { into: 80, out: 102 },
  { into: 132, out: 167 },
  { into: 230, out: 290 },
] as const;
/** A tree half as high is half as large in the picture; but none changes sooner or later than this (shares). */
const SIZE = [0.6, 1.12] as const;
/** Each tree has its own distance, so that no line of changing trees moves through a wood (share, up or down). */
const OWN = 0.08;
/** No tree further off than this is anything but a card, unless it is still on its way (m). */
export const TREE_REACH = TREE_STEPS[2].out * SIZE[1] * (1 + OWN);
/** Simpler only after it has been far enough away for so long (s): zooming in and out again changes nothing. */
export const HOLD_S = 2.5;
/** One step takes so long (s); less if the camera comes so fast that it would be seen before the end. */
export const STEP_S = 1.2;
const LEAST_S = 0.12;
/** The view jumped if a tree's distance changed by more than this share between two pictures: no blending then. */
const JUMP = 0.35;

/** The scale rides in the tree's flag number, over the flags themselves: flags + 128 · LEVEL_PARTS · level. */
export const LEVEL_PARTS = 84;
export const LEVEL_AT = 128;
const packed = (flags: number, level: number): number => flags + LEVEL_AT * Math.round(level * LEVEL_PARTS);
export const levelOf = (g: number): number => Math.floor(g / LEVEL_AT) / LEVEL_PARTS;

/** The model a tree wants at distance `d`, coming from `now` (whole steps); `own`: its own share of the distances. */
export function wantedLevel(now: number, d: number, own: number): number {
  let k = now;
  while (k < 3 && d > TREE_STEPS[k]!.out * own) k++;
  while (k > 0 && d < TREE_STEPS[k - 1]!.into * own) k--;
  return k;
}
/** … and that share, by its height (m) and its own seeded number (0 – 1). */
export const ownShare = (high: number, seed: number): number =>
  Math.min(SIZE[1], Math.max(SIZE[0], high / 16)) * (1 - OWN + 2 * OWN * seed);

interface Square {
  from: number;
  to: number;
  ball: THREE.Sphere;
  /** Trees of each of the three models, on their way or not. */
  readonly drawn: [number, number, number];
  /** Any that is no card, or about to be none. */
  lively: boolean;
  /** Goes up when a tree moved on the scale. */
  version: number;
}

/** The trees of a tile on the scale. The numbers live in the trees' colours, which all their models read. */
export class TreeLevels {
  readonly squares: Square[] = [];
  /** First and last tree that moved since the cards were last handed on; none: Infinity. */
  dirtyFrom = Infinity;
  dirtyTo = -1;
  /** Goes up while trees change that cast other shadows as they do (step 1 to 2). */
  shadowVersion = 0;
  /** Changes of model so far (whole steps begun), for the tests. */
  changes = 0;
  readonly level: Float32Array;
  /** Where a tree on its way goes to (whole). */
  private readonly to: Uint8Array;
  private readonly flags: Float32Array;
  private readonly own: Float32Array;
  /** For how long it has been far enough away for a simpler model (s). */
  private readonly far: Float32Array;
  private readonly ball: THREE.Sphere;
  private fresh = true;
  private lively = false;
  /** The camera's speed (m/s), forgotten slowly: what began in a fast zoom also ends fast. */
  private speed = 0;
  private atX = NaN;
  private atY = 0;
  private atZ = 0;

  constructor(
    private readonly matrices: Float32Array,
    private readonly colors: Float32Array,
    count: number,
    starts: readonly number[],
    ballOf: (from: number, to: number) => THREE.Sphere,
  ) {
    this.level = new Float32Array(count).fill(3);
    this.to = new Uint8Array(count).fill(3);
    this.far = new Float32Array(count);
    this.flags = new Float32Array(count);
    this.own = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.flags[i] = colors[i * 3 + 1]! % LEVEL_AT;
      colors[i * 3 + 1] = packed(this.flags[i]!, 3);
      this.own[i] = ownShare(matrices[i * 16 + 5]!, (colors[i * 3 + 2]! * 7.31) % 1);
    }
    for (let k = 0; k + 1 < starts.length; k++) {
      const [from, to] = [starts[k]!, starts[k + 1]!];
      this.squares.push({ from, to, ball: ballOf(from, to), drawn: [0, 0, 0], lively: false, version: 0 });
    }
    this.ball = ballOf(0, count);
  }

  /** The same trees as `was` (the tile made anew): they go on where they were. */
  adopt(was: TreeLevels): void {
    if (was.level.length !== this.level.length || was.fresh) return;
    this.level.set(was.level);
    this.to.set(was.to);
    this.far.set(was.far);
    this.fresh = false;
    for (let i = 0; i < this.level.length; i++)
      this.colors[i * 3 + 1] = packed(this.flags[i]!, this.level[i]!);
    for (const s of this.squares) this.count(s);
    this.lively = this.squares.some((s) => s.lively);
  }

  /**
   * One picture later: `dt` s, camera in tile coordinates. `zoom`: how much smaller things look than at the usual
   * opening of the camera (distances are multiplied by it).
   */
  update(x: number, y: number, z: number, dt: number, zoom = 1): void {
    const gone = Math.hypot(x - this.atX, y - this.atY, z - this.atZ) * zoom;
    if (dt > 0 && gone >= 0) this.speed = Math.max(gone / dt, this.speed * Math.exp(-2 * dt));
    const still = gone < 0.01 && !this.lively;
    if (still) return;
    this.atX = x;
    this.atY = y;
    this.atZ = z;
    const near = (b: THREE.Sphere): boolean =>
      (Math.hypot(b.center.x - x, b.center.y - y, b.center.z - z) - b.radius) * zoom < TREE_REACH;
    if (!this.lively && !near(this.ball)) {
      this.fresh = false;
      return;
    }
    this.lively = false;
    for (const s of this.squares) {
      if (!s.lively && !near(s.ball)) continue;
      this.square(s, x, y, z, dt, zoom, gone);
      this.lively ||= s.lively;
    }
    this.fresh = false;
  }

  private square(s: Square, x: number, y: number, z: number, dt: number, zoom: number, gone: number): void {
    const { matrices, level, to, far, own } = this;
    let moved = false;
    for (let i = s.from; i < s.to; i++) {
      const o = i * 16;
      const d = Math.sqrt((matrices[o + 12]! - x) ** 2 + (matrices[o + 13]! - y) ** 2 + (matrices[o + 14]! - z) ** 2) * zoom; // prettier-ignore
      const was = level[i]!;
      let now = was;
      if (this.fresh || Number.isNaN(gone) || gone > JUMP * d) {
        // (the whole picture is another one: nothing to blend with)
        now = to[i] = wantedLevel(to[i]!, d, own[i]!);
        far[i] = 0;
      } else {
        if (now === to[i]) {
          const want = wantedLevel(now, d, own[i]!);
          if (want > now) {
            far[i] = far[i]! + dt;
            if (far[i]! >= HOLD_S) to[i] = now + 1;
          } else {
            far[i] = 0;
            if (want < now) to[i] = now - 1;
          }
          if (to[i] !== now) this.changes++;
        }
        const goal = to[i]!;
        if (goal !== now) {
          // done before the tree is a third larger or smaller than at the start
          const time = Math.min(STEP_S, Math.max(LEAST_S, (0.3 * d) / Math.max(this.speed, 0.01)));
          // (several steps behind: each of them so much faster)
          const step = (dt / time) * Math.max(1, Math.abs(now - wantedLevel(goal, d, own[i]!)));
          now = goal > now ? Math.min(goal, now + step) : Math.max(goal, now - step);
        }
      }
      if (now === was) continue;
      level[i] = now;
      this.colors[i * 3 + 1] = packed(this.flags[i]!, now);
      if (Math.max(now, was) > 1 && Math.min(now, was) < 2) this.shadowVersion++;
      if (i < this.dirtyFrom) this.dirtyFrom = i;
      if (i > this.dirtyTo) this.dirtyTo = i;
      moved = true;
    }
    if (!moved) return;
    s.version++;
    this.count(s);
  }

  private count(s: Square): void {
    s.drawn.fill(0);
    for (let i = s.from; i < s.to; i++) if (this.level[i]! < 3) s.drawn[Math.floor(this.level[i]!)]!++;
    s.lively = s.drawn[0] + s.drawn[1] + s.drawn[2] > 0;
  }
}
