// People at leisure on the big lawns of the parks: a kick-about, a flying disc between two, yoga on mats, children
// chasing each other, dogs let off the lead where a park has a dog meadow. Which park, and that dogs run at Psí
// louka, is known (data/curated/parks); how many groups there are, where on a lawn and when is an estimate. Only
// drawn near the camera (render/parks); the simulation knows nothing of them. No three.js.
import { wgs84ToLocal } from './coords';
import { Rng } from './rng';

export const PLAY = { ball: 0, disc: 1, yoga: 2, tag: 3, dogs: 4, skate: 5 } as const;
type Play = (typeof PLAY)[keyof typeof PLAY];

/** Room a group needs (m round its middle) and how many people it is. */
export const ROOM_M = [13, 9, 6, 9, 15, 8] as const;
export const PEOPLE = [8, 2, 7, 5, 5, 6] as const;
export const DOGS = 6;

export interface PlayGround {
  id: string;
  x: number;
  z: number;
  /** Groups are looked for within this (m). */
  r: number;
  groups: readonly Play[];
}

function ground(id: string, lat: number, lon: number, r: number, groups: readonly Play[]): PlayGround {
  const p = wgs84ToLocal(lat, lon);
  return { id, x: p.x, z: p.z, r, groups };
}

const { ball, disc, yoga, tag, dogs, skate } = PLAY;
export const GROUNDS: readonly PlayGround[] = [
  ground('psi-louka', 50.105698, 14.409537, 45, [dogs]),
  ground('stromovka-west', 50.1066, 14.4118, 170, [ball, disc, yoga]),
  ground('stromovka-ponds', 50.1072, 14.4188, 180, [disc, yoga, tag, disc]),
  ground('stromovka-east', 50.1078, 14.4248, 200, [ball, tag, yoga, disc]),
  ground('letna', 50.09503, 14.41895, 420, [ball, disc, yoga, disc, tag, ball]),
  // (the paved plateau round the Metronome)
  ground('letna-metronome', 50.0948, 14.416, 45, [skate]),
  ground('riegrovy', 50.0806, 14.4419, 190, [disc, yoga, tag]),
  ground('petrin', 50.0838, 14.3985, 300, [disc, yoga, tag]),
  ground('vysehrad', 50.0646, 14.4185, 200, [disc, tag]),
  ground('kampa', 50.0842, 14.4077, 110, [disc, yoga]),
  ground('sarka', 50.0975, 14.328, 260, [disc, tag]),
];

export interface Group {
  play: Play;
  x: number;
  z: number;
  /** Its own number (0–1): its clock, its colours, whether it is one of the first to come. */
  seed: number;
}

/** Places for the groups of a park on open grass, apart from each other. `open`: free grass at a point, paving for skaters. */
export function settle(g: PlayGround, open: (x: number, z: number, play: Play) => boolean): Group[] {
  const rng = new Rng(Math.abs(Math.round(g.x * 13 + g.z * 7)) + 1);
  const out: Group[] = [];
  for (const play of g.groups) {
    const room = ROOM_M[play];
    for (let k = 0; k < 90; k++) {
      const a = rng.next() * 2 * Math.PI;
      const d = g.r * Math.sqrt(rng.next());
      const [x, z] = [g.x + d * Math.cos(a), g.z + d * Math.sin(a)];
      let free =
        open(x, z, play) && out.every((o) => Math.hypot(o.x - x, o.z - z) > room + ROOM_M[o.play] + 4);
      for (let q = 0; q < 16 && free; q++) {
        const [t, r] = [(q * Math.PI) / 8, room * (q & 1 ? 1 : 0.55)];
        free = open(x + r * Math.cos(t), z + r * Math.sin(t), play);
      }
      if (!free) continue;
      out.push({ play, x, z, seed: rng.next() });
      break;
    }
  }
  return out;
}

export interface Sky {
  /** 0 at sunrise, 1 at sunset; °C; mm/h; m/s. */
  day: number;
  temp: number;
  rain: number;
  wind: number;
}

/** Share of the groups that are out: none at night and in the rain, few in the cold. */
export function outNow(s: Sky, play: Play): number {
  if (s.rain > 0.1 || s.day < 0.04 || s.day > 0.98) return 0;
  const warm = Math.min(1, Math.max(0, (s.temp - (play === PLAY.yoga ? 14 : 6)) / 8));
  if (play === PLAY.dogs) return 1;
  if (play === PLAY.skate) return warm; // (till the sun goes down)
  if (play === PLAY.yoga && s.day > 0.35 && s.day < 0.75) return 0.3 * warm; // mornings and evenings
  return warm * (s.wind > 9 ? 0.3 : 1) * (s.day < 0.3 ? 0.5 : 1);
}

export interface Mover {
  x: number;
  z: number;
  h: number;
  /** m/s. */
  v: number;
}

const now = { x: 0, z: 0 };
const soon = { x: 0, z: 0 };
/** The way of `roam`: they slow down and speed up again. */
function way(s: number, p: number, w: number, r: number, out: { x: number; z: number }): void {
  const u = s * w + 0.55 * Math.sin(s * w * 1.3 + p) + p;
  out.x = r * (0.56 * Math.cos(u) + 0.3 * Math.cos(2.3 * u + p * 1.7));
  out.z = r * (0.56 * Math.sin(u) + 0.3 * Math.sin(1.7 * u + p));
}

/** Where somebody running about is at `t` (s): `k`: who, `r`: how far from the middle, `v`: about how fast. */
export function roam(t: number, k: number, seed: number, r: number, v: number, out: Mover): void {
  const p = k * 2.399 + seed * 40;
  const w = v / (r * 1.15);
  way(t, p, w, r, now);
  way(t + 0.1, p, w, r, soon);
  const { x: ax, z: az } = now;
  const { x: bx, z: bz } = soon;
  out.x = ax;
  out.z = az;
  out.h = Math.atan2(bz - az, bx - ax);
  out.v = Math.hypot(bx - ax, bz - az) / 0.1;
}
