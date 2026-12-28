// A film shoot as it goes on (user 2026-12-27: "people walking around including the director giving directions and
// starting shoots or stopping them"): core/film-take.ts says which take runs and how far it is; here everybody and
// everything of it is drawn where that says. Nothing is remembered from picture to picture.
import {
  ACT,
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
import { clamp01, hash, shownAt } from '../../fx/crowd-util';
import { GLOW, type Glow } from '../glow';
import type { Player } from '../../../core/acting/bake';
import { bounce, shotAt } from '../bangs';
import type { Dress } from '../looks';
import type { Stage } from '../stage';
import { drawActor } from './acts';
import { filmDress } from './dress';
import { air, sceneFx } from './fx';
import { type Mood, MOODS } from './mood';
import { asOf, Crew, type Part, type PutOne } from './crew';
import { DENT_LEFT, DENT_RIGHT } from '../../agents/batch';
import { Footing, type Gap } from './footing';
import { aloft, heights, Players } from './players';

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

/** Vehicles of a scene that drive with their lights on. */
const DRIVEN = new Set([
  'saloon',
  'liftback',
  'suv',
  'sportRed',
  'muscle',
  'mini',
  'van',
  'truck',
  'police',
  'coupe',
]);

/** Two cold beams before a car at night, two red points behind it. */
function beams(G: Glow, q: Spot, y: number, up: number, out = 0): void {
  if (up <= 0.01) return;
  const [c, s] = [Math.cos(q.h), Math.sin(q.h)];
  G.put(GLOW.pool, q.x + c * 6.5, y + 0.06, q.z + s * 6.5, q.h, 10, 7, 0xdce8ff, 0.5 * up);
  for (const v of [-0.68, 0.68]) {
    // (`out`: the lamp on this side is broken)
    if (v * out <= 0)
      G.put(
        GLOW.ball,
        q.x + c * 2.3 - s * v,
        y + 0.66,
        q.z + s * 2.3 + c * v,
        0,
        0.62,
        0.5,
        0xeaf2ff,
        0.85 * up,
      );
    G.put(GLOW.ball, q.x - c * 2.3 - s * v, y + 0.8, q.z - s * 2.3 + c * v, 0, 0.5, 0.4, 0xff2018, 0.8 * up);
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
  /** What somebody without a name there does (i18n cast.part.…). */
  part?: Part;
}

export class FilmSet {
  readonly cast: Cast[] = [];
  private readonly s: FilmScene;
  private readonly mood: Mood;
  private readonly dress: Dress[];
  private readonly take = newTake();
  private readonly footing: Footing;
  private readonly players: Players;
  private readonly people: Crew;
  /** How far it is up (0–1), as drawn last. */
  up = 0;
  /** Seconds of the scene as drawn last: what bangs is heard once. */
  private heard = 0;
  private readonly spot: Spot = { x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 };

  constructor(private readonly d: StreetEventDef) {
    const s = (this.s = d.scene!);
    this.mood = MOODS[s.key] ?? MOODS.door!;
    const dress = (look: string, p: Player, i: number): Dress => {
      const w = filmDress(look, i);
      const c = d.cards?.[p.card];
      return w.woman === undefined ? asOf(w, c) : c?.woman === undefined ? w : { ...w, woman: c.woman === 1 };
    };
    this.dress = (s.acts ?? []).map((p, i) => dress(p.look, p, i));
    this.footing = new Footing(d);
    this.players = new Players(
      s,
      this.dress,
      (s.acts ?? []).map((p, i) => (p.then ? dress(p.then[1], p, i) : null)),
    );
    this.people = new Crew(d, s, this.mood);
  }

  /** What runs `t` seconds after the event began. */
  at(t: number): Take {
    return shootAt(this.d, t, this.take);
  }

  draw(S: Stage, t: number, over: number, up: number): void {
    const { s, d, footing: F } = this;
    const k = this.at(t);
    const y0 = S.ground(d.x, d.z, d.y);
    this.cast.length = 0;
    if (Number.isNaN(y0)) return;
    this.up = up;
    const near = Math.hypot(d.x - S.eye.x, d.z - S.eye.z, S.eye.y - y0);
    const shown = up * shownAt(near, 0);
    F.update(S, t);
    F.draw(S, shown, y0);
    // (what is there again when all go back to their marks: gone for a moment, back before the next slate)
    const gone =
      k.phase === PHASE.reset ? Math.max(clamp01(1 - k.u / 1.4), clamp01((k.u - k.len + 2) / 1.6)) : 1;
    const early = k.phase === PHASE.reset && k.u > k.len / 2;
    // seconds since "action", also after "cut": smoke goes on, the set is cleared in the end
    const since = k.phase === PHASE.action ? k.a : k.phase === PHASE.cut ? k.end + k.u : k.end + 4 + k.u;
    this.things(S, k, t, up, y0, since);
    const b = this.players.ready(S, F, t, y0);
    s.acts?.forEach((p, i) => this.player(S, k, i, p, shown, gone, early, y0, t));
    this.movers(S, k, shown, gone, early, y0, t);
    if (k.phase >= PHASE.action) {
      const clear = k.phase === PHASE.reset ? clamp01((k.len - k.u - 1) / 2) : 1;
      if (clear > 0) sceneFx(S, S.glow, s, since, y0, k.end);
      b.shots.forEach((q, i) => {
        if (q.t > k.end) return;
        const [m, h] = [q.muzzle, q.hit];
        shotAt(S, since - q.t, [m[0], m[1] + y0, m[2]], [h[0], h[1] + y0, h[2]], q.what, i);
      });
    }
    this.sounds(S, k, since, y0);
    const lies = k.phase >= PHASE.cut ? this.players.down(k.end) : -1;
    const at = this.players.seen;
    this.people.draw(k, t, this.putter(S, y0, shown), lies >= 0 ? [at.x, at.z] : null);
    air(S, S.glow, this.mood, d.x, d.z, y0, t, shown, d.y === undefined ? null : this.s.at![2] + Math.PI / 2);
    this.lights(S, y0, t, shown);
  }

  /** What is not where it touches something (tools and tests). */
  contacts(S: Stage): { things: Gap[]; people: string[] } {
    const y0 = S.ground(this.d.x, this.d.z, this.d.y);
    return { things: [...this.footing.gaps.values()], people: this.players.faults(S, this.footing, y0) };
  }

  /** One of those before the camera. */
  private player(
    S: Stage,
    k: Take,
    i: number,
    p: Player,
    shown: number,
    gone: number,
    early: boolean,
    y0: number,
    t: number,
  ): void {
    const q = this.spot;
    const now = k.phase === PHASE.action ? k.a : k.phase < PHASE.action ? 0 : k.phase === PHASE.cut || !early ? k.end : 0; // prettier-ignore
    const inside = p.inside ? clamp01((p.inside[0] - now) * 6 + (p.inside[0] ? 1 : 0)) + clamp01((now - p.inside[1]) * 6) : 1; // prettier-ignore
    const hi = shown * (p.gone ? gone : 1) * inside;
    if (
      p.steps.length > 1 &&
      (k.phase === PHASE.action || k.phase === PHASE.cut || (p.gone && k.phase === PHASE.reset && !early))
    ) {
      const u = k.phase === PHASE.action ? -1 : k.phase === PHASE.cut ? k.u : 9;
      const at = this.players.draw(S, i, k.phase === PHASE.action ? k.a : k.end, u, hi, y0, t);
      if (hi > 0.5) this.cast.push({ x: at.x, y: at.y + y0, z: at.z, card: p.card, part: 'actor' });
      return;
    }
    if (p.gone && k.phase === PHASE.rehearse) spotAt(p.steps, 0, q);
    else if (p.gone && k.phase === PHASE.reset) inTake(p.steps, { ...k, phase: PHASE.talk }, BACK_MPS, q);
    else inTake(p.steps, k, BACK_MPS, q);
    if (k.phase === PHASE.reset && p.steps.length > 1) {
      // from where the scene has left them, back onto their way
      const at = this.players.draw(S, i, k.end, 9, 0, y0, t);
      spotAt(p.steps, k.end, this.other);
      const w = clamp01(1 - (k.u - 0.6) / 2.4);
      q.x += (at.x - this.other.x) * w;
      q.z += (at.z - this.other.z) * w;
    }
    const steps = p.steps[0]!;
    const y =
      steps[4] === ACT.ride && k.phase !== PHASE.reset
        ? aloft(p.steps, 0, ...heights(S, this.footing, y0)) + y0
        : this.footing.level(S, q.x, q.z, y0) + q.y;
    drawActor(S, this.dress[i]!, q, y, i + 11, hi);
    if (hi > 0.5) this.cast.push({ x: q.x, y, z: q.z, card: p.card, part: 'actor' });
  }
  private readonly other: Spot = { x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 };

  /** Things that move: on the ground as it lies, down a rail, through the air. */
  private movers(
    S: Stage,
    k: Take,
    shown: number,
    gone: number,
    early: boolean,
    y0: number,
    t: number,
  ): void {
    const F = this.footing;
    for (const m of this.s.movers ?? []) {
      const phase =
        k.phase === PHASE.reset ? (early ? PHASE.talk : PHASE.cut) : (Math.max(k.phase, 0) as Phase);
      const q = inTake(m.steps, { ...k, phase }, BACK_MPS, this.spot);
      const a = phase <= PHASE.slate ? 0 : Math.min(k.a, k.end);
      const [ground, rail] = heights(S, F, y0);
      const up = aloft(m.steps, a, ground, rail);
      const dark = shown * gone * S.glow.night;
      if (Number.isNaN(up)) {
        const hi = m.seen && (a < m.seen[0] || a > m.seen[1] || k.phase === PHASE.reset) ? 0 : shown * gone;
        const { long, wide } = S.kit.halfOf(m.part ?? m.name);
        const sits = F.sits(S, m.part ?? m.name, q.x, q.z, q.h, long, wide, y0);
        const deck = q.y < -2 ? y0 : sits.y;
        // (the leaf of a door hangs upright, however the pavement slopes)
        const [tilt, over] = q.y < -2 || m.name.endsWith('leaf') ? [0, 0] : [sits.up, sits.over];
        const hit = m.hit;
        // (a car another one runs into: dented and without its panes from then on, and it rocks on its springs)
        const e = hit !== undefined ? a - hit[0] : -1;
        const rock = e > 0 ? 0.09 * Math.exp(-2.6 * e) * Math.cos(e * 11) - 0.09 * Math.exp(-7 * e) : 0;
        // (over onto its roof: always with its lowest edge on the ground, a knock as the roof lands)
        const w = m.roll ? clamp01((a - m.roll[0]) / (m.roll[1] - m.roll[0])) : 0;
        const turn = Math.PI * w * w;
        const high = S.kit.highOf(m.name);
        const lift = w > 0 ? wide * Math.abs(Math.sin(turn)) - Math.min(0, high * Math.cos(turn)) : 0;
        S.kit.put(m.name, q.x, deck + q.y + lift, q.z, q.h, m.color, hi, e > 0 && !m.part ? hit![1] : 0);
        if (m.name === 'yellowcab') S.signs.on(m.name, q.x, deck, q.z, q.h, shown * gone, S.glow.night);
        S.kit.tilt(m.name, tilt, over + turn * (m.roll?.[2] ?? 1) + (w > 0 ? 0 : rock * (hit?.[2] ?? 1)));
        if (DRIVEN.has(m.name) && w === 0)
          beams(
            S.glow,
            q,
            deck + q.y,
            dark * (e > 0 && Math.sin(t * 31) > 0.3 ? 0.35 : 1),
            e > 0 ? (hit![1] & DENT_LEFT ? -1 : hit![1] & DENT_RIGHT ? 1 : 0) : 0,
          );
      } else {
        S.kit.put(m.name, q.x, up + y0, q.z, q.h, m.color, shown * gone);
        const slope = F.rail(S, q.x, q.z, y0);
        if (q.act === ACT.jump) S.kit.tilt(m.name, q.since * 7, q.since * 4);
        else if (slope) S.kit.tilt(m.name, Math.atan(slope.slope) * Math.cos(q.h - Math.atan2(F.rails[0]![3] - F.rails[0]![1], F.rails[0]![2] - F.rails[0]![0])), 0); // prettier-ignore
      }
    }
  }

  /** Shots and bangs as the scene passes them, once. */
  private sounds(S: Stage, k: Take, since: number, y0: number): void {
    const was = this.heard;
    this.heard = k.phase >= PHASE.action ? since : 0;
    if (k.phase < PHASE.action || since <= was || since - was > 0.6) return;
    for (const q of this.players.baked?.shots ?? [])
      if (q.t > was && q.t <= since && q.t <= k.end)
        S.bang('shot', q.muzzle[0], q.muzzle[1] + y0, q.muzzle[2], 0.7);
    for (const c of this.s.cues ?? [])
      if (c[1] === 'blast' && c[0] > was && c[0] <= since && c[0] <= k.end)
        S.bang('boom', c[2], y0 + 1, c[3], 1);
    for (const m of this.s.movers ?? [])
      if (m.hit && m.hit[0] > was && m.hit[0] <= since && m.hit[0] <= k.end) {
        spotAt(m.steps, m.hit[0], this.spot);
        S.bang('crash', this.spot.x, y0 + 1, this.spot.z, 0.9);
      }
  }

  private things(S: Stage, k: Take, t: number, up: number, y0: number, since: number): void {
    const { d, s, footing: F } = this;
    const lay = (
      what: string,
      x: number,
      z: number,
      h: number,
      lift: number,
      c: number,
      bits: number,
      hi: number,
      size = 1,
    ): void => {
      const { long, wide } = S.kit.halfOf(what);
      // (what hangs on a wall or stands on something is as high as it says)
      if (lift > 0.3 || d.y !== undefined) {
        const y = S.ground(x, z, d.y);
        S.kit.put(
          what,
          x,
          (Number.isNaN(y) ? y0 : y) + lift,
          z,
          h,
          c,
          hi,
          bits,
          size,
          size,
          what === 'snow' ? 1 : size,
        );
        S.signs.on(what, x, (Number.isNaN(y) ? y0 : y) + lift, z, h, hi, S.glow.night, size);
        return;
      }
      const q = F.sits(S, what, x, z, h, long * size, wide * size, y0);
      S.kit.put(what, x, q.y + lift, z, h, c, hi, bits, size, size, what === 'snow' ? 1 : size);
      S.kit.tilt(what, q.up, q.over);
      S.signs.on(what, x, q.y + lift, z, h, hi, S.glow.night, size);
    };
    d.things!.forEach(([what, x, z, h, up1 = 0, color = -1, mask = -1, big = 1], i) => {
      const hi = up * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z), 0);
      if (what === 'advert') {
        // one picture gives way to the other
        const u = (t % 16) / 8;
        const a = u < 1 ? clamp01(u * 5) : 1 - clamp01((u - 1) * 5);
        lay(what, x, z, h, up1, 0, a > 0.5 ? 1 : 2, hi);
        return;
      }
      const size = what === 'snow' ? 1.1 + 0.9 * hash(i, 3) : big;
      const c = color < 0 ? (PAINT[what] ?? 0) : color;
      lay(what, x, z, h, up1, c, mask < 0 ? (what === 'sign' ? 1 << (i % 3) : 0) : mask, hi, size);
    });
    for (const [at, before, after, x, z, h] of s.swaps ?? []) {
      let u = k.phase < PHASE.action ? 0 : clamp01((k.a - at) / SWAP_S);
      if (k.phase === PHASE.reset) u *= clamp01(1 - (k.u - k.len / 2) / 1.5);
      const hi = up * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z), 0);
      // what blows up is thrown up a little, and comes down on its rims
      const bang = s.cues?.some((c) => c[1] === 'blast' && c[0] === at);
      const e = since - at;
      if (before) lay(before, x, z, h, 0, PAINT[before] ?? 0, 0, hi * (1 - u));
      if (after)
        lay(after, x, z, h, bang && e > 0 ? Math.min(0.29, bounce(3.1, 0, e).up * 0.6) : 0, 0, 0, hi * u);
    }
  }

  private putter(S: Stage, y0: number, hi: number): PutOne {
    return (w, x, z, h, seed, card, step, pose = w.pose, style = 0, part = 'crew') => {
      const y = this.footing.level(S, x, z, y0);
      const seen = hi * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z, S.eye.y - y), hash(seed, 18) * 0.4);
      if (pose >= 15) S.kit.actor(w, x, y, z, h, seed, seen, pose, seed, 1, style);
      else S.kit.person(w, x, y, z, h, seed, seen, pose, step);
      if (seen > 0.5) this.cast.push({ x, y, z, card, part });
    };
  }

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
