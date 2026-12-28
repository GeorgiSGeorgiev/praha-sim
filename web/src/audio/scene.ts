// What the soundscape reads of the app, and the list a look writes into. Everything in scene metres. No Web Audio.
import type { Boat } from '../core/boats';
import type { Flock } from '../core/birds';
import { FLAG_DRAPE } from '../sim/protocol';
import type { RecordedName } from './recordings';
import type { LoopName, SoundName } from './synth';

export type AnySound = SoundName | RecordedName;

export interface Emitter {
  /** Stays the same while the same thing makes the sound. */
  key: string;
  sound: AnySound;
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
  /** Loudness at the listener, filled in by `pick`. */
  heard: number;
}
/** A single sound that something has just made. */
export interface Shot {
  sound: AnySound;
  x: number;
  y: number;
  z: number;
  gain: number;
  near: number;
  rate: number;
}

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
  /** Building sites where people work now. */
  sites: readonly { id: string; x: number; z: number }[];
  /** Aircraft: a jet, or the helicopter with its rotor 0–1. */
  air: readonly { id: string; sound: 'jet' | 'rotor'; x: number; y: number; z: number; power: number }[];
  /** Jets of water at a fire: where each begins, where it lands, how strong (0–1). */
  jets: readonly { id: number; x: number; y: number; z: number; tx: number; tz: number; on: number }[];
  ground: (x: number, z: number) => number;
  /** Agent ids of the vehicles with blue lights on. */
  blue: readonly number[];
  /** Trams and trains that close their doors now: agent id, seconds until they leave. */
  leaving: readonly number[];
  /** Posts of the tram and bus stops: x, z each. */
  stops: Float32Array | null;
  /** The nearest trees (x, y of the crown, z each), and how many stand round about, the nearer ones counting more. */
  trees: readonly number[];
  woods: number;
  /** Lawn or wood under the listener. */
  green: boolean;
  /** Share of the horizon that houses close off (0–1). */
  walls: number;
  /** The vehicle one rides along with (agent id; 0: none). */
  ride: number;
  /** The murmur of people is wanted. */
  murmur: boolean;
  /** mm/h of rain, m/s of wind, °C, cm of snow lying, how wet the streets are (0–1). */
  rain: number;
  wind: number;
  temp: number;
  snow: number;
  wet: number;
  /** Daylight for the birds that call by day; the sun's way (0 rise, 1 set, beyond by the same measure). */
  day: boolean;
  sun: number;
  month: number;
  hour: number;
}

/** Nothing there, a mild June noon: what the app and the tests fill in. */
export const nowhere = (agents: SoundWorld['agents']): SoundWorld => ({
  agents, boats: [], flocks: [], weirs: [], river: null, fairs: [], fires: [], jets: [], works: [], sites: [], air: [],
  ground: () => 0, blue: [], leaving: [], stops: null, trees: [], woods: 0, green: false, walls: 0, ride: 0, murmur: true,
  rain: 0, wind: 0, temp: 18, snow: 0, wet: 0, day: true, sun: 0.5, month: 6, hour: 12,
}); // prettier-ignore

export interface Ear {
  x: number;
  y: number;
  z: number;
  /** Height of the ear over the ground (m). */
  over: number;
}

/**
 * How high agent `s` stands. On a street the simulation gives the metres over it (FLAG_DRAPE), elsewhere the height
 * itself. NaN while the ground there is not loaded: such a sound waits.
 */
export function heightOf(w: SoundWorld, s: number): number {
  const A = w.agents;
  const y = A.pos[4 * s + 1]!;
  if (!(A.flags[s]! & FLAG_DRAPE)) return y;
  return w.ground(A.pos[4 * s]!, A.pos[4 * s + 2]!) + (y < 10 ? y : 0);
}

/** Trees within this distance make the sound of a park (m). */
export const TREES_M = 90;

/** What a look finds: loops that go on, and single sounds. */
export class Found {
  readonly all: Emitter[] = [];
  readonly shots: Shot[] = [];
  /** Beds: where each is now, so that none ever jumps. */
  private readonly beds = new Map<string, number>();
  private dt = 0;

  begin(dt: number): void {
    this.all.length = this.shots.length = 0;
    this.dt = dt;
  }

  add(
    key: string,
    sound: LoopName | RecordedName,
    x: number,
    y: number,
    z: number,
    gain: number,
    near: number,
    rate = 1,
  ): void {
    // prettier-ignore
    if (gain > 0) this.all.push({ key, sound, x, y, z, gain, near, rate, heard: 0 });
  }

  /** All round the listener. It takes about `s` seconds to reach its new level (the first one at once). */
  bed(sound: LoopName | RecordedName, gain: number, s = 1.5): void {
    const was = this.beds.get(sound);
    let g = gain;
    if (was !== undefined) g = was + (gain - was) * Math.min(1, this.dt / s);
    if (g < 0.0005) g = 0;
    this.beds.set(sound, g);
    if (g > 0) this.all.push({ key: sound, sound, x: 0, y: 0, z: 0, gain: g, near: 1, rate: 1, round: true, heard: 0 }); // prettier-ignore
  }

  once(sound: AnySound, x: number, y: number, z: number, gain: number, near: number, rate = 1): void {
    if (gain > 0) this.shots.push({ sound, x, y, z, gain, near, rate });
  }
}

/** Rises from 0 at `a` to 1 at `b` (or falls, if b < a). */
export const ramp = (x: number, a: number, b: number): number => Math.min(1, Math.max(0, (x - a) / (b - a)));
