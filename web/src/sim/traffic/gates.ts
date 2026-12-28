// Streets the mobile flood barriers cross (user 2026-12-22: "cars drive through them"): from the moment the
// panel in the street stands until it is taken away again, nothing drives, runs or walks through there.
// Cars turn round or take another way (closed.ts), trams are held, people turn back. A bridge that passes
// over the top of the barrier stays open.
import { CLOSE_BUS, CLOSE_PED, CLOSE_TRAM, REASON } from '../closures';
import type { NetworkData } from '../data/network';
import type { FloodPanels } from '../data/flood-panels';
import type { SimWorld } from '../world';
import { PANEL_M } from '../data/flood-panels';
import type { Links } from './links';

/** The street is closed this far either side of the panel (m). */
const BESIDE_M = 1.5;
/** A deck this far over the barrier's top is not barred by it (m). */
const OVER_M = 0.5;
const GRID_M = 25;

interface Gate {
  panel: number;
  edge: number;
  /** Where on the edge, from its first vertex (m). */
  s: number;
  ids: number[];
}

export class BarrierGates {
  private gates: Gate[] | null = null;
  private rev = -1;
  /** Streets closed by a barrier now. */
  shut = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {}

  /** There are more streets now: what is shut opens and is shut again, with the gates that came. */
  again(w: SimWorld): void {
    for (const g of this.gates ?? []) for (const id of g.ids) w.closures.remove(id);
    this.gates = null;
    this.rev = -1;
    this.find(w);
  }

  /** Where they are (also while the clock stands). */
  find(w: SimWorld): void {
    if (w.flood.panels) this.gates ??= findGates(this.net, w.flood.panels);
  }

  sync(w: SimWorld, t: number): void {
    const f = w.flood;
    if (!f.panels || f.panelRev === this.rev) return;
    this.rev = f.panelRev;
    this.find(w);
    const P = f.panels;
    const C = w.closures;
    this.shut = 0;
    for (const g of this.gates!) {
      const stands = P.at[g.panel]! <= f.shares[P.sec[g.panel]!]!;
      if (stands) this.shut++;
      if (stands === g.ids.length > 0) continue;
      if (!stands) {
        for (const id of g.ids) C.remove(id);
        g.ids.length = 0;
        continue;
      }
      const len = this.L.length[2 * g.edge]!;
      for (let d = 0; d < 2; d++) {
        const l = 2 * g.edge + d;
        if (l >= this.L.n || !this.L.valid[l]) continue;
        const s = d ? len - g.s : g.s;
        g.ids.push(C.addLink(REASON.flood, l, Math.max(0, s - BESIDE_M), Math.min(len, s + BESIDE_M), t));
      }
      const c = Math.cos(P.a[g.panel]!) * PANEL_M;
      const z = -Math.sin(P.a[g.panel]!) * PANEL_M;
      const x0 = P.x[g.panel]!;
      const z0 = P.z[g.panel]!;
      const across = [x0 - c, z0 - z, x0 + c, z0 + z];
      g.ids.push(C.add(REASON.flood, CLOSE_TRAM | CLOSE_BUS | CLOSE_PED, across, BESIDE_M, t));
    }
  }
}

/** Where the panels cross the car network, one gate per edge and crossing. */
export function findGates(net: NetworkData, P: FloodPanels): Gate[] {
  const grid = new Map<string, number[]>();
  for (let i = 0; i < P.n; i++) {
    const k = `${Math.floor(P.x[i]! / GRID_M)},${Math.floor(P.z[i]! / GRID_M)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  }
  const out: Gate[] = [];
  const E = net.edgeFrom.length;
  for (let e = 0; e < E; e++) {
    let s = 0;
    for (let v = net.vertStart[e]!; v + 1 < net.vertStart[e + 1]!; v++) {
      const ax = net.vx[v]!;
      const az = net.vz[v]!;
      const ex = net.vx[v + 1]! - ax;
      const ez = net.vz[v + 1]! - az;
      const len = Math.hypot(ex, ez);
      const seen = new Set<number>();
      for (let q = 0; q <= Math.ceil(len / GRID_M); q++) {
        const u = Math.min(1, (q * GRID_M) / (len || 1));
        const gx = Math.floor((ax + ex * u) / GRID_M);
        const gz = Math.floor((az + ez * u) / GRID_M);
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++)
            for (const i of grid.get(`${gx + a},${gz + b}`) ?? []) {
              if (seen.has(i)) continue;
              seen.add(i);
              const hx = (Math.cos(P.a[i]!) * PANEL_M) / 2;
              const hz = (-Math.sin(P.a[i]!) * PANEL_M) / 2;
              const f = crossing(ax, az, ex, ez, P.x[i]! - hx, P.z[i]! - hz, 2 * hx, 2 * hz);
              if (Number.isNaN(f)) continue;
              const y0 = net.vy[v]!;
              const y = y0 + (net.vy[v + 1]! - y0) * f;
              if (y > P.top[i]! + OVER_M) continue;
              const at = s + len * f;
              if (!out.some((g) => g.edge === e && Math.abs(g.s - at) < 2 * PANEL_M))
                out.push({ panel: i, edge: e, s: at, ids: [] });
            }
      }
      s += len;
    }
  }
  return out;
}

/** Share of the way along (ax, az) + (ex, ez) where it meets the segment (bx, bz) + (fx, fz), or NaN. */
function crossing(
  ax: number,
  az: number,
  ex: number,
  ez: number,
  bx: number,
  bz: number,
  fx: number,
  fz: number,
): number {
  const d = ex * fz - ez * fx;
  if (Math.abs(d) < 1e-9) return NaN;
  const t = ((bx - ax) * fz - (bz - az) * fx) / d;
  const u = ((bx - ax) * ez - (bz - az) * ex) / d;
  return t >= 0 && t <= 1 && u >= -0.02 && u <= 1.02 ? t : NaN;
}
