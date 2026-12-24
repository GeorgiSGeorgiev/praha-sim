// Aircraft that can be seen from the centre (data/curated/aviation.A1.yaml). No runway line crosses the area:
// arrivals to runway 24 pass about 4 km north of it, those to runway 30 about 6 km south-west, on a 3° glide
// path. Which runway a day uses follows the published shares (estimate for a normal year). The air ambulance
// lands on the lawn of Zítkovy sady for the General University Hospital; how often is an estimate.
// Pure functions of time; no Three.js here.
import { wgs84ToLocal } from './coords';

interface Runway {
  x: number;
  z: number;
  /** True heading of the runway (degrees), height of its threshold (m AMSL). */
  heading: number;
  elev: number;
}
const rw = (lat: number, lon: number, heading: number, elev: number): Runway => ({ ...wgs84ToLocal(lat, lon), heading, elev }); // prettier-ignore
export const RUNWAYS = {
  '06': rw(50.101836, 14.2263, 65, 366.4),
  '24': rw(50.11595, 14.273367, 245, 352.8),
  '12': rw(50.108011, 14.245367, 127, 353.6),
  '30': rw(50.090467, 14.281672, 307, 375.5),
} as const;
export type RunwayId = keyof typeof RUNWAYS;

/** Share of the days that use each direction (estimate, `lkpr-runway-use-normal-year`). */
export const USE: readonly [RunwayId, number][] = [
  ['24', 0.66],
  ['06', 0.24],
  ['30', 0.08],
  ['12', 0.02],
];
/** Movements an hour (2025): 21.4 by day, 5.2 from 22 to 6; half of them on the side of the city. */
const HOURLY = { day: 21.4 / 2, night: 5.2 / 2 } as const;
const SLOT_S = 3600 / HOURLY.day;
const GLIDE = Math.tan((3 * Math.PI) / 180);
const CLIMB = 0.1;
/** Height over the threshold (m), speeds on final and in the climb (m/s, estimates). */
const RDH_M = 16.5;
const FINAL_MS = 72;
const CLIMB_MS = 88;
/** They come into view and leave it this far from the airport (m). */
const FAR_M = 21_000;
const NEAR_M = 1500;

/** Kinds by their share of the movements (2025): airliner, large airliner, business jet, propeller. */
export const PLANES = [
  { share: 0.856, length: 37.6 },
  { share: 0.034, length: 64 },
  { share: 0.07, length: 16 },
  { share: 0.04, length: 25 },
] as const;

export interface Plane {
  /** Its slot: stays the same for one flight. */
  id: number;
  kind: number;
  x: number;
  y: number;
  z: number;
  /** Direction of flight in the scene (rad, x to z) and climb (rad). */
  h: number;
  pitch: number;
  /** 0–1 at the ends of its way. */
  up: number;
  landing: boolean;
}

/** 0–1 from an integer and a salt. */
function chance(n: number, salt: number): number {
  let t = Math.imul(n ^ (salt * 0x9e3779b1), 0x85ebca6b) >>> 0;
  t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}
function pick(shares: readonly number[], u: number): number {
  let i = 0;
  while (i < shares.length - 1 && u >= shares[i]!) u -= shares[i++]!;
  return i;
}

const USE_SHARES = USE.map((u) => u[1]);
const PLANE_SHARES = PLANES.map((p) => p.share);

export function runwayOf(day: number): RunwayId {
  return USE[pick(USE_SHARES, chance(day, 1))]![0]; // prettier-ignore
}

