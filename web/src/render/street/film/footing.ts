// What the people and things of a set stand on (user 2026-12-27: whatever does not jump, fall or fly touches
// something): the street, steps built over it, a rail one slides down. Things lie as the ground under them lies.
import type { FilmScene, StreetEventDef } from '../../../core/street-events';
import type { Stage } from '../stage';

const RISE = 0.012;
/** Heights are asked again after so long (s): the ground gets finer as one comes near. */
const AGAIN_S = 1.5;
/** Things that stand upright on a slope too: on the lowest of the ground under their foot. */
const UPRIGHT = new Set(['lamp', 'riverlamp', 'greenlamp', 'globelamp', 'balloon', 'armmast', 'palm', 'oakgate', 'slatgate', 'lectern', 'postercase', 'porch', 'windowlight', 'camera', 'crane', 'lookout', 'boulders', 'junction', 'streetsign', 'nysign', 'ashcan', 'steampipe', 'hydrant', 'newsbox', 'bluescreen', 'crossign', 'spytable', 'noodles', 'tiles']); // prettier-ignore

/** What has room under it: only its wheels have to touch. */
const WHEELED = new Set(['truck', 'van', 'saloon', 'suv', 'liftback', 'police', 'mini', 'muscle', 'coupe', 'sportRed', 'yellowcab', 'boxcar', 'burnt', 'utility', 'blackair', 'lift']); // prettier-ignore
/** Walls among them: they stand on the lowest ground along all of their length. */
const WIDE = new Set(['oakgate', 'slatgate', 'bluescreen', 'crossign', 'porch', 'tiles', 'noodles']);

export type Stairs = NonNullable<FilmScene['stairs']>[number];
export type Rail = NonNullable<FilmScene['rails']>[number];

export interface Sits {
  y: number;
  up: number;
  over: number;
}

export interface Gap {
  what: string;
  x: number;
  z: number;
  /** Highest over and deepest under the ground at its corners (m). */
  over: number;
  under: number;
}
/** What lies closer than this touches; a wheel or a foot may press into a bump so deep (m). */
const OVER_M = 0.07;
const UNDER_M = 0.16;

export class Footing {
  private readonly tops: Float32Array[];
  private asked = -9;
  readonly stairs: readonly Stairs[];
  readonly rails: readonly Rail[];
  /** What hangs in the air or is sunk where it was put last, by name and place (the worst corner, m). */
  readonly gaps = new Map<string, Gap>();
  private readonly out: Sits = { y: 0, up: 0, over: 0 };

  constructor(private readonly d: StreetEventDef) {
    this.stairs = d.scene?.stairs ?? [];
    this.rails = d.scene?.rails ?? [];
    this.tops = this.stairs.map(([, , , len, , deep]) => new Float32Array(Math.round(len / deep)));
  }

  /** The steps lie on the ground as it is drawn now. */
  update(S: Stage, t: number): void {
    if (Math.abs(t - this.asked) < AGAIN_S) return;
    this.asked = t;
    this.stairs.forEach(([x, z, h, len, wide, deep], i) => {
      const n = Math.round(len / deep);
      const [c, s] = [Math.cos(h), Math.sin(h)];
      for (let k = 0; k < n; k++) {
        let top = -Infinity;
        for (const u of [k * deep, (k + 1) * deep])
          for (const v of [-wide / 2, 0, wide / 2]) {
            const y = S.ground(x + c * u - s * v, z + s * u + c * v, this.d.y);
            if (y > top) top = y;
          }
        this.tops[i]![k] = top + RISE;
      }
    });
  }

  /** Height of what one stands on at (x, z); `y0` where nothing is known. */
  level(S: Stage, x: number, z: number, y0: number): number {
    for (let i = 0; i < this.stairs.length; i++) {
      const [ax, az, h, len, wide, deep] = this.stairs[i]!;
      const [c, s] = [Math.cos(h), Math.sin(h)];
      const [dx, dz] = [x - ax, z - az];
      const u = dx * c + dz * s;
      if (u < 0 || u >= len || Math.abs(dz * c - dx * s) > wide / 2) continue;
      const top = this.tops[i]![Math.min(this.tops[i]!.length - 1, Math.floor(u / deep))]!;
      if (Number.isFinite(top)) return top;
    }
    const y = S.ground(x, z, this.d.y);
    return Number.isNaN(y) ? y0 : y;
  }

