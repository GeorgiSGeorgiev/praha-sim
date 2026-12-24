// The roof of the Emmaus monastery church (1960s): two thin concrete shells that cross each other over the
// west bay, each springing from one front corner, swinging through the middle and ending in its own gilt
// tip on the other side; a glazed lantern stands under the arch between their feet. Proportions read off
// photos (estimates), sizes from the record.
import { shade, type Frame, type Geom, type Rgb } from '../geom';

const GILT: Rgb = [0.74, 0.47, 0.09];
const GLASS: Rgb = [0.03, 0.04, 0.05];
/** The two edges of a shell: [share of the height, place on its diagonal (-1 the front corner, 1 the back)]. */
const FRONT: [number, number][] = [
  [0, -1], [0.04, -0.82], [0.1, -0.6], [0.18, -0.42], [0.28, -0.26], [0.38, -0.12], [0.47, 0], [0.6, 0.075], [0.75, 0.14], [0.88, 0.18], [1, 0.205],
]; // prettier-ignore
const BACK: [number, number][] = [
  [0, 1], [0.04, 0.78], [0.1, 0.62], [0.2, 0.5], [0.35, 0.43], [0.5, 0.375], [0.7, 0.3], [0.88, 0.245], [1, 0.212],
]; // prettier-ignore

function along(e: readonly [number, number][], t: number): number {
  for (let i = 1; i < e.length; i++) {
    const [a, b] = [e[i - 1]!, e[i]!];
    if (t <= b[0]) return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
  }
  return e[e.length - 1]![1];
}

export function sails(g: Geom, f: Frame, w: number, d: number, y0: number, y1: number, col: Rgb): void {
  const h = y1 - y0;
  const conc = 0.87; // the gilt tip above
  const thick = 0.22;
  const arch = 0.24; // the opening between the feet, as a share of the height
  const [rows, cols] = [22, 10];
  for (const side of [-1, 1]) {
    // the diagonal of this shell: from the front corner on one side to the back corner on the other
    const at = (s: number, t: number, o: number) => {
      const u = side * s * (w / 2);
      const v = -s * (d / 2);
      const l = Math.hypot(w, d);
      const [nu, nv] = [(side * d) / l, w / l];
      const [a, b] = [u + nu * o, v + nv * o];
      return { x: f.x + a * f.rx + b * f.fx, y: y0 + t * h, z: f.z + a * f.rz + b * f.fz };
    };
    /** Lower edge of the concrete: an arch over the lantern, the roof elsewhere. */
    const foot = (s: number): number => (Math.abs(s) < 0.36 ? arch * Math.sqrt(1 - (s / 0.36) ** 2) : 0);
    for (let i = 0; i < rows; i++) {
      const [t0, t1] = [(i / rows) * conc, ((i + 1) / rows) * conc];
      for (let k = 0; k < cols; k++) {
        const p = (t: number, q: number): [number, number] => {
          const [a, b] = [along(FRONT, t / conc), along(BACK, t / conc)];
          const s = a + ((b - a) * q) / cols;
          return [s, Math.max(t, foot(s))];
        };
        const [A, B, C, D] = [p(t0, k), p(t0, k + 1), p(t1, k + 1), p(t1, k)];
        if (C[1] - B[1] < 1e-4 && D[1] - A[1] < 1e-4) continue;
        const c = shade(col, i % 2 ? 1 : 0.965); // boards of the formwork
        for (const o of [1, -1]) {
          const v = [A, B, C, D].map(([s, t]) => at(s, t, o * thick)) as [ReturnType<typeof at>, ReturnType<typeof at>, ReturnType<typeof at>, ReturnType<typeof at>]; // prettier-ignore
          if (o * side > 0) g.quad(v[1], v[0], v[3], v[2], c);
          else g.quad(v[0], v[1], v[2], v[3], c);
        }
        // the rims: both edges and the arch underneath
        for (const [on, a, b] of [[k === 0, A, D], [k === cols - 1, C, B], [i === 0, B, A]] as const) // prettier-ignore
          if (on) rim(g, at(a[0], a[1], thick), at(b[0], b[1], thick), at(b[0], b[1], -thick), at(a[0], a[1], -thick), side, c); // prettier-ignore
      }
    }
    const tip = at(0.208, conc, 0);
    const top = at(0.208, 1, 0);
    g.beam(tip, { x: (tip.x + top.x) / 2, y: (tip.y + top.y) / 2, z: (tip.z + top.z) / 2 }, 0.34, GILT);
    g.beam({ x: (tip.x + top.x) / 2, y: (tip.y + top.y) / 2, z: (tip.z + top.z) / 2 }, top, 0.16, GILT);
  }
  // the lantern: dark panes between concrete posts
  const [lw, ld] = [0.24 * w, 0.24 * d];
  g.box(f, lw, ld, y0, y0 + 0.17 * h, GLASS);
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI * 2 * i) / 12;
    const m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    const [u, v] = [(Math.cos(a) / m) * (lw / 2 + 0.1), (Math.sin(a) / m) * (ld / 2 + 0.1)];
    const x = f.x + u * f.rx + v * f.fx;
    const z = f.z + u * f.rz + v * f.fz;
    g.beam(
      { x, y: y0, z },
      { x, y: y0 + 0.2 * h * (1 - 0.25 * (Math.abs(u) / lw)), z },
      0.2,
      shade(col, 0.95),
    );
  }
}

function rim(
  g: Geom,
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number },
  d: { x: number; y: number; z: number },
  side: number,
  col: Rgb,
): void {
  if (side > 0) g.quad(a, b, c, d, col);
  else g.quad(d, c, b, a, col);
}
