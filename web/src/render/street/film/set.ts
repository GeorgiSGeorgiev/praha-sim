// A film shoot as it goes on (user 2026-12-27: "people walking around including the director giving directions and
// starting shoots or stopping them"): core/film-take.ts says which take runs and how far it is; here everybody and
// everything of it is drawn where that says. Nothing is remembered from picture to picture.
import {
  BACK_MPS,
  inTake,
  newTake,
  PHASE,
  type Phase,
  shootAt,
  type Spot,
  spotAt,
  type Take,
} from '../../../core/film-take';
import type { FilmScene, StreetEventDef } from '../../../core/street-events';
import { POSE } from '../../fx/crowd-props';
import { clamp01, hash, shownAt } from '../../fx/crowd-util';
import { GLOW, type Glow } from '../glow';
import { crewman, type Dress, wear } from '../looks';
import type { Stage } from '../stage';
import { drawActor } from './acts';
import { filmDress } from './dress';
import { air, sceneFx } from './fx';
import { type Mood, MOODS } from './mood';
import { STRIDE } from '../../agents/person-pose';

const CARRY_MPS = 1.15;
const REST_S = 7;
const SWAP_S = 0.25;
/** Colours of looks.ts HEX for the cars of the scenes. */
const PAINT: Record<string, number> = { saloon: 1, sportRed: 4, mini: 4 };
/** Things that light up the ground and the air: how high the light is, how wide its pool. */
const LIGHTS: Record<string, [number, number]> = { lamp: [3.2, 11], balloon: [9, 24] };
/** Large things that shine: where before their front (m), how wide. */
const SHINES: Record<string, readonly [number, number, number][]> = {
  aquarium: [[2.2, 0, 12], [2.4, -4, 7], [2.4, 4, 7]],
  office: [[0, 0, 9]],
  poker: [[0, 0, 9]],
  miami: [[2.4, -2.6, 8], [2.4, 2.6, 8], [1.5, 0, 6]],
  dining: [[1.6, 0, 8]],
  club: [[2, 0, 9], [1.5, -3.6, 6], [1.5, 3.6, 6]],
  advert: [[2.6, 0, 13]],
  noodles: [[1.8, -1.2, 8], [1.8, 1.4, 8]],
  sign: [[0.4, 0.4, 7]],
  spinner: [[1.6, 0, 9], [-1.7, 0, 9]],
  station: [[1, -3, 9], [1, 3, 9]],
}; // prettier-ignore

/** Flat pieces and half their length (m). */
const LYING: Record<string, number> = { carpet: 3.5, slush: 0.9 };

/** Vehicles of a scene that drive with their lights on. */
const DRIVEN = new Set(['saloon', 'liftback', 'suv', 'sportRed', 'muscle', 'mini', 'van', 'truck', 'police']);

/** Two cold beams before a car at night, two red points behind it. */
function beams(G: Glow, q: Spot, y: number, up: number): void {
  if (up <= 0.01) return;
  const [c, s] = [Math.cos(q.h), Math.sin(q.h)];
  G.put(GLOW.pool, q.x + c * 6.5, y + 0.06, q.z + s * 6.5, q.h, 10, 7, 0xdce8ff, 0.5 * up);
  for (const v of [-0.68, 0.68]) {
    G.put(GLOW.ball, q.x + c * 2.3 - s * v, y + 0.66, q.z + s * 2.3 + c * v, 0, 1.6, 1.2, 0xeaf2ff, 1.4 * up);
    G.put(GLOW.ball, q.x - c * 2.3 - s * v, y + 0.8, q.z - s * 2.3 + c * v, 0, 0.8, 0.6, 0xff2018, up);
  }
}

/** How wide the light lies on a bridge (m). */
const DECK_M = 13;

/** Someone one can click: where, and which card (−1: nobody known). */
export interface Cast {
  x: number;
  y: number;
  z: number;
  card: number;
}

export class FilmSet {
  readonly cast: Cast[] = [];
  private readonly s: FilmScene;
  private readonly mood: Mood;
  private readonly dress: Dress[];
  private readonly folk: Dress[];
  private readonly walkers: Dress[];
  private readonly boss: Dress;
  private readonly clapper: Dress;
  private readonly take = newTake();
  /** How far it is up (0–1), as drawn last. */
  up = 0;
  private readonly spot: Spot = { x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 };

