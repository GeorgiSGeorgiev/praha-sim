// The sounds of what drives: rolling, motors, squeal, doors, brakes, bells and sirens, each at its vehicle.
import { Rng } from '../core/rng';
import { isCarKind, isPedKind, KIND } from '../sim/kinds';
import { FLAG_PARKED, FLAG_UNDERGROUND } from '../sim/protocol';
import { HOURLY } from '../sim/traffic/demand';
import { bedAt, doppler } from './mix';
import { heightOf, ramp, type Ear, type Found, type SoundWorld } from './scene';
import type { LoopName, OnceName } from './synth';
import { WHINE_MS } from './vehicles-synth';

/** Each type of tram has its own bell. */
const BELL: Readonly<Record<number, OnceName>> = { [KIND.tramT3]: 'trambell', [KIND.tramHead]: 'trambell15', [KIND.tram52Head]: 'trambell52', [KIND.tramT6]: 'trambell', [KIND.tram14Head]: 'trambell15' }; // prettier-ignore
/** The doors of each type close with its own warning (52T and 14T: taken as the 15T, an estimate). */
const CLOSE: Readonly<Record<number, OnceName>> = { [KIND.tramT3]: 'closet3', [KIND.tramT6]: 'closet3', [KIND.tramHead]: 'close15', [KIND.tram52Head]: 'close15', [KIND.tram14Head]: 'close15', [KIND.trainHead]: 'closetrain' }; // prettier-ignore
/** The warning and the closing take this long (s): so long before it leaves they begin. */
const CLOSE_S = 5.4;
/** How clearly the motors of each type are heard: the 15T has no gears and hums softly (its recording shows no tone). */
const MOTORS: Readonly<Record<number, number>> = { [KIND.tramHead]: 0.45, [KIND.tram52Head]: 0.7 };
/** At a busy stop with ten trams one bell after another would be a fire alarm (s). */
const BELL_REST_S = 20;
const HISS_REST_S = 9;
const REACH_M = 420;
/** Vehicles this near make up the hum of the city (m); this many on the move are its full level. */
const HUM_M = 900;
const HUM_N = 45;
/** What a quiet street hears of the city beyond, as a share of the hour's traffic. */
const BEYOND = 0.2;
/** A siren goes on this long after the blue lights were last told of (s): it does not break off and begin again. */
const SIREN_S = 4;
/** The pitch of motors and sirens follows the speed over this time (s): steps of the simulation are not to be heard. */
const EVEN_S = 1.1;
/** A stop is where a post stands no farther than this from the front of the vehicle (m). */
const STOP_M = 16;

/**
 * The tunes of each service, the ambulance's an estimate (no free recording was found). A vehicle keeps to one: with
 * the city running fast a change every quarter of a minute was a change every few seconds (user 2026-12-28).
 */
const TUNES = {
  police: ['siren', 'sirenwail', 'siren', 'sirenwail', 'sirenhilo'],
  fire: ['sirenfire'],
  ambulance: ['sirenwail', 'siren'],
} satisfies Record<string, LoopName[]>;

const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** How much a tram's wheels squeal: from curves of 45 m radius on, fully at 22 m; wet rails hardly do. */
export function squeal(bend: number, v: number, rain: number): number {
  const tight = Math.min(1, Math.max(0, (bend - 1 / 45) / (1 / 22 - 1 / 45)));
  return tight * Math.min(1, v / 3) * (1 - 0.8 * Math.min(1, rain));
}

/** Where something was at the last look, when, how it faced, its speed, squeal, and how long it has stood. */
interface Was {
  x: number;
  z: number;
  t: number;
  h: number;
  v: number;
  q: number;
  stood: number;
  /** Its fastest since it last stood; it has just come to a stand; it waits to set off. */
  top: number;
  fresh: boolean;
  waits: boolean;
  /** Its doors have closed; how hard it pulls or brakes (0–1). */
  shut: boolean;
  pull: number;
  /** Its speed without the little steps (−1: not known yet); when its blue lights were last on. */
  even: number;
  blue: number;
  /** Its rolling and braking sounds, a little different on each. */
  own: number;
}

