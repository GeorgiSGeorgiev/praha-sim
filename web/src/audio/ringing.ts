// The towers: turns what begins to ring (core/bells.ts) into single strokes and recordings, each at its moment. They
// wait in a queue and are handed to the player shortly before they are due, so a pause holds them too.
import type { Ring } from '../core/bells';
import { Rng } from '../core/rng';
import type { AnySound } from './scene';

/** What the queue needs of the player. */
export interface Tower {
  play(name: string, x: number, y: number, z: number, gain: number, near: number, after: number, hz?: number, rate?: number): boolean; // prettier-ignore
  /** Neither a recording nor a computer-made sound of this name can be had. */
  missing(name: string): boolean;
}

interface Stroke {
  at: number;
  name: string;
  hz?: number;
  gain: number;
  rate: number;
  x: number;
  y: number;
  z: number;
  near: number;
  /** Still worth playing this late (s). */
  late: number;
  /** What rings if the recording cannot be had. */
  instead?: () => void;
}
/** Strokes go to the player this long before they are due (s). */
const AHEAD = 0.4;
/** Seconds between the strokes of the hour bell of the clock, and of Loreto's: measured on recordings. */
const ORLOJ_S = 3.85;
const LORETA_S = 2.2;
/** Recorded single strokes and their strike notes (Hz): St Adalbert's and the hour bell of the Loreto. */
const STROKES: readonly (readonly [AnySound, number])[] = [
  ['strokea', 590],
  ['loretahour', 557],
];
/** A stroke is played down to about half its pitch: lower notes, and the small bells of a carillon, are computed (metal.ts). */
const REAL_HZ = [285, 640] as const;
/** Death rings this long before the cock crows and the hours are counted (s). */
const DEATH_S = 30;

export class Ringing {
  private readonly queue: Stroke[] = [];
  private readonly rng = new Rng(1410);
  private t = 0;

  constructor(private readonly tower: Tower) {}

  get waiting(): number {
    return this.queue.length;
  }

  clear(): void {
    this.queue.length = 0;
  }

  /** `y`: height of the bells. */
  begin(r: Ring, y: number): void {
    const { who } = r;
    const P = { x: who.x, y, z: who.z, near: who.reach / 12 };
    const add = (name: string, after: number, gain: number, hz?: number, rate = 1, late = 1, instead?: () => void): void => void this.queue.push({ at: this.t + after, name, hz, gain, rate, late, instead, ...P }); // prettier-ignore
    const bell = (hz: number, after: number, gain: number): void => {
      const g = gain * this.rng.range(0.85, 1);
      const made = (): void => add(`bell${hz}`, after, g, hz);
      const [name, of] = STROKES[Math.round(hz) % STROKES.length]!;
      // the bells of a common church ring from recorded strokes, each bell at its own pitch; the others are computed
      if (hz < REAL_HZ[0] || hz > REAL_HZ[1] || who.kind === 'fanfare') made();
      else add(name, after, g * 0.95, undefined, hz / of, 1, made);
    };
    const clip = (name: AnySound, after: number, gain: number, instead?: () => void): void =>
      add(name, after, gain, undefined, 1, 4, instead);
    const swing = (): void =>
      r.bells.forEach((i, k) => {
        const hz = who.hz[i]!;
        // each bell swings at its own pace, the heavy ones slower; the small ones begin
        const every = 0.9 + 110 / hz + 0.05 * k;
        const from = (r.bells.length - 1 - k) * 1.5;
        for (let t = from, n = 0; t < r.s; t += every, n++) {
          // it is pulled up over a few swings and runs down at the end; the clapper falls a little unevenly
          const swell = Math.min(1, 0.35 + 0.16 * n, 0.25 + (0.2 * (r.s - t)) / every);
          bell(hz, t + (n % 2 ? 0.06 * every : 0) + this.rng.range(-0.02, 0.02) * every, 0.6 * swell);
        }
      });
    if (r.strike) {
      // the hour, counted by the deepest bell alone
      for (let k = 0; k < ((r.hour + 11) % 12) + 1; k++) bell(Math.min(...who.hz), 1.7 * k, 0.32);
      return;
    }
    if (r.clip) return clip(r.clip, 0, 0.7, swing);
    if (who.kind === 'bell') return swing();
    if (who.kind === 'fanfare') {
      [0, 1, 2, 1, 2, 3, 2, 3].forEach((n, k) => bell(who.hz[n]!, k * 0.45, 0.25));
      return;
    }
    if (who.kind === 'siren') return clip('sirentest', 0, 0.55);
    if (who.kind === 'orloj') {
      // Death pulls the rope, the apostles pass, the cock crows, and the tower counts the hours of the day
      for (let t = 0; t < DEATH_S; t += this.rng.range(0.62, 1.05))
        add('deathbell', t, 0.18 * this.rng.range(0.6, 1), undefined, this.rng.range(0.995, 1.005));
      add('cock', DEATH_S + 1.5, 0.32, undefined, 1, 2);
      for (let k = 0; k < r.hour; k++) add('hourbell', DEATH_S + 8 + k * ORLOJ_S, 0.75);
      return;
    }
    // a carillon: at the Loreto four strokes for the quarters, then the hour, then a tune of our own
    let from = 0;
    if (who.id === 'loreta') {
      for (let k = 0; k < 4; k++) clip('loretaquarter', k * LORETA_S, 0.4);
      from = 4 * LORETA_S + 0.8;
      const n = ((r.hour + 11) % 12) + 1;
      for (let k = 0; k < n; k++) clip('loretahour', from + k * LORETA_S, 0.45);
      from += n * LORETA_S + 2;
    }
    for (let t = 0, k = 0; t < r.s; t += 0.55, k++)
      bell(who.hz[(k * 3 + ((k / 4) | 0)) % who.hz.length]!, from + t, k % 4 ? 0.22 : 0.3);
  }

  /** Every look, `dt` seconds of real time after the last. */
  update(dt: number): void {
    this.t += dt;
    const Q = this.queue;
    for (let i = Q.length - 1; i >= 0; i--) {
      const s = Q[i]!;
      const left = s.at - this.t;
      if (left > AHEAD) continue;
      if (s.instead && this.tower.missing(s.name)) {
        Q.splice(i, 1);
        s.instead();
        continue;
      }
      // (still being made or fetched: again at the next look, until it would come too late)
      if (this.tower.play(s.name, s.x, s.y, s.z, s.gain, s.near, Math.max(0, left), s.hz, s.rate) || left < -s.late) Q.splice(i, 1); // prettier-ignore
    }
  }
}