/** `s`: seconds as things move (not the clock of the day); `hour`: local hour; `day`: days since 1970. */
export function planesAt(s: number, hour: number, day: number, out: Plane[]): Plane[] {
  let n = 0;
  let id = runwayOf(day);
  const night = hour >= 22 || hour < 6;
  if (night && id === '30') id = '24'; // the side runway rests at night
  if (night && id === '12') id = '06';
  const landing = id === '24' || id === '30';
  // departures leave over the other end of the runway
  const R = RUNWAYS[landing ? id : id === '06' ? '24' : '30'];
  const a = ((landing ? RUNWAYS[id].heading : RUNWAYS[id].heading + 180) * Math.PI) / 180;
  // unit vector from the airport out along the line
  const [ox, oz] = [-Math.sin(a), Math.cos(a)];
  const speed = landing ? FINAL_MS : CLIMB_MS;
  const last = Math.floor(s / SLOT_S);
  for (let k = last - 1; k <= last; k++) {
    if (night && chance(k, 2) > HOURLY.night / HOURLY.day) continue;
    const t = s - (k + 0.35 * chance(k, 3)) * SLOT_S;
    const gone = t * speed;
    if (t < 0 || gone > FAR_M - NEAR_M) continue;
    const d = landing ? FAR_M - gone : NEAR_M + gone;
    // (the objects are used again: this runs every frame)
    const p = (out[n++] ??= { id: 0, kind: 0, x: 0, y: 0, z: 0, h: 0, pitch: 0, up: 0, landing });
    p.id = k;
    p.kind = pick(PLANE_SHARES, chance(k, 4));
    p.x = R.x + ox * d;
    p.y = R.elev + (landing ? RDH_M + d * GLIDE : 250 + d * CLIMB);
    p.z = R.z + oz * d;
    p.h = landing ? Math.atan2(-oz, -ox) : Math.atan2(oz, ox);
    p.pitch = landing ? 0.03 : 0.12;
    p.up = Math.min(1, (d - NEAR_M) / 800, (FAR_M - d) / 3000);
    p.landing = landing;
  }
  out.length = n;
  return out;
}

export const HELIPAD = wgs84ToLocal(50.072213, 14.414744);
const BASE = wgs84ToLocal(50.092572, 14.28376);
/** Seconds in, on the ground, out; from how far; at which height it flies (m over the lawn). */
export const HELI = { in: 100, stand: 120, out: 90, from: 4500, high: 230, perDay: 0.35 } as const;
export const HELI_S = HELI.in + HELI.stand + HELI.out;

/** The hour at which it lands today by itself, or −1 (estimate: about every third day, in daylight). */
export function heliHour(day: number): number {
  return chance(day, 7) < HELI.perDay ? 9 + 8 * chance(day, 8) : -1;
}

export interface HeliPose {
  x: number;
  /** Over the lawn. */
  up: number;
  z: number;
  h: number;
  pitch: number;
  /** Rotor speed 0–1, and how much of it is there (it fades far out). */
  rotor: number;
  on: number;
}
const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Where the helicopter is `t` seconds after it set out for the lawn. */
export function heliAt(t: number, o: HeliPose): boolean {
  if (t < 0 || t >= HELI_S) return false;
  const l = Math.hypot(BASE.x - HELIPAD.x, BASE.z - HELIPAD.z);
  const [ux, uz] = [(BASE.x - HELIPAD.x) / l, (BASE.z - HELIPAD.z) / l];
  const leaving = t > HELI.in + HELI.stand;
  // seconds from (or to) the moment it stands on the lawn
  const far = leaving ? t - HELI.in - HELI.stand : Math.max(0, HELI.in - t);
  const span = leaving ? HELI.out : HELI.in;
  // straight up for 14 s, then faster and faster; it comes down more slowly than it rises
  const k = Math.max(0, far - 14) / (span - 14);
  const d = HELI.from * k * k * (1.6 - 0.6 * k);
  o.x = HELIPAD.x + ux * d;
  o.z = HELIPAD.z + uz * d;
  o.up = 34 * smooth(far / 16) + (HELI.high - 34) * smooth((d - 25) / 2200);
  const inward = Math.atan2(-uz, -ux);
  // it turns round while it rises
  o.h = leaving ? inward + Math.PI * smooth((far - 4) / 10) : inward;
  const go = Math.min(1, d / 500) * Math.min(1, k * 4);
  o.pitch = leaving ? -0.12 * go : far < 40 && d > 5 ? 0.09 * go : -0.08 * go;
  const st = t - HELI.in;
  o.rotor = st > 0 && !leaving ? Math.max(0.12, 1 - smooth(st / 25), smooth((st - HELI.stand + 25) / 25)) : 1;
  o.on = Math.min(1, (span - far) / 5);
  return true;
}
