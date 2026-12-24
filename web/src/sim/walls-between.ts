// The retaining walls near signalled junctions (network.bin section 6): is there one between two points?
import type { NetworkData } from './data/network';

const CELL = 20;
const key = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);

export class WallsBetween {
  /** Wall pieces: ax, az, bx, bz. */
  private readonly seg: number[] = [];
  private readonly cells = new Map<number, number[]>();

  constructor(net: NetworkData) {
    const w = net.walls;
    if (!w) return;
    for (let k = 0; k + 1 < w.start.length; k++)
      for (let v = w.start[k]!; v + 1 < w.start[k + 1]!; v++) {
        const [ax, az, bx, bz] = [w.x[v]!, w.z[v]!, w.x[v + 1]!, w.z[v + 1]!];
        const i = this.seg.push(ax, az, bx, bz) - 4;
        this.each(ax, az, bx, bz, (list) => list.push(i), true);
      }
  }

  private each(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    use: (list: number[]) => void,
    make = false,
  ): void {
    for (let c = Math.floor(Math.min(ax, bx) / CELL); c <= Math.floor(Math.max(ax, bx) / CELL); c++)
      for (let r = Math.floor(Math.min(az, bz) / CELL); r <= Math.floor(Math.max(az, bz) / CELL); r++) {
        let list = this.cells.get(key(c, r));
        if (!list && make) this.cells.set(key(c, r), (list = []));
        if (list) use(list);
      }
  }

  /** Does the straight line from (x0, z0) to (x1, z1) cross a wall? */
  cross(x0: number, z0: number, x1: number, z1: number): boolean {
    let hit = false;
    const S = this.seg;
    const side = (ax: number, az: number, bx: number, bz: number, px: number, pz: number): number =>
      (bx - ax) * (pz - az) - (bz - az) * (px - ax);
    this.each(x0, z0, x1, z1, (list) => {
      for (const i of list) {
        const [ax, az, bx, bz] = [S[i]!, S[i + 1]!, S[i + 2]!, S[i + 3]!];
        if (side(ax, az, bx, bz, x0, z0) * side(ax, az, bx, bz, x1, z1) > 0) continue;
        if (side(x0, z0, x1, z1, ax, az) * side(x0, z0, x1, z1, bx, bz) <= 0) hit = true;
      }
    });
    return hit;
  }
}
