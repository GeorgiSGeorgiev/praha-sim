// The crew of a film set round the scene: the director who explains, starts and stops it, the one with the slate, who
// carries things, and who looks after those that fell.
import { PHASE, type Take } from '../../../core/film-take';
import type { Credit, FilmScene, StreetEventDef } from '../../../core/street-events';
import { STRIDE } from '../../agents/person-pose';
import { POSE } from '../../fx/crowd-props';
import { clamp01, hash } from '../../fx/crowd-util';
import { ACC_HAT } from '../../agents/person-shape';
import { crewman, type Dress, wear } from '../looks';
import { filmDress } from './dress';
import type { Mood } from './mood';

const CARRY_MPS = 1.15;
const REST_S = 7;
const LOOK_AFTER_MPS = 1.9;

/** What somebody on a set is there for. */
export type Part = 'actor' | 'crew' | 'director' | 'slate' | 'medic' | 'carrier' | 'extra';

export type PutOne = (
  w: Dress,
  x: number,
  z: number,
  h: number,
  seed: number,
  card: number,
  /** Where in a step (null: stands). */
  step: number | null,
  pose?: number,
  style?: number,
  part?: Part,
) => void;

/** The figure of the one on that card: a woman or a man; where it is not known, a plain one under a hat. */
export function asOf(d: Dress, card: Credit | undefined): Dress {
  if (!card) return d;
  if (card.woman === undefined)
    return { ...d, woman: d.woman ?? false, hair: d.hair ?? 0, acc: d.acc | ACC_HAT };
  return { ...d, woman: card.woman === 1 };
}

export class Crew {
  private readonly folk: Dress[];
  private readonly walkers: Dress[];
  private readonly boss: Dress;
  private readonly clapper: Dress = crewman(5, false);
  private readonly board: Dress = { ...wear(crewman(5, false), ['slate', 0, 0]), hold: 2 };
  private readonly medic: Dress = { ...crewman(8, false), top: 9 };

  constructor(
    private readonly d: StreetEventDef,
    private readonly s: FilmScene,
    mood: Mood,
  ) {
    const who = (card = -1): Credit | undefined => d.cards?.[card];
    this.folk = (d.folk ?? []).map((p, i) => asOf(crewman(i, i % 3 === 0), who(p[3])));
    this.boss = asOf({ ...crewman(2, false), top: 18, acc: 128 }, who(s.director?.card));
    this.walkers = (s.walks ?? []).map((_, i) => filmDress(i % 3 === 2 ? mood.extras : 'carrier', i));
  }

  /** `down`: where somebody lies who fell in this take. */
  draw(k: Take, t: number, put: PutOne, down: readonly [number, number] | null): void {
    const clap = k.phase === PHASE.cut && k.good && k.u > 0.6;
    this.d.folk!.forEach(([x, z, h, card], i) =>
      put(this.folk[i]!, x, z, h, i + 40, card, null, clap && i % 2 ? POSE.cheer : this.folk[i]!.pose),
    );
    this.director(k, put);
    this.slate(k, put);
    this.carriers(t, put);
    if (down) this.lookAfter(k, down, put);
  }

