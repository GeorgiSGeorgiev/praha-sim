// The small things of a park as low models, 1 m in their main measure, with their colours in the corners: stones,
// reeds, cattails, irises, water lilies, tufts of grass, undergrowth and saplings. The red of `aPart` says what a
// corner is to the year: 0 stone or wood, 1 a leaf that dies back, 2 a flower.
import * as THREE from 'three';
import { Rng } from '../../core/rng';

type V3 = readonly [number, number, number];
const NOTHING: V3 = [0, 1, 0];

class Build {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly col: number[] = [];
  private readonly part: number[] = [];

  tri(a: V3, b: V3, c: V3, ca: V3, cb: V3, cc: V3, part: number, n: V3 | null = NOTHING): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const l = Math.hypot(...f) || 1;
    const m = n ?? ([f[0] / l, f[1] / l, f[2] / l] as const);
    this.pos.push(...a, ...b, ...c);
    this.nrm.push(...m, ...m, ...m);
    this.col.push(...ca, ...cb, ...cc);
    this.part.push(part, part, part);
  }

  /** A blade from (x, z), `high` tall, leaning `out` towards `turn`, bent in the middle. */
  blade(x: number, z: number, turn: number, high: number, out: number, wide: number, low: V3, top: V3): void {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const at = (t: number, k: number, side: number): V3 => [
      x + c * out * t * t - s * wide * k * side,
      high * t * (1 - 0.18 * out * t),
      z + s * out * t * t + c * wide * k * side,
    ];
    const mid: V3 = [(low[0] + top[0]) / 2, (low[1] + top[1]) / 2, (low[2] + top[2]) / 2];
    this.tri(at(0, 0.7, -1), at(0, 0.7, 1), at(0.55, 1, 1), low, low, mid, 1);
    this.tri(at(0, 0.7, -1), at(0.55, 1, 1), at(0.55, 1, -1), low, mid, mid, 1);
    this.tri(at(0.55, 1, -1), at(0.55, 1, 1), at(1, 0, 0), mid, mid, top, 1);
  }

  /** A slim upright three-sided rod. */
  rod(x: number, z: number, y0: number, y1: number, r: number, c: V3, part: number): void {
    for (let i = 0; i < 3; i++) {
      const a = (i * 2 * Math.PI) / 3;
      const b = ((i + 1) * 2 * Math.PI) / 3;
      const p: V3 = [x + Math.cos(a) * r, y0, z + Math.sin(a) * r];
      const q: V3 = [x + Math.cos(b) * r, y0, z + Math.sin(b) * r];
      const p1: V3 = [p[0], y1, p[2]];
      const q1: V3 = [q[0], y1, q[2]];
      this.tri(p, q1, q, c, c, c, part);
      this.tri(p, p1, q1, c, c, c, part);
    }
  }

  take(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    return g;
  }
}

function stone(): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(0.5, 1);
  const p = ico.getAttribute('position');
  const b = new Build();
  const at = (i: number): V3 => {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + 0.16 * Math.sin(x * 9 + z * 5) + 0.12 * Math.sin(y * 11 - x * 7);
    return [x * k * 1.15, 0.3 + y * k * 0.68, z * k * 0.9];
  };
  const shade = (v: V3): V3 => {
    const g = 0.17 + 0.14 * Math.min(1, Math.max(0, v[1]));
    return v[1] > 0.5 ? [g * 0.95, g * 1.02, g * 0.78] : [g * 1.04, g, g * 0.9]; // moss on the top
  };
  for (let i = 0; i < p.count; i += 3) {
    const [u, v, w] = [at(i), at(i + 1), at(i + 2)];
    b.tri(u, v, w, shade(u), shade(v), shade(w), 0, null);
  }
  return b.take();
}

const STRAW: V3 = [0.42, 0.33, 0.17];

