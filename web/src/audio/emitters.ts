// Which sounds there are right now, and where: every one hangs on something that is there (a tram, a crowd, a
// weir, a flock, a fire), with the place of that thing. Nothing sounds without its source. No Web Audio here.
import type { Boat } from '../core/boats';
import type { Flock, Species } from '../core/birds';
import { isCarKind, KIND, isPedKind } from '../sim/kinds';
import { FLAG_PARKED, FLAG_UNDERGROUND, POSE_MASK, POSE_SHIFT } from '../sim/protocol';
import type { BirdName } from './bird-calls';
import type { LoopName, OnceName, SoundName } from './synth';

export interface Emitter {
  /** Stays the same while the same thing makes the sound. */
  key: string;
  sound: SoundName;
  x: number;
  y: number;
  z: number;
  /** How loud at `near` metres (0–1); it halves with every doubling of the distance beyond. */
  gain: number;
  near: number;
  /** Speed of play. */
  rate: number;
  /** All round the listener, from no one place (rain, wind). */
  round?: boolean;
  /** The bell of this tram's type. */
  bell?: OnceName;
  /** Loudness at the listener, filled in by `pick`. */
  heard: number;
}

/** What the soundscape reads of the app; everything in scene metres. */
export interface SoundWorld {
  agents: { n: number; id: Uint32Array; kind: Uint8Array; flags: Uint8Array; pos: Float32Array; presence: Float32Array }; // prettier-ignore
  boats: readonly Boat[];
  flocks: readonly Flock[];
  weirs: readonly { x: number; y: number; z: number; id: string }[];
  /** Points of the river (x, level, z …). */
  river: Float32Array | null;
  fairs: readonly { id: string; kind: string; x: number; z: number; busy: number }[];
  fires: readonly { id: number; x: number; z: number; heat: number }[];
  works: readonly { id: number; x: number; z: number }[];
  /** Aircraft: a jet, or the helicopter with its rotor 0–1. */
  air: readonly { id: string; sound: 'jet' | 'rotor'; x: number; y: number; z: number; power: number }[];
  ground: (x: number, z: number) => number;
  /** mm/h of rain, m/s of wind. */
  rain: number;
  wind: number;
  /** Daylight for the birds that call by day. */
  day: boolean;
}
export interface Ear {
  x: number;
  y: number;
  z: number;
  /** Height of the ear over the ground (m). */
  over: number;
}

/** Most voices at once, and of each class. */
export const MAX_VOICES = 24;
const BUSY: readonly [LoopName, number][] = [['tram', 4], ['car', 6], ['heavy', 3], ['siren', 2], ['squeal', 2], ['brush', 2]]; // prettier-ignore
/** Each type of tram has its own bell. */
const BELL: Readonly<Record<number, OnceName>> = { [KIND.tramT3]: 'trambell', [KIND.tramHead]: 'trambell15', [KIND.tram52Head]: 'trambell52', [KIND.tramT6]: 'trambell', [KIND.tram14Head]: 'trambell15' }; // prettier-ignore
const REACH_M = 420;
/** A weir is heard this far (it was heard over half the old town: a surf). */
const WEIR_M = 280;
/** Softer than this at the ear: not worth a voice. */
const HUSH = 0.012;

export const heardAt = (e: Emitter, ear: Ear): number =>
  e.round ? e.gain : (e.gain * e.near) / Math.max(e.near, Math.hypot(e.x - ear.x, e.y - ear.y, e.z - ear.z));

const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** How much a tram's wheels squeal: from curves of 45 m radius on, fully at 22 m; wet rails hardly do. */
export function squeal(bend: number, v: number, rain: number): number {
  const tight = Math.min(1, Math.max(0, (bend - 1 / 45) / (1 / 22 - 1 / 45)));
  return tight * Math.min(1, v / 3) * (1 - 0.8 * Math.min(1, rain));
}

const CALL: Partial<Record<Species, [BirdName, number, number]>> = {
  gull: ['gull', 0.5, 7],
  mallard: ['duck', 0.35, 14],
  pigeon: ['pigeon', 0.22, 11],
  rook: ['rook', 0.5, 5],
  jackdaw: ['jackdaw', 0.4, 6],
  swift: ['swift', 0.35, 5],
};
/** The call of a kind of bird: [sound, loudness at 6 m, seconds between calls of a flock of ten]. */
export const birdCall = (s: Species): [BirdName, number, number] | null => CALL[s] ?? null;

