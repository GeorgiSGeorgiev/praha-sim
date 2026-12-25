// Windows, frames and mouldings of the landmark models are geometry. Once such a piece is smaller than a
// couple of pixels, only some of a pixel's four samples hit it, others in the next frame: it flickers while
// the camera moves, worst at night on floodlit walls. So every small upright piece knows its size and the
// colour of what it sits on, and the vertex shader takes its contrast away as it shrinks to a pixel.
// Worked out once when a model is built, from its triangles alone: no generator has to think of it.

/** Pieces up to this size can fade (m); the size is stored in 1/50 m in one byte. */
export const FADE_MAX_M = 5.1;
/** Backdrop must be this many times larger than the piece. */
const LARGER = 4;
/** How far a piece may stand before (or in) the wall behind it (m). */
const PROUD_M = 1;

/** `aBack`: backdrop colour (square root of linear) and size; size 0 = never fades. */
export const DETAIL_VERTEX_DECL = /* glsl */ `
attribute vec4 aBack;
uniform float uPxPerM; // pixels per metre at 1 m from the eye
`;
/** After vDistLm is known. A quarter of the contrast stays, so a far facade keeps its tone. */
export const DETAIL_VERTEX_MAIN = /* glsl */ `
if (aBack.a > 0.0) {
  float pxLm = aBack.a * ${FADE_MAX_M.toFixed(1)} * uPxPerM / max(vDistLm, 1.0);
  vColor.rgb = mix(vColor.rgb, aBack.rgb * aBack.rgb, 0.75 * (1.0 - smoothstep(0.7, 2.4, pxLm)));
}
`;

interface Piece {
  from: number; // first and last + 1 triangle
  to: number;
  u0: number;
  u1: number;
  y0: number;
  y1: number;
  off: number; // distance of its plane from the origin
  area: number;
  size: number;
}

/** Pieces of one direction are looked up in strips of this width along the wall (m). */
const STRIP_M = 6;

/** Per vertex: rgb of what lies behind a small piece, a = its smaller side; zeros for all else. */
export function backdrops(pos: number[], nrm: number[], col: number[], own: number[]): Uint8Array {
  const n = pos.length / 9;
  const out = new Uint8Array((pos.length / 3) * 4);
  for (const list of pieces(n, pos, nrm, col, own).values()) {
    list.sort((a, b) => a.area - b.area);
    // by area within each strip too, so the first one that fits is the smallest
    const strips = new Map<number, Piece[]>();
    for (const p of list)
      for (let k = Math.floor(p.u0 / STRIP_M); k <= Math.floor(p.u1 / STRIP_M); k++) {
        const s = strips.get(k);
        if (s) s.push(p);
        else strips.set(k, [p]);
      }
    for (const p of list) {
      if (p.size > FADE_MAX_M) continue;
      const b = behind(p, strips.get(Math.floor((p.u0 + p.u1) / 2 / STRIP_M)) ?? []);
      if (!b) continue;
      const w = b.from * 9;
      const s = Math.max(1, Math.round((p.size / FADE_MAX_M) * 255));
      for (let k = p.from * 3; k < p.to * 3; k++) {
        for (let q = 0; q < 3; q++) out[k * 4 + q] = Math.round(Math.sqrt(Math.min(col[w + q]!, 1)) * 255);
        out[k * 4 + 3] = s;
      }
    }
  }
  return out;
}

/** The smallest larger shape behind the middle of p: a bar lies on its window, the window on the wall. */
function behind(p: Piece, strip: Piece[]): Piece | null {
  const [u, y] = [(p.u0 + p.u1) / 2, (p.y0 + p.y1) / 2];
  let [lo, hi] = [0, strip.length];
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (strip[m]!.area < LARGER * p.area) lo = m + 1;
    else hi = m;
  }
  for (let j = lo; j < strip.length; j++) {
    const b = strip[j]!;
    if (b === p || u < b.u0 || u > b.u1 || y < b.y0 || y > b.y1 || Math.abs(b.off - p.off) > PROUD_M)
      continue;
    return b;
  }
  return null;
}

/** The flat upright shapes of the triangles, by landmark and direction: every wall facing one way together. */
function pieces(n: number, pos: number[], nrm: number[], col: number[], own: number[]): Map<number, Piece[]> {
  const planes = new Map<number, Piece[]>();
  let last: Piece | null = null;
  let lastKey = -1;
  for (let t = 0; t < n; t++) {
    const v = t * 9;
    const nx = nrm[v]!;
    const nz = nrm[v + 2]!;
    if (Math.abs(nrm[v + 1]!) > 0.3) {
      last = null;
      continue;
    }
    const l = Math.sqrt(nx * nx + nz * nz);
    const ux = -nz / l; // along the wall
    const uz = nx / l;
    const ua = pos[v]! * ux + pos[v + 2]! * uz;
    const ub = pos[v + 3]! * ux + pos[v + 5]! * uz;
    const uc = pos[v + 6]! * ux + pos[v + 8]! * uz;
    const u0 = Math.min(ua, ub, uc);
    const u1 = Math.max(ua, ub, uc);
    const y0 = Math.min(pos[v + 1]!, pos[v + 4]!, pos[v + 7]!);
    const y1 = Math.max(pos[v + 1]!, pos[v + 4]!, pos[v + 7]!);
    const off = pos[v]! * uz - pos[v + 2]! * ux;
    const key = (own[t * 3]! * 100 + Math.round(uz * 40) + 50) * 100 + Math.round(ux * 40) + 50;
    // the next triangle of the same flat shape (a quad's second half, the fan of an arch) belongs to it
    if (last && lastKey === key && Math.abs(off - last.off) < 0.01) {
      const c = last.from * 9;
      if (
        col[c] === col[v] &&
        col[c + 1] === col[v + 1] &&
        col[c + 2] === col[v + 2] &&
        u0 < last.u1 + 0.02 &&
        u1 > last.u0 - 0.02 &&
        y0 < last.y1 + 0.02 &&
        y1 > last.y0 - 0.02
      ) {
        last.to = t + 1;
        last.u0 = Math.min(last.u0, u0);
        last.u1 = Math.max(last.u1, u1);
        last.y0 = Math.min(last.y0, y0);
        last.y1 = Math.max(last.y1, y1);
        continue;
      }
    }
    last = { from: t, to: t + 1, u0, u1, y0, y1, off, area: 0, size: 0 };
    lastKey = key;
    const list = planes.get(key);
    if (list) list.push(last);
    else planes.set(key, [last]);
  }
  for (const list of planes.values())
    for (const p of list) {
      p.area = (p.u1 - p.u0) * (p.y1 - p.y0);
      p.size = Math.min(p.u1 - p.u0, p.y1 - p.y0);
    }
  return planes;
}