function reed(): THREE.BufferGeometry {
  const r = new Rng(71);
  const b = new Build();
  for (let i = 0; i < 15; i++) {
    const [x, z] = [(r.next() - 0.5) * 0.9, (r.next() - 0.5) * 0.9];
    const high = 1.5 + r.next() * 0.8;
    const turn = r.next() * 6.283;
    b.blade(x, z, turn, high, 0.18, 0.016, [0.13, 0.17, 0.05], [0.24, 0.28, 0.1]);
    for (let k = 0; k < 2; k++) {
      const y = high * (0.35 + 0.3 * k);
      const a = turn + 2.1 * (k + 1);
      const tip: V3 = [x + Math.cos(a) * 0.42, y + 0.2, z + Math.sin(a) * 0.42];
      b.tri(
        [x, y - 0.03, z],
        [x, y + 0.03, z],
        tip,
        [0.15, 0.2, 0.06],
        [0.15, 0.2, 0.06],
        [0.24, 0.28, 0.1],
        1,
      );
    }
    if (i % 2)
      b.blade(
        x + Math.cos(turn) * 0.18,
        z + Math.sin(turn) * 0.18,
        turn,
        high * 1.1,
        0.05,
        0.03,
        STRAW,
        [0.3, 0.2, 0.14],
      );
  }
  return b.take();
}

function cattail(): THREE.BufferGeometry {
  const r = new Rng(72);
  const b = new Build();
  for (let i = 0; i < 14; i++) {
    const a = r.next() * 6.283;
    const d = r.next() * 0.35;
    b.blade(
      Math.cos(a) * d,
      Math.sin(a) * d,
      a,
      1.3 + r.next() * 0.7,
      0.35,
      0.02,
      [0.1, 0.16, 0.06],
      [0.22, 0.29, 0.11],
    );
  }
  for (let i = 0; i < 3; i++) {
    const [x, z] = [(r.next() - 0.5) * 0.4, (r.next() - 0.5) * 0.4];
    const h = 1.5 + r.next() * 0.35;
    b.rod(x, z, 0, h, 0.008, [0.2, 0.22, 0.09], 0);
    b.rod(x, z, h, h + 0.19, 0.026, [0.14, 0.07, 0.035], 0);
  }
  return b.take();
}

function iris(): THREE.BufferGeometry {
  const r = new Rng(73);
  const b = new Build();
  for (let i = 0; i < 12; i++) {
    const a = r.next() * 6.283;
    b.blade(
      Math.cos(a) * 0.16,
      Math.sin(a) * 0.16,
      a,
      0.65 + r.next() * 0.3,
      0.25,
      0.022,
      [0.09, 0.17, 0.07],
      [0.2, 0.32, 0.13],
    );
  }
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    const [x, z] = [Math.cos(a) * 0.17, Math.sin(a) * 0.17];
    const y = 0.8 + 0.12 * (i % 2);
    b.rod(x, z, 0, y, 0.007, [0.12, 0.2, 0.08], 1);
    for (let k = 0; k < 3; k++) {
      const c = k * 2.094 + a;
      const [dx, dz] = [Math.cos(c), Math.sin(c)];
      const yellow: V3 = [0.85, 0.62, 0.04];
      b.tri([x, y, z], [x + dx * 0.05 - dz * 0.035, y + 0.03, z + dz * 0.05 + dx * 0.035], [x + dx * 0.05 + dz * 0.035, y + 0.03, z + dz * 0.05 - dx * 0.035], yellow, yellow, yellow, 2); // prettier-ignore
      b.tri([x + dx * 0.05 - dz * 0.035, y + 0.03, z + dz * 0.05 + dx * 0.035], [x + dx * 0.1, y - 0.03, z + dz * 0.1], [x + dx * 0.05 + dz * 0.035, y + 0.03, z + dz * 0.05 - dx * 0.035], yellow, yellow, yellow, 2); // prettier-ignore
    }
  }
  return b.take();
}

function lily(): THREE.BufferGeometry {
  const r = new Rng(74);
  const b = new Build();
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const d = 0.16 * Math.sqrt(i) * 1.55;
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
    const s = 0.11 + 0.06 * r.next();
    const cut = r.next() * 6.283;
    const c: V3 = [0.09 + 0.05 * r.next(), 0.2 + 0.07 * r.next(), 0.06];
    const y = 0.004 * i;
    for (let k = 0; k < 7; k++) {
      const u = cut + 0.25 + (k * 5.78) / 7;
      const v = cut + 0.25 + ((k + 1) * 5.78) / 7;
      b.tri([x, y, z], [x + Math.cos(v) * s, y, z + Math.sin(v) * s], [x + Math.cos(u) * s, y, z + Math.sin(u) * s], c, c, c, 1); // prettier-ignore
    }
    if (i % 4 === 1) {
      const white: V3 = [0.86, 0.82, 0.8];
      for (let k = 0; k < 7; k++) {
        const u = (k * 6.283) / 7;
        const p = (t: number, q: number, h: number): V3 => [
          x + Math.cos(u + t) * q,
          y + h,
          z + Math.sin(u + t) * q,
        ];
        b.tri(p(0, 0.012, 0.01), p(0.32, 0.045, 0.035), p(0, 0.085, 0.05), white, white, white, 2);
        b.tri(p(0, 0.012, 0.01), p(0, 0.085, 0.05), p(-0.32, 0.045, 0.035), white, white, white, 2);
      }
    }
  }
  return b.take();
}