export class Emitters {
  /** The picked ones of this moment, loudest first. */
  readonly out: Emitter[] = [];
  private readonly all: Emitter[] = [];
  /** Per agent id: where it was (x, z), when, the way it faced, and how much its wheels squeal (0–1). */
  private readonly last = new Map<number, [number, number, number, number, number]>();
  private t = 0;

  private add(
    key: string,
    sound: LoopName,
    x: number,
    y: number,
    z: number,
    gain: number,
    near: number,
    rate = 1,
  ): void {
    if (gain > 0) this.all.push({ key, sound, x, y, z, gain, near, rate, heard: 0 });
  }

  private air(sound: LoopName, gain: number): void {
    if (gain > 0) this.all.push({ key: sound, sound, x: 0, y: 0, z: 0, gain, near: 1, rate: 1, round: true, heard: 0 }); // prettier-ignore
  }

  /** Looks round; `dt`: seconds since the last look. */
  look(w: SoundWorld, ear: Ear, dt: number): readonly Emitter[] {
    this.all.length = 0;
    this.t += dt;
    this.traffic(w, ear, dt);
    this.river(w, ear);
    for (const f of w.fairs) {
      if (f.busy <= 0) continue;
      const y = w.ground(f.x, f.z) + 2;
      if (Number.isNaN(y)) continue;
      const party = f.kind !== 'xmas' && f.kind !== 'easter' && f.kind !== 'carp' && f.kind !== 'market';
      if (f.kind === 'xmas' || f.kind === 'easter')
        this.add(`fair-${f.id}`, 'musicbox', f.x, y, f.z, 0.3 * f.busy, 10);
      else if (party) this.add(`fair-${f.id}`, 'stage', f.x, y, f.z, 0.45 * f.busy, 14);
    }
    for (const f of w.fires)
      this.add(`fire-${f.id}`, 'fire', f.x, w.ground(f.x, f.z) + 8, f.z, 0.7 * f.heat, 14);
    for (const f of w.works) this.add(`works-${f.id}`, 'works', f.x, w.ground(f.x, f.z) + 1, f.z, 0.5, 10);
    for (const f of w.air)
      this.add(
        `air-${f.id}`,
        f.sound,
        f.x,
        f.y,
        f.z,
        (f.sound === 'jet' ? 0.55 : 0.8) * f.power,
        f.sound === 'jet' ? 300 : 45,
      );
    // rain and wind are all round the listener, wherever the camera goes; less rain is heard high above
    const near = 1 / (1 + ear.over / 90);
    const heavy = Math.min(1, w.rain / 8);
    if (w.rain > 0.05) {
      this.air('drizzle', 0.2 * Math.min(1, 0.35 + w.rain / 2) * (1 - 0.7 * heavy) * near);
      this.air('rain', 0.34 * heavy ** 0.7 * (0.35 + 0.65 * near));
    }
    this.air('wind', 0.22 * (Math.min(1, Math.max(0, (w.wind - 2.5) / 13)) + Math.min(0.2, ear.over / 1500)));
    return this.pick(ear);
  }