  /** There and back with a rest between; `f` 0–1 of the way, seconds of walking. */
  private carriers(t: number, put: PutOne): void {
    this.s.walks?.forEach(([x0, z0, x1, z1], i) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const go = len / CARRY_MPS;
      const whole = 2 * (go + REST_S);
      const u = (t + hash(i, 21) * whole) % whole;
      const out = u < go + REST_S;
      const v = out ? u : u - go - REST_S;
      const f = clamp01(v / go);
      const g = out ? f : 1 - f;
      const way = Math.atan2(z1 - z0, x1 - x0) + (out ? 0 : Math.PI);
      // (turned round slowly before they set off again)
      const turn = clamp01((v - go - REST_S + 1.2) / 1.1);
      const step = v < go ? (v * CARRY_MPS * STRIDE) % (Math.PI * 2) : null;
      put(
        this.walkers[i]!,
        x0 + (x1 - x0) * g,
        z0 + (z1 - z0) * g,
        way + Math.PI * turn,
        i + 70,
        -1,
        step,
        undefined,
        0,
        i % 3 === 2 ? 'extra' : 'carrier',
      );
    });
  }

  /** From the camera's side to whoever lies there, a word, and back. */
  private lookAfter(k: Take, [x, z]: readonly [number, number], put: PutOne): void {
    const q = this.s.director;
    if (!q || k.phase < PHASE.cut) return;
    const since = k.phase === PHASE.cut ? k.u : k.u + 4;
    const [ax, az] = [q.at[0] + 0.7, q.at[1] + 0.5];
    const far = Math.hypot(x - ax, z - az);
    const stop = Math.max(0.1, far - 0.8);
    const go = stop / LOOK_AFTER_MPS;
    const u = since - 0.4;
    const way = Math.atan2(z - az, x - ax);
    const stay = 2.6;
    let f = clamp01(u / go);
    let h = way;
    let step: number | null = u > 0 && f < 1 ? u * LOOK_AFTER_MPS * STRIDE : null;
    let pose: number = POSE.stand;
    if (u > go && u < go + stay) pose = u < go + stay * 0.6 ? 16 : POSE.stand;
    if (u >= go + stay) {
      const b = u - go - stay;
      f = 1 - clamp01(b / go);
      h = way + Math.PI * clamp01(b / 0.4);
      step = f > 0 ? b * LOOK_AFTER_MPS * STRIDE : null;
    }
    put(this.medic, ax + (x - ax) * f * (stop / far), az + (z - az) * f * (stop / far), h, 8, -1, step === null ? null : step % (Math.PI * 2), pose, 0, 'medic'); // prettier-ignore
  }

  /** Walks over to the actors and shows them what to do, goes back, starts it, stops it. */
  private director(k: Take, put: PutOne): void {
    const q = this.s.director;
    if (!q) return;
    const [ax, az] = q.at;
    const [bx, bz] = q.to;
    const len = Math.hypot(bx - ax, bz - az);
    const act = this.s.acts?.[q.act]?.steps[0];
    const [mx, mz] = act ? [act[1], act[2]] : [this.d.x, this.d.z];
    const go = Math.max(len / 1.5, 0.01);
    let f = 0;
    let step: number | null = null;
    let h = Math.atan2(mz - az, mx - ax);
    let pose: number = POSE.stand;
    let style = 0;
    if (k.phase === PHASE.talk) {
      const u = k.u;
      const back = k.len - go;
      if (len > 0.5 && u < go) [f, step, h] = [u / go, u * 1.5 * STRIDE, Math.atan2(bz - az, bx - ax)];
      else if (len > 0.5 && u > back)
        [f, step, h] = [1 - (u - back) / go, u * 1.5 * STRIDE, Math.atan2(az - bz, ax - bx)];
      else {
        f = len > 0.5 ? 1 : 0;
        h = Math.atan2(mz - (len > 0.5 ? bz : az), mx - (len > 0.5 ? bx : ax));
        // points here and there while explaining
        pose = 15;
        style = 0.45 + 0.4 * Math.sin(u * 1.3);
        h += 0.5 * Math.sin(u * 0.7);
      }
    } else if (k.phase === PHASE.slate) {
      // the arm goes up, and falls at "action"
      pose = 15;
      style = 0.4 + 0.6 * clamp01((k.u - 1.5) / 1);
    } else if (k.phase === PHASE.action && k.u < 0.5) {
      pose = 15;
      style = 1 - 2 * k.u;
    } else if (k.phase === PHASE.cut) {
      // a good one: applause; stopped early: both arms
      pose = k.good || k.stopped ? POSE.cheer : 15;
      style = 0.9;
    }
    const [x, z] = [ax + (bx - ax) * f, az + (bz - az) * f];
    put(this.boss, x, z, h, 3, q.card, step === null ? null : step % (Math.PI * 2), pose, style, 'director');
  }

  /** Before the lens with the board, the bar falls, and off again. */
  private slate(k: Take, put: PutOne): void {
    const c = this.s.camera;
    if (!c) return;
    const [x, z, h] = c;
    const [fx, fz] = [Math.cos(h), Math.sin(h)];
    // (beside the camera, and 1.5 m before it)
    // (on the side away from who looks on)
    const v = this.s.view;
    const o = v && (v[0]! - x) * -fz + (v[1]! - z) * fx > 0 ? -1 : 1;
    const from = [x + fx * 0.5 - fz * 1.25 * o, z + fz * 0.5 + fx * 1.25 * o];
    const to = [x + fx * 1.55 - fz * 0.35 * o, z + fz * 1.55 + fx * 0.35 * o];
    const u = k.phase === PHASE.slate ? k.u : 0;
    const f = clamp01(u / 1.1) * clamp01((k.len - u) / 1.1);
    const inside = k.phase === PHASE.slate;
    const going = inside && f > 0 && f < 1;
    const way = Math.atan2(to[1]! - from[1]!, to[0]! - from[0]!);
    const g = inside ? f : 0;
    put(
      inside && !going && f >= 1 ? this.board : this.clapper,
      from[0]! + (to[0]! - from[0]!) * g,
      from[1]! + (to[1]! - from[1]!) * g,
      going ? (u < 2 ? way : way + Math.PI) : inside && f >= 1 ? h + Math.PI : h,
      5,
      -1,
      going ? (u * 1.3 * STRIDE) % (Math.PI * 2) : null,
      undefined,
      0,
      'slate',
    );
  }
}
