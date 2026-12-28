import { getMoonPosition, getPosition } from 'suncalc';
import { ORIGIN } from './coords';

const DEG = Math.PI / 180;

export interface SunState {
  altitudeDeg: number;
  /** Clockwise from true north. */
  azimuthDeg: number;
  /** Unit vector towards the sun in scene axes (x east, y up, z = -north). */
  dir: [number, number, number];
}

/** Real sun position for Prague. suncalc 2.x returns degrees, azimuth clockwise from north. */
export function sunAt(date: Date, lat: number = ORIGIN.lat, lon: number = ORIGIN.lon): SunState {
  return stateOf(getPosition(date, lat, lon));
}

/** ... and the moon's. Its phase follows from where the sun is. */
export function moonAt(date: Date, lat: number = ORIGIN.lat, lon: number = ORIGIN.lon): SunState {
  return stateOf(getMoonPosition(date, lat, lon));
}

function stateOf(p: { altitude: number; azimuth: number }): SunState {
  const alt = p.altitude * DEG;
  const az = p.azimuth * DEG;
  const cosAlt = Math.cos(alt);
  const east = cosAlt * Math.sin(az);
  const north = cosAlt * Math.cos(az);
  return { altitudeDeg: p.altitude, azimuthDeg: p.azimuth, dir: [east, Math.sin(alt), -north] };
}