  private traffic(w: SoundWorld, ear: Ear, dt: number): void {
    const A = w.agents;
    for (let s = 0; s < A.n; s++) {
      const id = A.id[s]!;
      if (!id || A.presence[s]! < 0.3 || A.flags[s]! & FLAG_UNDERGROUND) continue;
      const [x, y, z] = [A.pos[4 * s]!, A.pos[4 * s + 1]!, A.pos[4 * s + 2]!];
      if (Math.abs(x - ear.x) > REACH_M || Math.abs(z - ear.z) > REACH_M) continue;
      const k = A.kind[s]!;
      if (isPedKind(k)) {
        if (k === KIND.ped + 12 && (A.flags[s]! & POSE_MASK) >> POSE_SHIFT === 1) {
          this.add(`busker-${id}`, 'guitar', x, y + 1, z, 0.45, 7);
          continue;
        }
        continue;
      }
      if (A.flags[s]! & FLAG_PARKED || (k >= KIND.sigCarRed && k <= KIND.sigPedDark) || (k >= KIND.sigLeftRed && k <= KIND.sigRightDark)) continue; // prettier-ignore
      const was = this.last.get(id);
      const v = was && dt > 0 ? Math.min(25, Math.hypot(x - was[0], z - was[1]) / dt) : 0;
      const h = A.pos[4 * s + 3]!;
      if (was) {
        const bend = v > 1 && dt > 0 ? Math.abs(wrap(h - was[3])) / dt / v : 0;
        was[4] += (squeal(bend, v, w.rain) - was[4]) * Math.min(1, dt * 2.5);
        [was[0], was[1], was[2], was[3]] = [x, z, this.t, h];
      } else this.last.set(id, [x, z, this.t, h, 0]);
      const tram =
        k === KIND.tramHead ||
        k === KIND.tramT3 ||
        k === KIND.tram52Head ||
        k === KIND.tramT6 ||
        k === KIND.tram14Head ||
        k === KIND.trainHead;
      const go = Math.min(1, v / 9);
      if (tram) {
        this.add(`v${id}`, k === KIND.trainHead ? 'train' : 'tram', x, y + 1, z, 0.75 * go, 9, 0.8 + 0.35 * go); // prettier-ignore
        if (go > 0) this.all.at(-1)!.bell = BELL[k];
        const q = was && k !== KIND.trainHead ? was[4] : 0;
        // (each car body has a pitch of its own)
        if (q > 0.03) this.add(`q${id}`, 'squeal', x, y + 0.3, z, 0.3 * q, 9, 0.88 + 0.03 * (id % 9));
      } else if (
        isCarKind(k) ||
        k === KIND.taxi ||
        k === KIND.van ||
        k === KIND.police ||
        k === KIND.motorcycle ||
        k === KIND.moped
      )
        this.add(`v${id}`, 'car', x, y + 1, z, 0.08 + 0.32 * go, 7, 0.8 + 0.4 * go);
      else if (k === KIND.fireEngine || k === KIND.ladder || k === KIND.ambulance) {
        this.add(`v${id}`, 'heavy', x, y + 1, z, 0.3 + 0.2 * go, 8);
        // the horn sounds on the way to a call; at the scene it is off
        if (v > 4) this.add(`s${id}`, 'siren', x, y + 3, z, 0.6, 20);
      } else if (
        (k >= KIND.truck && k <= KIND.trolleybus) ||
        (k >= KIND.truck35 && k <= KIND.tow) ||
        k === KIND.washer
      )
        this.add(`v${id}`, 'heavy', x, y + 1, z, 0.2 + 0.35 * go, 8, 0.85 + 0.3 * go);
      if (k === KIND.sweeper) this.add(`b${id}`, 'brush', x, y + 0.2, z, 0.5 * Math.min(1, v / 1.2), 7);
    }
    if (this.last.size > 2000) for (const [id, p] of this.last) if (this.t - p[2] > 5) this.last.delete(id);
  }

  private river(w: SoundWorld, ear: Ear): void {
    let best: { x: number; y: number; z: number; id: string } | null = null;
    let d = WEIR_M;
    for (const p of w.weirs) {
      const e = Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z);
      if (e < d) [best, d] = [p, e];
    }
    if (best)
      this.add(
        `weir-${best.id}`,
        'weir',
        best.x,
        best.y,
        best.z,
        0.34 * Math.min(1, (3 * (WEIR_M - d)) / WEIR_M),
        12,
      );
    const R = w.river;
    let k = -1;
    let n = 160 * 160;
    if (R)
      for (let i = 0; i < R.length; i += 3) {
        const e = (R[i]! - ear.x) ** 2 + (R[i + 1]! - ear.y) ** 2 + (R[i + 2]! - ear.z) ** 2;
        if (e < n) [k, n] = [i, e];
      }
    if (k >= 0) this.add('river', 'river', R![k]!, R![k + 1]!, R![k + 2]!, 0.1, 9);
    for (const b of w.boats) {
      if (b.up < 0.3 || b.f.size[0] < 6 || b.f.model === 'electric' || b.f.model === 'shell') continue;
      const go = Math.min(1, b.v / 2.5);
      this.add(`boat-${b.f.id}-${b.speed}`, b.f.model === 'steamer' ? 'paddle' : 'motor', b.x, b.y + 1, b.z, 0.12 + 0.3 * go, 12, 0.8 + 0.3 * go); // prettier-ignore
    }
  }

  private pick(ear: Ear): readonly Emitter[] {
    const { all, out } = this;
    // (over a tile that is still loading the ground is unknown, and so is the place of a fire there: Web Audio
    // throws at such a number, and one of them mixed up the order of all the others)
    for (const e of all) {
      const h = heardAt(e, ear);
      e.heard = Number.isFinite(h) ? h : 0;
    }
    all.sort((a, b) => b.heard - a.heard);
    out.length = 0;
    const left = new Map<SoundName, number>(BUSY);
    for (const e of all) {
      if (out.length >= MAX_VOICES || e.heard < HUSH) break;
      const c = left.get(e.sound);
      if (c === 0) continue;
      if (c !== undefined) left.set(e.sound, c - 1);
      out.push(e);
    }
    return out;
  }
}
