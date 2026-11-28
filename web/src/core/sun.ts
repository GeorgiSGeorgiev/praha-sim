import { getPosition } from 'suncalc';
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
  const p = getPosition(date, lat, lon);
  const alt = p.altitude * DEG;
  const az = p.azimuth * DEG;
  const cosAlt = Math.cos(alt);
  const east = cosAlt * Math.sin(az);
  const north = cosAlt * Math.cos(az);
  return { altitudeDeg: p.altitude, azimuthDeg: p.azimuth, dir: [east, Math.sin(alt), -north] };
}
