// The shapes of what stands at a stop (stops.json, pipeline pack/stop_posts.py), each at the origin: posts with a
// plate for the name and the lines, shelters, and the stairs into the metro with their barriers and sign.
// Generic, with no operator's colours or logo. Sizes are estimates.
import type * as THREE from 'three';
import { box, merged } from '../fx/works-shapes';
import { quad } from '../tiles/garage-ramps';

const POLE = 0x6b7075;
const PLATE = 0xeceae2;
const FRAME = 0x4a4f54;
const ROOF = 0x5a6066;
const WOOD = 0x8a6a48;
const CONCRETE = 0x8d8b86;
const TREAD = 0x9b9992;
const RISER = 0x77756f;
const DARK = 0x0c0d0f;

/** The plate: width and height, and where its middle is (m). */
export const PLATE_W = 0.72;
export const PLATE_H = 0.5;
export const PLATE_Y = 2.45;
/** The metro's sign hangs higher. */
export const METRO_W = 1.1;
export const METRO_H = 0.5;
export const METRO_Y = 2.75;
/** Half the thickness of a plate, with a hair for the text in front of it. */
export const FACE_M = 0.045;

const clean = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry =>
  merged(parts.map((g) => (g.getAttribute('uv') ? (g.deleteAttribute('uv'), g) : g)));

/** A post; its plate faces up and down the street (along ±x). */
export function postShape(tram: boolean): THREE.BufferGeometry {
  const t = FACE_M - 0.01;
  return clean([
    box(-0.035, 0.035, -0.3, PLATE_Y + PLATE_H / 2, -0.035, 0.035, POLE),
    box(-t, t, PLATE_Y - PLATE_H / 2, PLATE_Y + PLATE_H / 2, 0.02, 0.02 + PLATE_W, PLATE),
    // a coloured edge on top: red for trams, blue for buses only
    box(-t - 0.005, t + 0.005, PLATE_Y + PLATE_H / 2, PLATE_Y + PLATE_H / 2 + 0.07, 0.02, 0.02 + PLATE_W, tram ? 0xa8322a : 0x2b5a94), // prettier-ignore
    // the timetable on the pole
    box(-0.05, 0.05, 1.05, 1.75, -0.02, 0.4, 0xd9d8d0),
  ]);
}

/** A shelter: it opens towards +x, `l` long and `d` deep. */
export function shelterShape(l: number, d: number): THREE.BufferGeometry {
  const [h, e] = [2.35, l / 2];
  const parts = [
    box(-d / 2 - 0.05, d / 2 + 0.25, h, h + 0.1, -e - 0.08, e + 0.08, ROOF),
    // the bench
    box(-d / 2 + 0.18, -d / 2 + 0.55, 0.42, 0.47, -e * 0.7, e * 0.7, WOOD),
  ];
  for (const z of [-e, 0, e]) parts.push(box(-d / 2, -d / 2 + 0.07, -0.3, h, z - 0.035, z + 0.035, FRAME));
  for (const z of [-e, e]) parts.push(box(d * 0.2 - 0.07, d * 0.2, -0.3, h, z - 0.035, z + 0.035, FRAME));
  for (const z of [-e * 0.5, e * 0.5])
    parts.push(box(-d / 2 + 0.2, -d / 2 + 0.5, -0.1, 0.42, z - 0.03, z + 0.03, FRAME));
  // rails across the glass
  for (const y of [0.12, 1.1]) parts.push(box(-d / 2, -d / 2 + 0.04, y, y + 0.05, -e, e, FRAME));
  return clean(parts);
}

/** Its panes: the back and both ends. */
export function shelterGlass(l: number, d: number): THREE.BufferGeometry {
  const e = l / 2;
  const [x0, x1, y0, y1] = [-d / 2 + 0.03, d * 0.2, 0.15, 2.3];
  return clean([
    quad([[x0, y0, -e], [x0, y0, e], [x0, y1, e], [x0, y1, -e]], 0xb9ccd2), // prettier-ignore
    quad([[x0, y0, -e], [x1, y0, -e], [x1, y1, -e], [x0, y1, -e]], 0xb9ccd2), // prettier-ignore
    quad([[x0, y0, e], [x1, y0, e], [x1, y1, e], [x0, y1, e]], 0xb9ccd2), // prettier-ignore
  ]);
}

const STEPS = 18;
const COVER_M = 2.6;
const RAIL_M = 1.05;
const WALL_M = 0.18;

/**
 * A stair down along +x from the origin: `len` long, `half` its half width, `depth` deep; `ends`: the ground at the
 * far end left and right, less the ground at the top.
 */
