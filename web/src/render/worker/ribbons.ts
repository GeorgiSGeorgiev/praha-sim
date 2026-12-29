// Roads and rail as ribbons. Ground lines are draped on the tile's own terrain triangles. Bridges use
// their packed heights and become a separate solid deck mesh with side walls. Ground ribbons are
// emitted from minor to major, so with depthWrite off the major roads paint over the minor ones.
import { LFLAG, LINE_KIND, QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { heightAt, type TerrainGrid } from './terrain-mesh';
import { type TubeTrack, tunnelPortal } from './tunnel-portal';
import { wallLine } from './wall-line';
import { Mesh, densify, merge, offsets, sideWall, strip, type RGB } from './ribbon-mesh';
import { slab } from './ribbon-slab';
import { BEAM, isWood, PLANKS, woodenRailings } from './footbridge';
import {
  HALF_GAUGE,
  PARAPET,
  PARAPET_H,
  PARAPET_T,
  PORTAL_H_RAIL,
  PORTAL_H_ROAD,
  PORTAL_MIN_RAIL,
  PORTAL_MIN_ROAD,
  outlineParapet,
  parapets,
  PORTAL_SIDE_ROAD,
  PORTAL_W_RAIL,
  rails,
} from './ribbon-details';
import type { MeshBuffers } from './terrain-mesh';
import { TILE_SIZE } from '../../core/coords';
import { markStrip, raisedMap } from './raised';
import { RAIL_LIFT, RAIL_TOP, ROAD_LIFT, TRAM_LIFT, TRAM_RAIL_TOP } from '../surface';

export { Mesh, offsets } from './ribbon-mesh';

/** A road or track end at a tunnel mouth: position on the surface, direction into the tunnel, size. */
export interface Mouth {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  w: number;
  h: number;
  /** Least clearance at the crown when the opening fits under a street (an underpass). */
  minH?: number;
  /** Ground height over the tunnel just inside the mouth (the headwall reaches above it). */
  hill: number;
  /** Tracks into the tube (LOD 0): offset right of the centre, half gauge, rail top above y. */
  tracks?: TubeTrack[];
}

const MOUTH_JOIN_M = 14; // mouths this close (and entering the same tunnel) share one portal
const MOUTH_JOIN_COS = 0.7;
const TUNNEL_NEAR_M = 12; // a mouth takes its direction from a tunnel path starting this close

/** Ends of the tile's tunnel paths: position and the unit direction into the tunnel. */
export interface TunnelEnd {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/**
 * Point each mouth into its tunnel: the direction of the nearest tunnel path end, not of the ground
 * line that ends there (two ground lines meeting at one mouth from different headings gave two
 * crossing headwalls, pack/portals.py does the same for the ground).
 */
export function alignMouths(mouths: Mouth[], ends: TunnelEnd[]): void {
  for (const m of mouths) {
    let best: TunnelEnd | null = null;
    let bd = TUNNEL_NEAR_M;
    for (const e of ends) {
      const d = Math.hypot(e.x - m.x, e.z - m.z);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    if (best) {
      m.dx = best.dx;
      m.dz = best.dz;
    }
  }
}

/**
 * One portal per group of neighbouring mouths: tracks or lanes entering one tunnel get a single
 * opening wide enough for all of them, not overlapping portals one per line.
 */
export function clusterPortals(list: Mouth[]): Mouth[] {
  const out: Mouth[] = [];
  const used = new Uint8Array(list.length);
  for (let i = 0; i < list.length; i++) {
    if (used[i]) continue;
    const a = list[i]!;
    const group = [a];
    used[i] = 1;
    // transitively: a mouth near any member joins (one pass missed neighbours listed earlier than
    // the member they are near; pack/portals.py find_portals does the same)
    for (let grown = true; grown;) {
      grown = false;
      for (let j = i + 1; j < list.length; j++) {
        if (used[j]) continue;
        const b = list[j]!;
        if (a.dx * b.dx + a.dz * b.dz < MOUTH_JOIN_COS) continue;
        if (group.some((m) => Math.hypot(m.x - b.x, m.z - b.z) < MOUTH_JOIN_M)) {
          group.push(b);
          used[j] = 1;
          grown = true;
        }
      }
    }
    // the portal spans the group across its mean direction
    let dx = 0;
    let dz = 0;
    for (const m of group) {
      dx += m.dx;
      dz += m.dz;
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const rx = -dz;
    const rz = dx;
    let lo = Infinity;
    let hi = -Infinity;
    let along = -Infinity;
    let y = Infinity;
    let h = 0;
    let minH = 0;
    let hill = -Infinity;
    const tracks: TubeTrack[] = [];
    for (const m of group) {
      const u = (m.x - a.x) * rx + (m.z - a.z) * rz;
      lo = Math.min(lo, u - m.w / 2);
      hi = Math.max(hi, u + m.w / 2);
      along = Math.max(along, (m.x - a.x) * dx + (m.z - a.z) * dz); // the face at the deepest mouth
      y = Math.min(y, m.y);
      h = Math.max(h, m.h);
      minH = Math.max(minH, m.minH ?? m.h);
      hill = Math.max(hill, m.hill);
    }
    const mid = (lo + hi) / 2;
    for (const m of group) {
      const u = (m.x - a.x) * rx + (m.z - a.z) * rz - mid;
      for (const t of m.tracks ?? []) tracks.push({ u: u + t.u, half: t.half, top: t.top });
    }
    h = Math.max(h, Math.min(0.3 * (hi - lo), 7.5)); // a wide opening gets a somewhat taller vault (not a cave)
    out.push({
      x: a.x + rx * mid + dx * along,
      y,
      z: a.z + rz * mid + dz * along,
      dx,
      dz,
      w: hi - lo,
      h,
      minH,
      hill,
      tracks,
    });
  }
  return out;
}

/** Rail class of a tram track (docs/schemas.md). */
const RAIL_CLS_TRAM = 2;
/** Half the drawn width of a street tram track's bed (m). */
const TRAM_BED_HALF = 1.3;
/** A street's edge drops at most this share of its half width below its middle. */
const EDGE_FALL = 0.12;
/** An edge this much steeper above the middle stands on the ground over a wall, not on the way's own. */
const EDGE_CLIMB = 1.2;

/** Height of a way's edge: the ground `edge` under it, unless that is another level than the middle's `mid`. */
export function edgeHeight(mid: number, edge: number, half: number): number {
  if (edge - mid > EDGE_CLIMB * half + 0.3) return mid;
  return Math.max(edge, mid - EDGE_FALL * half - 0.1);
}

const ASPHALT_MAJOR: RGB = [72, 74, 78];
const ASPHALT: RGB = [84, 86, 90];
const PAVING: RGB = [176, 168, 154];
const PATH: RGB = [164, 146, 116];
/** Granite kerb along both edges of a street (LOD 0 tiles): its width, and the classes that have one. */
const GRANITE: RGB = [150, 149, 147];
const KERB_M = 0.24;
const KERB_CLS: readonly [number, number] = [3, 8];
const ROAD_PRIO = 10; // from here on the order holds carriageways (roadStyle)
const BALLAST: RGB = [110, 102, 92];
const TRACK: RGB = [62, 58, 56];
const DECK_SIDE: RGB = [150, 144, 132];

/** Road class (docs/schemas.md) -> draw priority (higher paints later) and colour. */
function roadStyle(cls: number): { prio: number; color: RGB } {
  if (cls <= 3) return { prio: 30 - cls, color: ASPHALT_MAJOR };
  if (cls <= 9) return { prio: 20 - cls, color: ASPHALT };
  if (cls === 10 || cls === 11 || cls === 14) return { prio: 3, color: PAVING };
  if (cls === 12) return { prio: 4, color: ASPHALT };
  return { prio: 1, color: PATH };
}

function railStyle(cls: number): { prio: number; color: RGB } {
  return cls === 2 || cls === 4 ? { prio: 40, color: TRACK } : { prio: 35, color: BALLAST };
}

export interface RibbonMeshes {
  ground: MeshBuffers | null;
  bridges: MeshBuffers | null;
  /** Low walls (only in LOD 0 tiles): drawn with a distance dissolve, so they grow in, never pop. */
  walls: MeshBuffers | null;
  /** Where the ribbons lie (worker/raised.ts; LOD 0 tiles only). */
  raised: Uint8Array | null;
}

/** Walls at least this high (m) are in LOD 1 tiles too (pack/lines.py) and stay in the solid mesh. */
const TALL_WALL_M = 5;

const q2m = (q: number) => q / QSCALE - QMARGIN;
/** Slab class 1: a paved hole in a road deck (pack/deck_outline.py CLS_PAVED), coloured as a secondary road. */
const SLAB_PAVED = 1;
const SLAB_PAVED_CLS = 4;

function hasKerb(tile: Tile, i: number): boolean {
  const L = tile.lines;
  const [from, to] = KERB_CLS;
  if (L.kind[i] !== LINE_KIND.road || L.cls[i]! < from || L.cls[i]! > to) return false;
  return !(L.flags[i]! & (LFLAG.bridge | LFLAG.underpass));
}

/** The two kerbs of one street: strips just outside its carriageway. */
function kerbs(m: Mesh, g: TerrainGrid, tile: Tile, i: number, s: number, step: number): void {
  const L = tile.lines;
  const at = Array.from({ length: L.vertCount[i]! }, (_, k) => s + k);
  const d = densify(
    at.map((k) => q2m(L.xz[2 * k]!)),
    at.map((k) => q2m(L.xz[2 * k + 1]!)),
    null,
    step,
  );
  const half = L.width[i]! / 8;
  const inner = offsets(d.xs, d.zs, half - 0.03);
  const outer = offsets(d.xs, d.zs, half + KERB_M);
  const n = d.xs.length;
  for (const side of [0, 2]) {
    const off = new Float64Array(4 * n);
    const [yl, yr]: [number[], number[]] = [[], []];
    for (let k = 0; k < n; k++) {
      // left edge first, seen along the street, so that the strip faces up
      const [a, b] = side ? [inner, outer] : [outer, inner];
      off.set([a[4 * k + side]!, a[4 * k + side + 1]!, b[4 * k + side]!, b[4 * k + side + 1]!], 4 * k);
      const mid = heightAt(g, d.xs[k]!, d.zs[k]!);
      const y =
        edgeHeight(mid, heightAt(g, outer[4 * k + side]!, outer[4 * k + side + 1]!), half) + ROAD_LIFT;
      yl.push(y);
      yr.push(y);
    }
    strip(m, off, yl, yr, GRANITE);
  }
}

/** `solid` adds more solid pieces (the quay walls) into the bridge mesh, which shares their material. */
export function buildRibbons(tile: Tile, g: TerrainGrid, solid?: (m: Mesh) => void): RibbonMeshes {
  const L = tile.lines;
  const starts = new Uint32Array(L.count + 1);
  const hstarts = new Uint32Array(L.count + 1);
  for (let i = 0; i < L.count; i++) {
    starts[i + 1] = starts[i]! + L.vertCount[i]!;
    hstarts[i + 1] = hstarts[i]! + (L.flags[i]! & LFLAG.heights ? L.vertCount[i]! : 0);
  }
  const order = Array.from({ length: L.count }, (_, i) => i);
  const isUnderpass = (i: number) => (L.flags[i]! & (LFLAG.underpass | LFLAG.bridge)) === LFLAG.underpass;
  const style = (i: number) => {
    const s = L.kind[i] === LINE_KIND.rail ? railStyle(L.cls[i]!) : roadStyle(L.cls[i]!);
    // a short underpass paints first, so the road crossing over it covers it: the tracks dip under
    return isUnderpass(i) ? { prio: -1, color: s.color } : s;
  };
  order.sort((a, b) => style(a).prio - style(b).prio || a - b);
  const ground = new Mesh();
  const bridges = new Mesh();
  const lowWalls = new Mesh();
  const steel = new Mesh(); // rails, painted over every ribbon (LOD 0 tiles only)
  const mouths: Mouth[] = []; // tunnel mouths of this tile, merged into portals at the end
  const step = g.cell / 2;
  const raised = tile.lod === 0 ? raisedMap(TILE_SIZE) : null;
  const railHalf = (i: number) =>
    tile.lod === 0 && L.kind[i] === LINE_KIND.rail ? (HALF_GAUGE[L.cls[i]!] ?? 0) : 0;
  const tunnelEnds: TunnelEnd[] = [];
  let kerbed = tile.lod !== 0;
  for (const i of order) {
    // the kerbs lie on the pavements and under every carriageway, so none crosses a junction
    if (!kerbed && style(i).prio >= ROAD_PRIO) {
      kerbed = true;
      for (const k of order) if (hasKerb(tile, k)) kerbs(ground, g, tile, k, starts[k]!, step);
    }
    if (L.kind[i] === LINE_KIND.wall) {
      const n = L.vertCount[i]!;
      const s = starts[i]!;
      const wx: number[] = [];
      const wz: number[] = [];
      for (let k = 0; k < n; k++) {
        wx.push(q2m(L.xz[2 * (s + k)]!));
        wz.push(q2m(L.xz[2 * (s + k) + 1]!));
      }
      const h = L.cls[i]! / 4;
      wallLine(h >= TALL_WALL_M ? bridges : lowWalls, g, wx, wz, h, L.width[i]! / 4);
      continue;
    }
    if (L.kind[i] === LINE_KIND.slab) {
      // one slab under a multi-track railway bridge (pack/slabs.py), heights packed like a deck's
      const n = L.vertCount[i]!;
      const s = starts[i]!;
      const hs = hstarts[i]!;
      const sx: number[] = [];
      const sz: number[] = [];
      const sy: number[] = [];
      for (let k = 0; k < n; k++) {
        sx.push(q2m(L.xz[2 * (s + k)]!));
        sz.push(q2m(L.xz[2 * (s + k) + 1]!));
        sy.push(L.heights[hs + k]! / 100);
      }
      if (L.cls[i] === SLAB_PAVED) {
        // a hole enclosed by one road deck, paved at its level (pack/deck_outline.py: a bridgehead
        // junction between slip lanes), just under the lanes' ribbons
        slab(bridges, sx, sz, sy, ROAD_LIFT, roadStyle(SLAB_PAVED_CLS).color, DECK_SIDE);
      } else slab(bridges, sx, sz, sy, RAIL_LIFT, BALLAST, DECK_SIDE);
      continue;
    }
    if (L.kind[i] === LINE_KIND.parapet) {
      // a bridge railing along the whole deck's outline (pack/deck_outline.py), heights like a deck's
      const n = L.vertCount[i]!;
      const s = starts[i]!;
      const hs = hstarts[i]!;
      const px: number[] = [];
      const pz: number[] = [];
      const py: number[] = [];
      for (let k = 0; k < n; k++) {
        px.push(q2m(L.xz[2 * (s + k)]!));
        pz.push(q2m(L.xz[2 * (s + k) + 1]!));
        py.push(L.heights[hs + k]! / 100 + ROAD_LIFT);
      }
      outlineParapet(bridges, px, pz, py, L.cls[i]!);
      continue;
    }
    if (L.kind[i] === LINE_KIND.step) continue; // cuts the terrain (terrain-steps.ts), not a ribbon
    if (L.kind[i]! >= LINE_KIND.roadTunnel) {
      // tunnel paths are data for vehicles, not drawn; their ends point the portals into the hill
      const n = L.vertCount[i]!;
      if (n >= 2) {
        const s = starts[i]!;
        const px = (k: number) => q2m(L.xz[2 * (s + k)]!);
        const pz = (k: number) => q2m(L.xz[2 * (s + k) + 1]!);
        for (const [a, b] of [
          [0, 1],
          [n - 1, n - 2],
        ] as const) {
          const dx = px(b) - px(a);
          const dz = pz(b) - pz(a);
          const l = Math.hypot(dx, dz);
          if (l > 0.5) tunnelEnds.push({ x: px(a), z: pz(a), dx: dx / l, dz: dz / l });
        }
      }
      continue;
    }
    const n = L.vertCount[i]!;
    const s = starts[i]!;
    let xs: number[] = new Array(n);
    let zs: number[] = new Array(n);
    for (let k = 0; k < n; k++) {
      xs[k] = q2m(L.xz[2 * (s + k)]!);
      zs[k] = q2m(L.xz[2 * (s + k) + 1]!);
    }
    const bridge = (L.flags[i]! & LFLAG.bridge) !== 0 && (L.flags[i]! & LFLAG.heights) !== 0;
    const half = L.width[i]! / 8;
    const { color } = style(i);
    // a street tram track lies in the carriageway (cars and people cross it); other rail on ballast
    const tram = L.kind[i] === LINE_KIND.rail && L.cls[i] === RAIL_CLS_TRAM;
    const lift = tram ? TRAM_LIFT : L.kind[i] === LINE_KIND.rail ? RAIL_LIFT : ROAD_LIFT;
    const railTop = tram ? TRAM_RAIL_TOP : RAIL_TOP;
    if (bridge) {
      const hs = hstarts[i]!;
      const ys: number[] = new Array(n);
      // packed heights are centimetres above the tile base
      for (let k = 0; k < n; k++) ys[k] = L.heights[hs + k]! / 100;
      const off = offsets(xs, zs, half);
      const fl = L.flags[i]!;
      if (fl & LFLAG.deckInside) {
        // tram tracks or a lane lying on a wider deck: its surface only, a hair above that deck
        const top = ys.map((y) => y + lift + 0.04);
        strip(bridges, off, top, top, color);
        if (railHalf(i)) rails(bridges, xs, zs, top, railHalf(i), railTop);
        continue;
      }
      const top = ys.map((y) => y + lift);
      if (L.kind[i] === LINE_KIND.road && isWood(L.cls[i]!)) {
        strip(bridges, off, top, top, PLANKS);
        for (const [o, sign] of [
          [0, 1],
          [2, -1],
        ] as const)
          sideWall(bridges, xs.map((_, k) => off[k * 4 + o]!), xs.map((_, k) => off[k * 4 + o + 1]!), top, sign, BEAM, 0.45); // prettier-ignore
        woodenRailings(bridges, xs, zs, half, top, L.cls[i]!);
        continue;
      }
      if (tram && half > TRAM_BED_HALF + 0.2) {
        // the pipeline widens a deck to close the gap to its neighbour: that part is roadway, not track
        // (Čechův most: 5 m wide patches of track lay over the next line's rails, user 2026-12-23)
        const pad = ys.map((y) => y + ROAD_LIFT - 0.02);
        strip(bridges, off, pad, pad, roadStyle(SLAB_PAVED_CLS).color);
        strip(bridges, offsets(xs, zs, TRAM_BED_HALF), top, top, color);
      } else strip(bridges, off, top, top, color);
      const lx: number[] = [];
      const lz: number[] = [];
      const rx: number[] = [];
      const rz: number[] = [];
      for (let k = 0; k < n; k++) {
        lx.push(off[k * 4]!);
        lz.push(off[k * 4 + 1]!);
        rx.push(off[k * 4 + 2]!);
        rz.push(off[k * 4 + 3]!);
      }
      sideWall(bridges, lx, lz, top, 1, DECK_SIDE);
      sideWall(bridges, rx, rz, top, -1, DECK_SIDE);
      // walls on road and foot bridges (railway bridges carry low railings, drawn the same way)
      const pt = L.kind[i] === LINE_KIND.rail ? 0.15 : PARAPET_T;
      const ph = L.kind[i] === LINE_KIND.rail ? 1.0 : PARAPET_H;
      // only on outer edges: no wall between a deck and the deck beside it
      const sides = { left: !(fl & LFLAG.noParapetLeft), right: !(fl & LFLAG.noParapetRight) };
      if (half > pt + 0.5) parapets(bridges, off, offsets(xs, zs, half - pt), top, ph, PARAPET, sides);
      if (railHalf(i)) rails(bridges, xs, zs, top, railHalf(i), railTop);
      continue;
    }
    const d = densify(xs, zs, null, step);
    xs = d.xs;
    zs = d.zs;
    const off = offsets(xs, zs, half);
    const yl: number[] = new Array(xs.length);
    const yr: number[] = new Array(xs.length);
    // a track bed is level across: draped on its centreline, so a bank or a pier beside it (between
    // two tunnel portals at Legerova) does not tilt the ballast up (user, 2026-12-04); roads keep
    // their crossfall from the terrain under each edge
    const level = L.kind[i] === LINE_KIND.rail;
    for (let k = 0; k < xs.length; k++) {
      if (level) {
        yl[k] = yr[k] = heightAt(g, xs[k]!, zs[k]!) + lift;
        continue;
      }
      // ... but an edge does not sag into a pit beside a retaining wall, nor climb the wall's face
      // (user 2026-12-24)
      const mid = heightAt(g, xs[k]!, zs[k]!);
      yl[k] = edgeHeight(mid, heightAt(g, off[k * 4]!, off[k * 4 + 1]!), half) + lift;
      yr[k] = edgeHeight(mid, heightAt(g, off[k * 4 + 2]!, off[k * 4 + 3]!), half) + lift;
    }
    strip(ground, off, yl, yr, color);
    if (raised && !isUnderpass(i)) markStrip(raised, TILE_SIZE, off);
    if (railHalf(i) && !isUnderpass(i)) {
      const yc = yl.map((y, k) => (y + yr[k]!) / 2);
      rails(steel, xs, zs, yc, railHalf(i), railTop);
    }
    const fl = L.flags[i]!;
    if (fl & (LFLAG.portalStart | LFLAG.portalEnd)) {
      const h = L.kind[i] === LINE_KIND.rail ? PORTAL_H_RAIL : PORTAL_H_ROAD;
      const w = L.kind[i] === LINE_KIND.rail ? PORTAL_W_RAIL : L.width[i]! / 4 + PORTAL_SIDE_ROAD;
      const m = xs.length - 1;
      for (const [on, a, b] of [
        [fl & LFLAG.portalStart, 0, 1],
        [fl & LFLAG.portalEnd, m, m - 1],
      ] as const) {
        if (!on || m < 1) continue;
        const dx = xs[a]! - xs[b]!;
        const dz = zs[a]! - zs[b]!;
        const l = Math.hypot(dx, dz) || 1;
        const y = heightAt(g, xs[a]!, zs[a]!) + lift;
        const hill = heightAt(g, xs[a]! + (dx / l) * 5, zs[a]! + (dz / l) * 5);
        const tracks = railHalf(i) ? [{ u: 0, half: railHalf(i), top: railTop }] : [];
        const minH = L.kind[i] === LINE_KIND.rail ? PORTAL_MIN_RAIL : PORTAL_MIN_ROAD;
        mouths.push({ x: xs[a]!, y, z: zs[a]!, dx: dx / l, dz: dz / l, w, h, minH, hill, tracks });
      }
    }
  }
  alignMouths(mouths, tunnelEnds);
  for (const p of clusterPortals(mouths))
    tunnelPortal(bridges, p.x, p.y, p.z, p.dx, p.dz, p.w, p.h, p.hill, p.tracks, p.minH);
  solid?.(bridges);
  const st = steel.take();
  const gr = ground.take();
  return { ground: gr && st ? merge(gr, st) : (gr ?? st), bridges: bridges.take(), walls: lowWalls.take(), raised }; // prettier-ignore
}