  constructor(private readonly d: StreetEventDef) {
    const s = (this.s = d.scene!);
    this.mood = MOODS[s.key] ?? MOODS.door!;
    this.dress = (s.acts ?? []).map((p, i) => filmDress(p.look, i));
    this.folk = (d.folk ?? []).map((_, i) => crewman(i, i % 3 === 0));
    this.walkers = (s.walks ?? []).map((_, i) => filmDress(i % 3 === 2 ? this.mood.extras : 'carrier', i));
    this.boss = { ...crewman(2, false), top: 18, acc: 128 };
    this.clapper = crewman(5, false);
  }

  /** What runs `t` seconds after the event began. */
  at(t: number): Take {
    return shootAt(this.d, t, this.take);
  }

  draw(S: Stage, t: number, over: number, up: number): void {
    const { s, d } = this;
    const k = this.at(t);
    const y0 = S.ground(d.x, d.z, d.y);
    this.cast.length = 0;
    if (Number.isNaN(y0)) return;
    this.up = up;
    const near = Math.hypot(d.x - S.eye.x, d.z - S.eye.z, S.eye.y - y0);
    const shown = up * shownAt(near, 0);
    this.things(S, k, t, up);
    // (what is there again when all go back to their marks: gone for a moment, back before the next slate)
    const gone =
      k.phase === PHASE.reset ? Math.max(clamp01(1 - k.u / 1.4), clamp01((k.u - k.len + 2) / 1.6)) : 1;
    const early = k.phase === PHASE.reset && k.u > k.len / 2;
    s.acts?.forEach((p, i) => {
      const q = this.spot;
      if (p.gone && k.phase === PHASE.rehearse) spotAt(p.steps, 0, q);
      else if (p.gone && k.phase === PHASE.reset) {
        if (early) inTake(p.steps, { ...k, phase: PHASE.talk }, BACK_MPS, q);
        else inTake(p.steps, { ...k, phase: PHASE.cut }, BACK_MPS, q);
      } else inTake(p.steps, k, BACK_MPS, q);
      const y = this.level(S, q.x, q.z, y0) + q.y;
      // (into the river: he is not seen there any more)
      const sunk = q.y < 0 ? clamp01(1 + (q.y + 6) / 2) : 1;
      const hi = shown * (p.gone ? gone : 1) * sunk;
      drawActor(S, this.dress[i]!, q, y, i + 11, hi);
      if (hi > 0.5) this.cast.push({ x: q.x, y, z: q.z, card: p.card });
    });
    for (const m of s.movers ?? []) {
      const q = inTake(
        m.steps,
        {
          ...k,
          phase: k.phase === PHASE.reset ? (early ? PHASE.talk : PHASE.cut) : (Math.max(k.phase, 0) as Phase),
        },
        BACK_MPS,
        this.spot,
      );
      const y = this.level(S, q.x, q.z, y0) + q.y;
      S.kit.put(m.name, q.x, y, q.z, q.h, m.color, shown * gone);
      if (DRIVEN.has(m.name)) beams(S.glow, q, y, shown * gone * S.glow.night);
    }
    if (k.phase >= PHASE.action)
      sceneFx(
        S,
        S.glow,
        s,
        k.phase === PHASE.action ? k.a : k.end + (k.phase === PHASE.cut ? k.u : k.len + k.u),
        y0,
      );
    this.crew(S, k, t, over, shown, y0);
    air(S, S.glow, this.mood, d.x, d.z, y0, t, shown, d.y === undefined ? null : this.s.at![2] + Math.PI / 2);
    this.lights(S, y0, t, shown);
  }

  /** The highest ground under a flat piece `long` by 2 m, which would else sink into a slope. */
  private over(S: Stage, x: number, z: number, h: number, long: number): number {
    const [c, s] = [Math.cos(h), Math.sin(h)];
    let y = S.ground(x, z, this.d.y);
    for (let u = -long; u <= long; u += long / 2)
      for (let v = -1; v <= 1; v += 2)
        y = Math.max(y, this.level(S, x + c * u - s * v, z + s * u + c * v, y));
    return y;
  }

  private level(S: Stage, x: number, z: number, y0: number): number {
    const y = S.ground(x, z, this.d.y);
    return Number.isNaN(y) ? y0 : y;
  }