  /** Height of the top of the rail at (x, z), and how steep it is; null: none near. */
  rail(S: Stage, x: number, z: number, y0: number): { y: number; slope: number } | null {
    for (const [x0, z0, x1, z1, up] of this.rails) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const [c, s] = [(x1 - x0) / len, (z1 - z0) / len];
      const u = (x - x0) * c + (z - z0) * s;
      if (u < -1.5 || u > len + 1.5 || Math.abs((z - z0) * c - (x - x0) * s) > 0.8) continue;
      const [a, b] = [this.level(S, x0, z0, y0) + up, this.level(S, x1, z1, y0) + up];
      return { y: a + ((b - a) * u) / len, slope: (b - a) / len };
    }
    return null;
  }

  /** How a thing `long` × `wide` (half, m) lies there. */
  sits(
    S: Stage,
    name: string,
    x: number,
    z: number,
    h: number,
    long: number,
    wide: number,
    y0: number,
  ): Sits {
    const q = this.out;
    const [c, s] = [Math.cos(h), Math.sin(h)];
    const at = (u: number, v: number): number => this.level(S, x + c * u - s * v, z + s * u + c * v, y0);
    if (name === 'tent') {
      // (its legs reach down as far as each has to)
      const [l, w] = [long * 0.9, wide * 0.9];
      const low = Math.min(at(l, w), at(l, -w), at(-l, w), at(-l, -w));
      q.y = Math.max(at(0, 0), at(l * 0.5, 0), at(-l * 0.25, 0));
      q.up = q.over = 0;
      this.look(name, x, z, q.y - low - 0.7, 0);
      return q;
    }
    if (UPRIGHT.has(name)) {
      const r = Math.min(WIDE.has(name) ? 9 : 0.18, long);
      const o = Math.min(WIDE.has(name) ? 9 : 0.18, wide);
      q.y = Math.min(at(r, o), at(r, -o), at(-r, o), at(-r, -o));
      q.up = q.over = 0;
      this.look(name, x, z, 0, 0);
      return q;
    }
    const [l, w] = [Math.max(0.1, long * 0.8), Math.max(0.1, wide * 0.8)];
    const [fr, fl, br, bl] = [at(l, w), at(l, -w), at(-l, w), at(-l, -w)];
    q.up = Math.atan((fr + fl - br - bl) / (4 * l));
    q.over = -Math.atan((fr + br - fl - bl) / (4 * w));
    q.y = (fr + fl + br + bl) / 4;
    // (the plane through the middle of the four: how far each is off it)
    const twist = (fr - fl - br + bl) / 4;
    this.look(
      name,
      x,
      z,
      Math.abs(twist),
      -Math.abs(twist),
      WHEELED.has(name) ? 0 : Math.max(at(0, 0) - q.y, 0),
    );
    return q;
  }

  private look(what: string, x: number, z: number, over: number, under: number, bump = 0): void {
    const key = `${what} ${Math.round(x)} ${Math.round(z)}`;
    if (over > OVER_M || under < -UNDER_M || bump > UNDER_M)
      this.gaps.set(key, { what, x, z, over, under: Math.min(under, -bump) });
    else this.gaps.delete(key);
  }

  /** The steps and rails themselves. */
  draw(S: Stage, hi: number, y0: number): void {
    this.stairs.forEach(([x, z, h, len, wide, deep], i) => {
      const [c, s] = [Math.cos(h), Math.sin(h)];
      const n = Math.round(len / deep);
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) * deep;
        const y = this.tops[i]![k]!;
        if (Number.isFinite(y)) S.kit.put('tread', x + c * u, y, z + s * u, h, 0, hi, 0, deep, wide, 1);
      }
    });
    for (const [x0, z0, x1, z1, up] of this.rails) this.handrail(S, x0, z0, x1, z1, up, hi, y0);
  }

  private handrail(
    S: Stage,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    up: number,
    hi: number,
    y0: number,
  ): void {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const h = Math.atan2(z1 - z0, x1 - x0);
    const [c, s] = [Math.cos(h), Math.sin(h)];
    const [a, b] = [this.level(S, x0, z0, y0) + up, this.level(S, x1, z1, y0) + up];
    const pitch = Math.atan2(b - a, len);
    S.kit.put(
      'twinrail',
      (x0 + x1) / 2,
      (a + b) / 2,
      (z0 + z1) / 2,
      h,
      0,
      hi,
      0,
      Math.hypot(len, b - a),
      1,
      1,
    );
    S.kit.tilt('twinrail', pitch, 0);
    for (const [x, z, y, turn] of [
      [x0, z0, a, h + Math.PI],
      [x1, z1, b, h],
    ] as const) {
      // prettier-ignore
      S.kit.put('railend', x, y, z, turn, 0, hi);
      S.kit.tilt('railend', turn === h ? pitch : -pitch, 0);
    }
    const n = Math.max(2, Math.round(len / 1.5));
    for (let k = 0; k <= n; k++) {
      const u = 0.12 + ((len - 0.24) * k) / n;
      const [x, z] = [x0 + c * u, z0 + s * u];
      const top = a + ((b - a) * u) / len;
      const foot = this.level(S, x, z, y0);
      S.kit.put('railpost', x, foot, z, h, 0, hi, 0, 1, 1, Math.max(0.1, top - foot - 0.03));
    }
  }
}
