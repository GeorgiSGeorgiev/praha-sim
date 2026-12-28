// Where one can sit: on the benches and the grass of the parks (furniture.json), at the sides of wide staircases
// (staircases.json). Each group of places belongs to one spot people come to (pack/peds_spots.py).
import type { Staircases } from '../../core/staircases';

export const SEAT = { bench: 0, stair: 1, picnic: 2 } as const;

export interface SeatsFile {
  /** x, z, y, a, kind, length. */
  benches: number[][];
  /** x, z, a, how many sit there. */
  picnics?: number[][];
}

export interface SeatGroup {
  /** The spot people come to. */
  x: number;
  z: number;
  kind: number;
  /** x, z, the way one looks, half the bench's length, the place's shift along it, height of the feet or NaN. */
  places: number[][];
}

/** Room for one person on a bench (m), and how much of its ends stays free. */
const PLACE_M = 0.57;
const ENDS_M = 0.05;
/** On a stair: every so many steps, so far from the side (m), the feet so many steps lower; at most so many. */
const EVERY = 3;
const SIDE_M = 0.45;
export const FEET_DOWN = 2;
const ON_STAIR = 8;
/** Round a picnic one sits so far from its middle (m): the blanket lies there (render/agents/companions.ts). */
export const PICNIC_R = 0.95;

export function seatGroups(f: SeatsFile | null, stairs: Staircases | null): SeatGroup[] {
  const out: SeatGroup[] = [];
  for (const b of f?.benches ?? []) {
    const [x, z, , a, , long] = b as [number, number, number, number, number, number];
    const k = Math.max(1, Math.floor((long - 2 * ENDS_M + 0.05) / PLACE_M));
    const places: number[][] = [];
    for (let q = 0; q < k; q++) {
      const v = (q - (k - 1) / 2) * PLACE_M;
      places.push([x - Math.sin(a) * v, z + Math.cos(a) * v, a, long / 2, v, NaN]);
    }
    // (a stranger leaves a place between: the ends first)
    out.push({ x, z, kind: SEAT.bench, places: places.map((_, q) => places[q & 1 ? k - 1 - (q >> 1) : q >> 1]!) }); // prettier-ignore
  }
  for (const p of f?.picnics ?? []) {
    const [x, z, a, n] = p as [number, number, number, number];
    const places = Array.from({ length: n }, (_, k) => {
      const h = a + (2 * Math.PI * k) / n;
      return [x - Math.cos(h) * PICNIC_R, z - Math.sin(h) * PICNIC_R, h, 0, 0, NaN];
    });
    out.push({ x, z, kind: SEAT.picnic, places });
  }
  if (stairs)
    for (const q of stairs.all) {
      const at = q.row[8];
      if (!at) continue;
      const places: number[][] = [];
      const n = q.risers.length;
      const every = Math.max(EVERY, Math.ceil(n / ON_STAIR));
      for (let k = FEET_DOWN + 1; k < n - 1; k += every) {
        const s = q.risers[k]! + 0.12;
        const side = places.length & 1 ? 1 : -1;
        const [x, z, h] = q.at(s, side * (q.width / 2 - SIDE_M));
        // (down the stair; only in a flight: on a landing the feet have no step below)
        if (s - q.risers[k - FEET_DOWN]! > 1.1) continue;
        places.push([x, z, h + Math.PI, 0, 0, q.tread(s) - FEET_DOWN * q.rise]);
      }
      if (places.length) out.push({ x: at[0], z: at[1], kind: SEAT.stair, places });
    }
  return out;
}