  private things(S: Stage, k: Take, t: number, up: number): void {
    const { d, s } = this;
    d.things!.forEach(([what, x, z, h, up1 = 0, color = -1, mask = -1, big = 1], i) => {
      const y = (LYING[what] ? this.over(S, x, z, h, LYING[what]) : S.ground(x, z, d.y)) + up1;
      if (Number.isNaN(y)) return;
      const hi = up * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z), 0);
      if (what === 'advert') {
        // one picture gives way to the other
        const u = (t % 16) / 8;
        const a = u < 1 ? clamp01(u * 5) : 1 - clamp01((u - 1) * 5);
        S.kit.put(what, x, y, z, h, 0, hi, a > 0.5 ? 1 : 2);
        return;
      }
      const size = what === 'snow' ? 1.1 + 0.9 * hash(i, 3) : big;
      const c = color < 0 ? (PAINT[what] ?? 0) : color;
      const bits = mask < 0 ? (what === 'sign' ? 1 << (i % 3) : 0) : mask;
      S.kit.put(what, x, y, z, h, c, hi, bits, size, size, what === 'snow' ? 1 : size);
    });
    for (const [at, before, after, x, z, h] of s.swaps ?? []) {
      const y = S.ground(x, z, d.y);
      if (Number.isNaN(y)) continue;
      let u = k.phase < PHASE.action ? 0 : clamp01((k.a - at) / SWAP_S);
      if (k.phase === PHASE.reset) u *= clamp01(1 - (k.u - k.len / 2) / 1.5);
      const hi = up * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z), 0);
      if (before) S.kit.put(before, x, y, z, h, PAINT[before] ?? 0, hi * (1 - u));
      if (after) S.kit.put(after, x, y, z, h, 0, hi * u);
    }
  }

  /** The director, the one with the slate, those at the machines and those who carry things. */
  private crew(S: Stage, k: Take, t: number, over: number, hi: number, y0: number): void {
    const { s, d } = this;
    const put = (
      w: Dress,
      x: number,
      z: number,
      h: number,
      seed: number,
      card: number,
      step: number | null,
      pose = w.pose,
      style = 0,
    ): void => {
      const y = this.level(S, x, z, y0);
      const seen = hi * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z, S.eye.y - y), hash(seed, 18) * 0.4);
      if (pose >= 15) S.kit.actor(w, x, y, z, h, seed, seen, pose, seed, 1, style);
      else S.kit.person(w, x, y, z, h, seed, seen, pose, step);
      if (seen > 0.5) this.cast.push({ x, y, z, card });
    };
    const clap = k.phase === PHASE.cut && k.good && k.u > 0.6;
    d.folk!.forEach(([x, z, h, card], i) =>
      put(this.folk[i]!, x, z, h, i + 40, card, null, clap && i % 2 ? POSE.cheer : this.folk[i]!.pose),
    );
    this.director(k, put);
    this.slate(k, put);
    s.walks?.forEach(([x0, z0, x1, z1], i) => {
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
      put(
        this.walkers[i]!,
        x0 + (x1 - x0) * g,
        z0 + (z1 - z0) * g,
        way + Math.PI * turn,
        i + 70,
        -1,
        v < go ? (v * CARRY_MPS * STRIDE) % (Math.PI * 2) : null,
      );
    });
    void over;
  }

  /** Walks over to the actors and shows them what to do, goes back, starts it, stops it. */
  private director(
    k: Take,
    put: (
      w: Dress,
      x: number,
      z: number,
      h: number,
      seed: number,
      card: number,
      step: number | null,
      pose?: number,
      style?: number,
    ) => void,
  ): void {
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
    put(
      this.boss,
      ax + (bx - ax) * f,
      az + (bz - az) * f,
      h,
      3,
      q.card,
      step === null ? null : step % (Math.PI * 2),
      pose,
      style,
    );
  }

  /** Before the lens with the board, the bar falls, and off again. */
  private slate(
    k: Take,
    put: (w: Dress, x: number, z: number, h: number, seed: number, card: number, step: number | null) => void,
  ): void {
    const c = this.s.camera;
    if (!c) return;
    const [x, z, h] = c;
    const [fx, fz] = [Math.cos(h), Math.sin(h)];
    // (beside the camera, and 1.5 m before it)
    const from = [x + fx * 0.5 - fz * 1.25, z + fz * 0.5 + fx * 1.25];
    const to = [x + fx * 1.55 - fz * 0.35, z + fz * 1.55 + fx * 0.35];
    const u = k.phase === PHASE.slate ? k.u : 0;
    const f = clamp01(u / 1.1) * clamp01((k.len - u) / 1.1);
    const inside = k.phase === PHASE.slate;
    const going = inside && f > 0 && f < 1;
    const way = Math.atan2(to[1]! - from[1]!, to[0]! - from[0]!);
    const face = h + Math.PI;
    const w = inside && !going && f >= 1 ? this.board : this.clapper;
    put(
      w,
      from[0]! + (to[0]! - from[0]!) * (inside ? f : 0),
      from[1]! + (to[1]! - from[1]!) * (inside ? f : 0),
      going ? (u < 2 ? way : way + Math.PI) : inside && f >= 1 ? face : h,
      5,
      -1,
      going ? (u * 1.3 * STRIDE) % (Math.PI * 2) : null,
    );
  }
  private readonly board: Dress = { ...wear(crewman(5, false), ['slate', 0, 0]), hold: 2 };

  private lights(S: Stage, y0: number, t: number, hi: number): void {
    const G = S.glow;
    const night = G.night;
    const { mood: m, d } = this;
    // the street lamps are off here, and a wash of its colour lies under all of it
    // (on a bridge no wider than the bridge)
    const wash = m.floor;
    const soft = this.s.lights?.length ? 0.16 : 0.34;
    if (d.y !== undefined) {
      const turn = this.s.at![2] + Math.PI / 2;
      G.put(GLOW.shade, d.x, y0 + 0.06, d.z, turn, DECK_M, 46, 0, hi * 0.72 * night);
      G.put(GLOW.pool, d.x, y0 + 0.07, d.z, turn, (DECK_M / 46) * 34, 34, wash, hi * soft * night);
    } else
      // in pieces that each lie on their own ground, or a slope would cut one large one with an edge
      for (let q = 0; q < 19; q++) {
        const r = q === 0 ? 0 : q < 7 ? 7.5 : 14.5;
        const a = q < 7 ? q * (Math.PI / 3) : q * (Math.PI / 6);
        const [px, pz] = [d.x + r * Math.cos(a), d.z + r * Math.sin(a)];
        const y = S.ground(px, pz, d.y);
        if (Number.isNaN(y)) continue;
        G.put(GLOW.shade, px, y + 0.06, pz, a, 17, 17, 0, hi * (q < 7 ? 0.42 : 0.28) * night);
        G.put(GLOW.pool, px, y + 0.07, pz, a, 15, 15, wash, hi * (q < 7 ? 0.62 : 0.3) * soft * night);
      }
    // the lights the scene has of its own
    this.s.lights?.forEach(([kind, x, z, y, wide, high, hex, power, h, flicker], i) => {
      const f = flicker ? 0.75 + 0.25 * Math.sin(t * 11 + i) * Math.sin(t * 3.7 + 2 * i) : 1;
      G.put(
        kind!,
        x!,
        (kind === GLOW.pool ? S.ground(x!, z!, d.y) || y0 : y0) + y! + i * 0.003,
        z!,
        h!,
        wide!,
        high!,
        hex!,
        hi * power! * f * (0.12 + 0.88 * night),
      );
    });
    const own = this.s.lights?.length ? 0.45 : 1;
    d.things!.forEach(([what, x, z, h], i) => {
      const l = LIGHTS[what];
      const y = y0 + 0.08 + (i % 7) * 0.004;
      if (l) {
        const f = what === 'balloon' ? 0 : 3.2;
        G.put(
          GLOW.pool,
          x + Math.cos(h) * f,
          y,
          z + Math.sin(h) * f,
          h,
          l[1],
          l[1],
          m.lamp,
          hi * 0.36 * own * night,
        );
        G.put(GLOW.ball, x, y0 + l[0], z, 0, l[1] * 0.32, l[1] * 0.32, m.lamp, hi * 0.4 * night);
        G.put(
          GLOW.shaft,
          x,
          y0 + l[0],
          z,
          h,
          f * 1.2,
          l[0],
          m.lamp,
          hi * night * (m.air === 'fog' ? 0.42 : 0.12),
        );
      }
      SHINES[what]?.forEach(([f, o, wide], q) => {
        const breathe = m.air === 'rain' ? 0.88 + 0.12 * Math.sin(t * (1.3 + q) + i) : 1;
        G.put(
          GLOW.pool,
          x + Math.cos(h) * f - Math.sin(h) * o,
          y,
          z + Math.sin(h) * f + Math.cos(h) * o,
          h,
          wide,
          wide,
          m.glow[(q + i) % 2]!,
          hi * 0.42 * night * breathe,
        );
      });
    });
  }
}
