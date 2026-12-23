// Coordinates typed into the place search: scene metres (x east, z south, as the coordinates notice
// shows and copies them) or WGS84 latitude and longitude, in the ways maps and reports write them.
import { localToWgs84, wgs84ToLocal, type LocalPoint } from '../core/coords';
import { KIND, type SearchEntry } from './search';

/** Around Prague; anything else is not a pair of degrees here. */
const isLat = (v: number): boolean => v > 49 && v < 51;
const isLon = (v: number): boolean => v > 13 && v < 16;
const NUM = '[-+]?\\d+(?:\\.\\d+)?';

function degrees(a: number, b: number): LocalPoint | null {
  if (isLat(a) && isLon(b)) return wgs84ToLocal(a, b);
  if (isLat(b) && isLon(a)) return wgs84ToLocal(b, a);
  return null;
}

/** The point a query names, or null when it is no pair of coordinates. */
export function parsePoint(query: string): LocalPoint | null {
  const q = query
    .trim()
    .replace(/[−–]/g, '-')
    .replace(/[’′]/g, "'")
    .replace(/[”″]|''/g, '"');
  // labelled scene metres: "x=-315.6 z=-504.4 y=186.2 (50.09, 14.41)", "x -315 z -504", "z: 5, x: 3"
  const x = new RegExp(`(?:^|[^a-z])x\\s*[=:]?\\s*(${NUM})`, 'i').exec(q);
  const z = new RegExp(`(?:^|[^a-z])z\\s*[=:]?\\s*(${NUM})`, 'i').exec(q);
  if (x && z) return { x: Number(x[1]), z: Number(z[1]) };
  // degrees, minutes, seconds: 50°05'19.7"N 14°25'07.9"E
  const dms = [...q.matchAll(/(\d+(?:\.\d+)?)\s*°\s*(?:(\d+(?:\.\d+)?)\s*'\s*)?(?:(\d+(?:\.\d+)?)\s*")?/g)];
  if (dms.length === 2) {
    const [a, b] = dms.map((m) => Number(m[1]) + Number(m[2] ?? 0) / 60 + Number(m[3] ?? 0) / 3600);
    return degrees(a!, b!);
  }
  // two bare numbers with nothing but separators and compass letters round them
  const comma = /^\(?\s*[NE]?\s*(\d+,\d{3,})\s*[NE]?\s*[,;\s]\s*[NE]?\s*(\d+,\d{3,})\s*[NE]?\s*\)?$/i.exec(q);
  if (comma) return degrees(Number(comma[1]!.replace(',', '.')), Number(comma[2]!.replace(',', '.')));
  const pair = new RegExp(
    `^\\(?\\s*[NE]?\\s*(${NUM})\\s*[NE]?\\s*[,;\\s]\\s*[NE]?\\s*(${NUM})\\s*[NE]?\\s*\\)?$`,
    'i',
  );
  const m = pair.exec(q);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return degrees(a, b) ?? { x: a, z: b };
}

/** The search result for typed coordinates, both notations in its name; null outside the map. */
export function pointEntry(
  query: string,
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number },
): SearchEntry | null {
  const p = parsePoint(query);
  if (!p || p.x < bounds.minX || p.x > bounds.maxX || p.z < bounds.minZ || p.z > bounds.maxZ) return null;
  const g = localToWgs84(p.x, p.z);
  const name = `x=${p.x.toFixed(1)} z=${p.z.toFixed(1)} (${g.lat.toFixed(6)}, ${g.lon.toFixed(6)})`;
  return [name, KIND.point, p.x, p.z, 0, 0];
}
