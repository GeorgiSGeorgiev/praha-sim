// Where a tile's road and path ribbons lie (ROAD_LIFT over the terrain): one bit for each half metre. Squares, lawns
// and yards are drawn on the terrain itself, so what stands there must not be lifted (user 2026-12-27: benches, cars
// and people of the sets hung a quarter of a metre over the paving).

export const RAISED_CELL_M = 0.5;

/** An empty map for a tile `size` m wide: rows of whole bytes. */
export const raisedMap = (size: number): Uint8Array =>
  new Uint8Array(Math.ceil(size / RAISED_CELL_M / 8) * Math.ceil(size / RAISED_CELL_M));

/** Marks a strip: `off` as from offsets(): left x, z, right x, z of every station (m in the tile). */
export function markStrip(map: Uint8Array, size: number, off: ArrayLike<number>): void {
  const n = Math.ceil(size / RAISED_CELL_M);
  const row = Math.ceil(n / 8);
  const [px, pz] = [new Float64Array(4), new Float64Array(4)];
  for (let k = 0; k + 7 < off.length; k += 4) {
    // left, right, next right, next left
    [px[0], pz[0], px[1], pz[1]] = [off[k]!, off[k + 1]!, off[k + 2]!, off[k + 3]!];
    [px[2], pz[2], px[3], pz[3]] = [off[k + 6]!, off[k + 7]!, off[k + 4]!, off[k + 5]!];
    const top = Math.max(0, Math.floor(Math.min(...pz) / RAISED_CELL_M));
    const end = Math.min(n - 1, Math.floor(Math.max(...pz) / RAISED_CELL_M));
    for (let j = top; j <= end; j++) {
      const z = (j + 0.5) * RAISED_CELL_M;
      let [a, b] = [Infinity, -Infinity];
      for (let e = 0; e < 4; e++) {
        const f = (e + 1) & 3;
        const [z0, z1] = [pz[e]!, pz[f]!];
        if (z0 > z === z1 > z) continue;
        const x = px[e]! + ((z - z0) / (z1 - z0)) * (px[f]! - px[e]!);
        if (x < a) a = x;
        if (x > b) b = x;
      }
      const last = Math.min(n - 1, Math.ceil(b / RAISED_CELL_M - 0.5) - 1);
      for (let i = Math.max(0, Math.ceil(a / RAISED_CELL_M - 0.5)); i <= last; i++)
        map[j * row + (i >> 3)]! |= 1 << (i & 7);
    }
  }
}

/** Share of ribbon at (x, z) m in the tile, 0–1: over an edge one steps up within half a metre. */
export function raisedAt(map: Uint8Array, size: number, x: number, z: number): number {
  const n = Math.ceil(size / RAISED_CELL_M);
  const row = Math.ceil(n / 8);
  const u = Math.max(0, Math.min(n - 1.001, x / RAISED_CELL_M - 0.5));
  const v = Math.max(0, Math.min(n - 1.001, z / RAISED_CELL_M - 0.5));
  const [i, j] = [u | 0, v | 0];
  const [fu, fv] = [u - i, v - j];
  const at = (a: number, b: number): number => (map[b * row + (a >> 3)]! >> (a & 7)) & 1;
  return (
    (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) +
    (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv
  );
}
