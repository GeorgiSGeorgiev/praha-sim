// Runtime coordinate frame: Transverse Mercator centred on Old Town Square (true-north axes).
// Keep ORIGIN / LOCAL_PROJ identical to pipeline/prague_pipeline/areas.py (checked by tests).
// Scene axes: x = east, y = up, z = -north (metres).

export const ORIGIN = { lat: 50.0875, lon: 14.4212 } as const;
export const LOCAL_PROJ =
  '+proj=tmerc +lat_0=50.0875 +lon_0=14.4212 +k=1 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
export const TILE_SIZE = 1000;

const A = 6378137; // GRS80 semi-major axis
const F = 1 / 298.257222101;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const DEG = Math.PI / 180;
const LAT0 = ORIGIN.lat * DEG;
const LON0 = ORIGIN.lon * DEG;

function meridianArc(phi: number): number {
  const e4 = E2 * E2;
  const e6 = e4 * E2;
  return (
    A *
    ((1 - E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * E2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi))
  );
}
const M0 = meridianArc(LAT0);

export interface LocalPoint {
  x: number;
  z: number;
}

/** WGS84 → local frame (Snyder TM series, k0 = 1). Millimetre accuracy within ~30 km of the origin. */
export function wgs84ToLocal(lat: number, lon: number): LocalPoint {
  const phi = lat * DEG;
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const tan = Math.tan(phi);
  const n = A / Math.sqrt(1 - E2 * sin * sin);
  const t = tan * tan;
  const c = EP2 * cos * cos;
  const a = (lon * DEG - LON0) * cos;
  const a2 = a * a;
  const x =
    n * (a + ((1 - t + c) * a2 * a) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * EP2) * a2 * a2 * a) / 120);
  const north =
    meridianArc(phi) -
    M0 +
    n *
      tan *
      (a2 / 2 +
        ((5 - t + 9 * c + 4 * c * c) * a2 * a2) / 24 +
        ((61 - 58 * t + t * t + 600 * c - 330 * EP2) * a2 * a2 * a2) / 720);
  return { x, z: -north };
}

/** Local frame → WGS84 by fixed-point iteration on the forward transform (sub-millimetre near Prague). */
export function localToWgs84(x: number, z: number): { lat: number; lon: number } {
  const north = -z;
  let lat = ORIGIN.lat + north / 111_200;
  let lon = ORIGIN.lon + x / (111_320 * Math.cos(lat * DEG));
  for (let i = 0; i < 8; i++) {
    const p = wgs84ToLocal(lat, lon);
    lat += (north + p.z) / 111_200;
    lon += (x - p.x) / (111_320 * Math.cos(lat * DEG));
  }
  return { lat, lon };
}

/** Tile index for a local position (tiles are TILE_SIZE squares anchored at the origin). */
export function tileOf(x: number, z: number): { tx: number; tz: number } {
  return { tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) };
}