export function stairShape(
  len: number,
  half: number,
  depth: number,
  ends: readonly [number, number],
): THREE.BufferGeometry {
  const w = half;
  const f = -depth;
  const e = len + COVER_M;
  const c = f + 2.25;
  const parts: THREE.BufferGeometry[] = [
    quad([[len, f, -w], [len, f, w], [e, f, w], [e, f, -w]], 0x2c2d2f), // prettier-ignore
    quad([[len, c, w], [len, c, -w], [e, c, -w], [e, c, w]], DARK), // prettier-ignore
    quad([[e, f, -w], [e, f, w], [e, c, w], [e, c, -w]], DARK), // prettier-ignore
  ];
  for (let k = 0; k < STEPS; k++) {
    const [x0, x1] = [(len * k) / STEPS, (len * (k + 1)) / STEPS];
    const [y0, y1] = [(f * k) / STEPS, (f * (k + 1)) / STEPS];
    parts.push(
      quad([[x0, y1, -w], [x0, y1, w], [x1, y1, w], [x1, y1, -w]], TREAD), // prettier-ignore
      quad([[x0, y1, -w], [x0, y0, -w], [x0, y0, w], [x0, y1, w]], k === 0 ? 0xc9b458 : RISER), // prettier-ignore
    );
  }
  const far = Math.max(...ends);
  for (const [s, end] of [
    [-1, ends[0]],
    [1, ends[1]],
  ] as const) {
    const z = s * w;
    const o = z + s * WALL_M;
    const flip = (q: number[][]): number[][] => (s < 0 ? q : q.reverse());
    const b = 0.45; // a low wall, a rail over it
    parts.push(
      quad(flip([[0, b, z], [0, -0.2, z], [len, f, z], [len, end + b, z]]), CONCRETE), // prettier-ignore
      quad(flip([[0, -0.5, o], [0, b, o], [len, end + b, o], [len, end - 0.5, o]]), CONCRETE), // prettier-ignore
      quad(flip([[0, b, o], [0, b, z], [len, end + b, z], [len, end + b, o]]), 0xa5a39d), // prettier-ignore
      quad(flip([[0, -0.4, z], [0, b, z], [0, b, o], [0, -0.4, o]]), CONCRETE), // prettier-ignore
      quad(flip([[len, c, z], [len, f, z], [e, f, z], [e, c, z]]), DARK), // prettier-ignore
    );
    const m = (z + o) / 2;
    for (let k = 0; k <= 4; k++) {
      const x = 0.06 + ((len - 0.1) * k) / 4;
      const y = (end * x) / len;
      parts.push(box(x - 0.025, x + 0.025, y + b - 0.05, y + RAIL_M, m - 0.025, m + 0.025, FRAME));
    }
    for (const y of [RAIL_M - 0.05, RAIL_M - 0.3])
      parts.push(
        quad([[0, y, m - 0.03], [len, end + y, m - 0.03], [len, end + y + 0.05, m - 0.03], [0, y + 0.05, m - 0.03]], FRAME), // prettier-ignore
        quad([[0, y, m + 0.03], [len, end + y, m + 0.03], [len, end + y + 0.05, m + 0.03], [0, y + 0.05, m + 0.03]], FRAME), // prettier-ignore
        quad([[0, y + 0.05, m - 0.03], [len, end + y + 0.05, m - 0.03], [len, end + y + 0.05, m + 0.03], [0, y + 0.05, m + 0.03]], FRAME), // prettier-ignore
      );
  }
  // the far end
  parts.push(box(len, len + WALL_M, c, far + 0.45, -w - WALL_M, w + WALL_M, CONCRETE));
  for (const y of [RAIL_M - 0.05, RAIL_M - 0.3])
    parts.push(box(len + 0.06, len + 0.12, far + y, far + y + 0.05, -w - WALL_M, w + WALL_M, FRAME));
  parts.push(...metroPost(-0.02, w + WALL_M / 2));
  return clean(parts);
}

/** The sign beside the first step. */
function metroPost(x: number, z: number): THREE.BufferGeometry[] {
  const t = FACE_M - 0.01;
  return [
    box(x - 0.04, x + 0.04, 0.3, METRO_Y + METRO_H / 2, z - 0.04, z + 0.04, POLE),
    box(x - t, x + t, METRO_Y - METRO_H / 2, METRO_Y + METRO_H / 2, z - METRO_W, z, PLATE),
  ];
}

/** An entrance in a house: only the sign, sticking out of the wall (along +x). */
export function wallSignShape(): THREE.BufferGeometry {
  const t = FACE_M - 0.01;
  return clean([
    box(-0.1, 0.25, METRO_Y + 0.5, METRO_Y + 0.55, -0.02, 0.02, POLE),
    box(-0.1, 0.25, METRO_Y + 0.1, METRO_Y + 0.15, -0.02, 0.02, POLE),
    box(0.12, 0.12 + METRO_W, METRO_Y + 0.33 - METRO_H / 2, METRO_Y + 0.33 + METRO_H / 2, -t, t, PLATE),
  ]);
}