export const isTram = (k: number): boolean => k in BELL;
/** The first car of a metro train: heard only where the line runs above ground, inside Nusle Bridge. */
const isMetro = (k: number): boolean => k === KIND.metroA || k === KIND.metroB || k === KIND.metroC;
const isHeavy = (k: number): boolean =>
  (k >= KIND.truck && k <= KIND.trolleybus) || (k >= KIND.truck35 && k <= KIND.tow && k !== KIND.police) || k === KIND.washer; // prettier-ignore
const isSignal = (k: number): boolean =>
  (k >= KIND.sigCarRed && k <= KIND.sigPedDark) || (k >= KIND.sigLeftRed && k <= KIND.sigRightDark);
const isCar = (k: number): boolean =>
  isCarKind(k) || k === KIND.taxi || k === KIND.van || k === KIND.motorcycle || k === KIND.moped;

export class Traffic {
  private readonly last = new Map<number, Was>();
  private readonly rng = new Rng(4201);
  private t = 0;
  private hum = 0;
  /** Before this second no other tram rings. */
  private rung = 0;
  /** … and no other air brake hisses. */
  private hissed = 0;

  look(w: SoundWorld, ear: Ear, dt: number, out: Found): void {
    this.t += dt;
    const A = w.agents;
    let moving = 0;
    const trams: [
      d: number,
      id: number,
      x: number,
      y: number,
      z: number,
      v: number,
      rate: number,
      loud: number,
    ][] = [];
    for (let s = 0; s < A.n; s++) {
      const id = A.id[s]!;
      const k = A.kind[s]!;
      if (!id || A.presence[s]! < 0.3 || A.flags[s]! & (FLAG_UNDERGROUND | FLAG_PARKED)) continue;
      if (isPedKind(k) || isSignal(k)) continue;
      const [x, z, h] = [A.pos[4 * s]!, A.pos[4 * s + 2]!, A.pos[4 * s + 3]!];
      const d = Math.max(Math.abs(x - ear.x), Math.abs(z - ear.z));
      if (d > HUM_M) continue;
      const train = k === KIND.trainHead;
      const tram = isTram(k);
      const heavy = isHeavy(k);
      const rescue = k === KIND.fireEngine || k === KIND.ladder || k === KIND.ambulance;
      const police = k === KIND.police;
      const metro = isMetro(k);
      if (!(train || metro || tram || heavy || rescue || police || isCar(k))) continue;
      const m = this.move(id, x, z, h, dt, w.rain);
      if (m.v > 1.5 && !metro) moving++;
      if (d > REACH_M) continue;
      const y = heightOf(w, s);
      const { v } = m;
      const go = Math.min(1, v / 9);
      const own = 0.94 + 0.12 * m.own;
      // a dull rumble from within the bridge (computed from the sound of trains; an estimate)
      if (metro) {
        out.add(`v${id}`, 'train', x, y, z, 0.32 * go, 12, 0.55 * own);
        continue;
      }
      if (tram || train) {
        if (w.ride !== id)
          out.add(`v${id}`, train ? 'train' : 'tram', x, y + 1, z, (tram ? 0.03 + 0.4 * go : 0.05 + 0.65 * go ** 0.8) * (0.9 + 0.2 * m.own), 9, (0.8 + 0.35 * go) * own); // prettier-ignore
        if (tram) {
          // (someone walks before it now and then)
          if (v > 2 && d < 160 && this.t > this.rung && this.rng.next() < dt / 70) {
            out.once(BELL[k]!, x, y + 1.5, z, 0.3, 9, 0.98 + 0.04 * m.own);
            this.rung = this.t + BELL_REST_S;
          }
          if (m.even > 0.4) trams.push([Math.hypot(x - ear.x, z - ear.z), id, x, y, z, m.even, own * (0.985 + 0.03 * m.own), (MOTORS[k] ?? 1) * (0.45 + 0.55 * m.pull)]);
          // (each car body has a pitch of its own)
          if (m.q > 0.03) out.add(`q${id}`, 'squeal', x, y + 0.3, z, 0.24 * m.q, 9, 0.88 + 0.03 * (id % 9));
        }
      } else if (isCar(k) || police) {
        const two = k === KIND.motorcycle || k === KIND.moped;
        // wet streets: the tyres hiss, one car after another as the road gets wet; snow swallows them
        const wet = w.wet > 0.3 + 0.05 * (id % 7) && w.snow < 1;
        const sound = wet && !two ? 'carwet' : two ? 'car2' : id % 3 === 0 ? 'car' : id % 3 === 1 ? 'car2' : 'car3'; // prettier-ignore
        const roll = (0.05 + 0.33 * go) * (wet ? 0.8 : 1) * (1 - 0.35 * ramp(w.snow, 1, 6));
        out.add(`v${id}`, sound, x, y + 1, z, roll * (0.85 + 0.3 * m.own), 7, (0.8 + 0.4 * go) * own * (two ? 1.5 : 1)); // prettier-ignore
      } else out.add(`v${id}`, 'heavy', x, y + 1, z, (0.18 + 0.33 * go) * (0.85 + 0.3 * m.own), 8, (0.85 + 0.3 * go) * own); // prettier-ignore
      if (k === KIND.sweeper) out.add(`b${id}`, 'brush', x, y + 0.2, z, 0.4 * Math.min(1, v / 1.2), 7);
      if (rescue || police) this.siren(w, ear, out, id, police ? 'police' : k === KIND.ambulance ? 'ambulance' : 'fire', x, y, z, h, m); // prettier-ignore
      if (tram || heavy) this.stop(w, out, m, k, x, y, z);
      if (tram || train) this.close(w, out, m, id, k, x, y, z);
    }
    // the motors sing only on the two nearest trams: more of them would be a choir
    trams.sort((a, b) => a[0] - b[0]);
    for (const [, id, x, y, z, v, own, loud] of trams.slice(0, 2))
      out.add(`w${id}`, 'whine', x, y + 0.8, z, 0.15 * loud * ramp(v, 0.3, 4), 8, Math.max(0.1, v / WHINE_MS) * own); // prettier-ignore
    this.city(w, ear, dt, moving, out);
    this.ride(w, out);
    if (this.last.size > 2000) for (const [id, p] of this.last) if (this.t - p.t > 5) this.last.delete(id);
  }

