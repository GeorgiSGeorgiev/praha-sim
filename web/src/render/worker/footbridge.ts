// Railings of the small bridges on footpaths: posts with rails, plain timber ones, and the bent handrails of the
// wooden bridges in Stromovka (user's picture 2026-12-27: one thick rail that rises out of the deck at one end and
// sinks into it at the other). Which bridge there has them is not recorded, so all three wooden ones do (estimate).
import { offsets, type Mesh, type RGB } from './ribbon-mesh';

/** Road classes of short wooden bridges (pipeline pack/footbridges.py). */
export const WOOD_BENT = 17;
export const WOOD_BOARDWALK = 18;
export const WOOD_PLAIN = 19;
export const isWood = (cls: number): boolean => cls >= WOOD_BENT && cls <= WOOD_PLAIN;

export const PLANKS: RGB = [168, 138, 100];
export const BEAM: RGB = [122, 92, 60];
const TIMBER: RGB = [176, 130, 78];
const IRON: RGB = [58, 62, 60];

type P3 = readonly [number, number, number];

/** A square bar from a to b, `w` wide and `h` high, without its ends. */
function bar(m: Mesh, a: P3, b: P3, w: number, h: number, c: RGB): void {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const l = Math.hypot(dx, dz) || 1;
  const sx = (dz / l) * (w / 2);
  const sz = (-dx / l) * (w / 2);
  const v = m.v;
  const at = (p: P3, s: number, u: number, nx: number, ny: number, nz: number): void =>
    m.vert(p[0] + sx * s, p[1] + (u * h) / 2, p[2] + sz * s, nx, ny, nz, c);
  const k = 2 / w;
  for (const [s0, u0, s1, u1, nx, ny, nz] of [
    [1, 1, -1, 1, 0, 1, 0],
    [-1, -1, 1, -1, 0, -1, 0],
    [1, -1, 1, 1, sx * k, 0, sz * k],
    [-1, 1, -1, -1, -sx * k, 0, -sz * k],
  ] as const) {
    at(a, s0, u0, nx, ny, nz);
    at(a, s1, u1, nx, ny, nz);
    at(b, s0, u0, nx, ny, nz);
    at(b, s1, u1, nx, ny, nz);
  }
  for (let f = 0; f < 4; f++) {
    const q = v + f * 4;
    m.idx.push3(q, q + 1, q + 2);
    m.idx.push3(q + 1, q + 3, q + 2);
  }
}

/** An upright post, `w` thick. */
function post(m: Mesh, x: number, z: number, y0: number, y1: number, w: number, c: RGB): void {
  const v = m.v;
  const r = w / 2;
  for (const [nx, nz] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const) {
    m.vert(x + (nx - nz) * r, y0, z + (nz + nx) * r, nx, 0, nz, c);
    m.vert(x + (nx + nz) * r, y0, z + (nz - nx) * r, nx, 0, nz, c);
    m.vert(x + (nx - nz) * r, y1, z + (nz + nx) * r, nx, 0, nz, c);
    m.vert(x + (nx + nz) * r, y1, z + (nz - nx) * r, nx, 0, nz, c);
  }
  for (let f = 0; f < 4; f++) {
    const q = v + f * 4;
    m.idx.push3(q, q + 2, q + 1);
    m.idx.push3(q + 1, q + 2, q + 3);
  }
}

/** Runs along the line: calls back about every `step` metres with the place, and the share of the way. */
function along(xs: ArrayLike<number>, zs: ArrayLike<number>, ys: number[], step: number): [P3, number][] {
  const n = ys.length;
  const s = new Float64Array(n);
  for (let k = 1; k < n; k++) s[k] = s[k - 1]! + Math.hypot(xs[k]! - xs[k - 1]!, zs[k]! - zs[k - 1]!);
  const L = s[n - 1]!;
  const parts = Math.max(1, Math.round(L / step));
  const out: [P3, number][] = [];
  let k = 0;
  for (let i = 0; i <= parts; i++) {
    const d = (L * i) / parts;
    while (k < n - 2 && s[k + 1]! < d) k++;
    const t = Math.min(1, (d - s[k]!) / (s[k + 1]! - s[k]! || 1));
    const mix = (a: ArrayLike<number>): number => a[k]! + (a[k + 1]! - a[k]!) * t;
    out.push([[mix(xs), mix(ys), mix(zs)], i / parts]);
  }
  return out;
}

/** Posts with a hand rail and two thinner rails along a line on the deck. */
export function railing(
  m: Mesh,
  xs: ArrayLike<number>,
  zs: ArrayLike<number>,
  top: number[],
  wood: boolean,
): void {
  const c = wood ? TIMBER : IRON;
  const [w, t] = wood ? [0.12, 0.07] : [0.06, 0.035];
  const P = along(xs, zs, top, 1.6);
  for (let i = 0; i < P.length; i++) {
    const p = P[i]![0];
    post(m, p[0], p[2], p[1] - 0.2, p[1] + 1.02, w, c);
    if (!i) continue;
    const q = P[i - 1]![0];
    for (const [y, a, b] of [
      [1.05, w, t],
      [0.68, t, t],
      [0.34, t, t],
    ] as const)
      bar(m, [q[0], q[1] + y, q[2]], [p[0], p[1] + y, p[2]], a, b, c);
  }
}

/** The bent handrail over one side of a bridge, on four posts. */
function bent(m: Mesh, xs: ArrayLike<number>, zs: ArrayLike<number>, top: number[]): void {
  const P = along(xs, zs, top, 0.45);
  const rise = (t: number): number => 0.98 * Math.pow(1 - Math.pow(Math.abs(2 * t - 1), 5), 0.6);
  for (let i = 1; i < P.length; i++) {
    const [q, s] = P[i - 1]!;
    const [p, t] = P[i]!;
    // steep ends in short pieces
    const cuts = i === 1 || i === P.length - 1 ? 5 : 1;
    let a: P3 = [q[0], q[1] + rise(s), q[2]];
    for (let k = 1; k <= cuts; k++) {
      const u = k / cuts;
      const y = q[1] + (p[1] - q[1]) * u + rise(s + (t - s) * u);
      const b: P3 = [q[0] + (p[0] - q[0]) * u, y, q[2] + (p[2] - q[2]) * u];
      bar(m, a, b, 0.24, 0.26, TIMBER);
      a = b;
    }
  }
  for (const [p, t] of along(xs, zs, top, 1.5)) {
    if (t < 0.12 || t > 0.88) continue;
    post(m, p[0], p[2], p[1] - 0.1, p[1] + rise(t), 0.11, TIMBER);
  }
}

/** Both railings of a wooden bridge whose deck runs along (xs, zs), `half` wide to a side. */
export function woodenRailings(
  m: Mesh,
  xs: number[],
  zs: number[],
  half: number,
  top: number[],
  cls: number,
): void {
  if (cls === WOOD_BOARDWALK) return;
  const off = offsets(xs, zs, Math.max(0.3, half - 0.14));
  for (const o of [0, 2]) {
    const x = xs.map((_, k) => off[k * 4 + o]!);
    const z = xs.map((_, k) => off[k * 4 + o + 1]!);
    if (cls === WOOD_BENT) bent(m, x, z, top);
    else railing(m, x, z, top, true);
  }
}