function tuft(): THREE.BufferGeometry {
  const r = new Rng(75);
  const b = new Build();
  for (let i = 0; i < 11; i++) {
    const a = r.next() * 6.283;
    const d = r.next() * 0.3;
    const k = 0.85 + 0.3 * r.next();
    b.blade(Math.cos(a) * d, Math.sin(a) * d, a + r.next(), 0.6 + 0.4 * r.next(), 0.5, 0.035, [0.1 * k, 0.16 * k, 0.045], [0.2 * k, 0.28 * k, 0.09]); // prettier-ignore
  }
  return b.take();
}

/** Leaves on a loose dome; `high` over 1: a young tree on a stem. */
function leaves(
  seed: number,
  n: number,
  low: number,
  high: number,
  size: number,
  dark: V3,
  light: V3,
): THREE.BufferGeometry {
  const r = new Rng(seed);
  const b = new Build();
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    b.blade(0, 0, a, high * 0.75, 0.3, 0.012, [0.12, 0.09, 0.06], [0.14, 0.11, 0.07]);
  }
  for (let i = 0; i < n; i++) {
    const a = r.next() * 6.283;
    const u = r.next();
    const y = low + (high - low) * u;
    const d = 0.5 * Math.sqrt(1 - (2 * u - 0.75) ** 2 / 1.9) * (0.45 + 0.55 * Math.sqrt(r.next()));
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
    const s = size * (0.7 + 0.6 * r.next());
    const t = a + (r.next() - 0.5) * 1.6;
    const [dx, dz] = [Math.cos(t), Math.sin(t)];
    const k = 0.25 + 0.75 * u;
    const c: V3 = [
      dark[0] + (light[0] - dark[0]) * k,
      dark[1] + (light[1] - dark[1]) * k,
      dark[2] + (light[2] - dark[2]) * k,
    ];
    const up: V3 = [dx * 0.4, 0.9, dz * 0.4];
    const tip: V3 = [x + dx * s, y - 0.25 * s, z + dz * s];
    const l: V3 = [x + dx * s * 0.45 - dz * s * 0.36, y + 0.12 * s, z + dz * s * 0.45 + dx * s * 0.36];
    const q: V3 = [x + dx * s * 0.45 + dz * s * 0.36, y + 0.12 * s, z + dz * s * 0.45 - dx * s * 0.36];
    b.tri([x, y, z], l, q, c, c, c, 1, up);
    b.tri(l, tip, q, c, c, c, 1, up);
  }
  return b.take();
}

/** Two wings, a hand wide and drawn a little larger than life; `aPart` 3 and 4: the left and the right one. */
function butterfly(): THREE.BufferGeometry {
  const b = new Build();
  const c: V3 = [0.9, 0.9, 0.9];
  for (const s of [-1, 1]) {
    const part = s < 0 ? 3 : 4;
    b.tri([0.03, 0, 0], [0.045, 0, 0.055 * s], [-0.005, 0, 0.045 * s], c, c, c, part);
    b.tri([0.01, 0, 0], [-0.005, 0, 0.045 * s], [-0.04, 0, 0.03 * s], c, c, c, part);
  }
  return b.take();
}

/** In the order of `THING` (sow.ts). */
export function natureShapes(): THREE.BufferGeometry[] {
  return [
    stone(),
    reed(),
    cattail(),
    iris(),
    lily(),
    tuft(),
    leaves(76, 60, 0.08, 0.85, 0.24, [0.035, 0.06, 0.02], [0.12, 0.2, 0.055]),
    leaves(77, 80, 0.5, 2.1, 0.2, [0.05, 0.085, 0.025], [0.17, 0.27, 0.07]),
    butterfly(),
  ];
}