  private move(id: number, x: number, z: number, h: number, dt: number, rain: number): Was {
    let m = this.last.get(id);
    if (!m) {
      m = { x, z, t: this.t, h, v: 0, q: 0, stood: 0, top: 0, fresh: false, waits: false, shut: false, pull: 0, even: -1, blue: -1e9, own: ((id * 2654435761) >>> 0) / 4294967296 }; // prettier-ignore
      this.last.set(id, m);
      return m;
    }
    if (dt <= 0) return m;
    const v = Math.min(25, Math.hypot(x - m.x, z - m.z) / dt);
    const bend = v > 1 ? Math.abs(wrap(h - m.h)) / dt / v : 0;
    m.q += (squeal(bend, v, rain) - m.q) * Math.min(1, dt * 2.5);
    m.v += (v - m.v) * Math.min(1, dt * 6 + 0.4);
    const was = m.even < 0 ? v : m.even;
    m.even = was + (v - was) * Math.min(1, dt / EVEN_S);
    m.pull += (Math.min(1, Math.abs(m.even - was) / dt / 0.6) - m.pull) * Math.min(1, dt / 1.2);
    m.stood = m.v < 0.25 ? m.stood + dt : 0;
    m.top = Math.max(m.top, m.v);
    [m.x, m.z, m.t, m.h] = [x, z, this.t, h];
    return m;
  }

  /** It has come to a stand, or sets off again. */
  private stop(w: SoundWorld, out: Found, m: Was, k: number, x: number, y: number, z: number): void {
    const bus = k === KIND.bus || k === KIND.trolleybus;
    if (m.stood > 0 && m.top > 4) {
      m.top = 0;
      m.fresh = true;
      // (in a queue they come to a stand again and again: not every one is to hiss)
      if (!isTram(k) && this.t > this.hissed) {
        out.once('airbrake', x, y + 0.6, z, 0.2, 7, 0.92 + 0.16 * m.own);
        this.hissed = this.t + HISS_REST_S;
      }
    }
    // (few trams have a wait in their timetable: most stand for a moment only)
    if (m.stood <= 0.25) {
      if (m.waits && m.v > 0.8) {
        m.waits = false;
        if (isTram(k) && this.t > this.rung && this.rng.next() < 0.4) {
          out.once(BELL[k]!, x, y + 1.5, z, 0.3, 9, 0.98 + 0.04 * m.own);
          this.rung = this.t + BELL_REST_S;
        }
      }
      return;
    }
    m.waits = true;
    if (m.fresh && (bus || isTram(k)) && atStop(w.stops, x, z))
      out.once('doors', x, y + 1, z, 0.2, 6, 0.93 + 0.14 * m.own);
    m.fresh = false;
  }

  /** Its doors close, with their warning, just before it leaves. */
  private close(
    w: SoundWorld,
    out: Found,
    m: Was,
    id: number,
    k: number,
    x: number,
    y: number,
    z: number,
  ): void {
    if (m.stood === 0) m.shut = false;
    if (m.shut) return;
    for (let i = 0; i + 1 < w.leaving.length; i += 2)
      if (w.leaving[i] === id && w.leaving[i + 1]! <= CLOSE_S + 0.6) {
        m.shut = true;
        out.once(CLOSE[k]!, x, y + 1.2, z, k === KIND.trainHead ? 0.3 : 0.24, 7);
      }
  }

  private siren(
    w: SoundWorld,
    ear: Ear,
    out: Found,
    id: number,
    who: keyof typeof TUNES,
    x: number,
    y: number,
    z: number,
    h: number,
    m: Was,
  ): void {
    // prettier-ignore
    if (w.blue.includes(id)) m.blue = this.t;
    if (this.t - m.blue > SIREN_S) return;
    const tunes = TUNES[who];
    const tune = tunes[id % tunes.length]!;
    const d = Math.hypot(x - ear.x, z - ear.z) || 1;
    const nearer = (Math.max(0, m.even) * (Math.cos(h) * (ear.x - x) + Math.sin(h) * (ear.z - z))) / d;
    out.add(`s${id}`, tune, x, y + 2.5, z, 0.45, 20, doppler(nearer) * (0.99 + 0.02 * m.own));
  }

  /** The hum of the streets farther off: as busy as they are; from high up as the hour has it. */
  private city(w: SoundWorld, ear: Ear, dt: number, moving: number, out: Found): void {
    this.hum += (Math.min(1, moving / HUM_N) - this.hum) * Math.min(1, dt / 4);
    const h = Math.floor(w.hour) % 24;
    const by = HOURLY[h]! + (HOURLY[(h + 1) % 24]! - HOURLY[h]!) * (w.hour % 1);
    const level = w.agents.n ? Math.max(this.hum, by * (BEYOND + (1 - BEYOND) * ramp(ear.over, 50, 250))) : 0;
    out.bed('city', 0.14 * Math.sqrt(level) * bedAt(ear.over) * (1 - 0.3 * ramp(w.snow, 1, 6)), 3);
  }

  /** On board: the saloon of the tram, louder as it goes. */
  private ride(w: SoundWorld, out: Found): void {
    const m = w.ride ? this.last.get(w.ride) : undefined;
    out.bed('traminside', m ? 0.07 + 0.14 * Math.min(1, m.v / 9) : 0, 0.8);
  }
}

export function atStop(stops: Float32Array | null, x: number, z: number): boolean {
  if (stops)
    for (let i = 0; i < stops.length; i += 2)
      if (Math.abs(stops[i]! - x) < STOP_M && Math.abs(stops[i + 1]! - z) < STOP_M) return true;
  return false;
}
