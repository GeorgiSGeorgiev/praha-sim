"""`pp ground "x,z" ...`: the ground as the renderer draws it (LOD 0: graded, terraced, carved) near
scene points, and two checks over the whole area. It rebuilds the lines, decks and terrain steps the
way 14_pack does, without buildings or tiles, in about a minute, and writes nothing.

- `under_decks`: roads and tracks passing under a bridge deck where the drawn ground stands over the
  line's own level inside its width (trucks climbed the bank under Hlávkův most, user 2026-12-22).
- `deck_steps`: deck ends where the line going on lies off the deck's height (a gap in the road).
"""

from __future__ import annotations

import time

import numpy as np
import shapely

from ..areas import TILE_SIZE
from ..context import Context, StageReport
from ..io import read_layer
from ..terrain import load_dem
from . import drawn_ground, evenness, grading, path_level, stage_lines, steps, water
from . import lines as ln
from .frame import to_scene
from .terrain_tiles import LOD_CELL, tile_terrain

OVER_M = 0.5  # ground this far over a line's level inside its width stands in the way
GAP_M = 0.5  # a deck end this far off the line going on is a visible step
SHOW = 40


def _pieces(ctx: Context, dem) -> tuple:
    lgpkg = ctx.paths.build("07_landuse") / "landuse.gpkg"
    ipr, osm = read_layer(lgpkg, "landuse"), read_layer(lgpkg, "osm_landuse")
    ipr = ipr[ipr["ground"].astype(bool)]
    wb = water.bodies(
        to_scene(ipr.geometry.to_numpy())[ipr["class_id"].to_numpy() == water.WATER_CLASS],
        to_scene(osm.geometry.to_numpy())[osm["class_id"].to_numpy() == water.WATER_CLASS],
    )
    return wb, water.split_by_tiles(wb, dem)


class Ground:
    """The rebuilt lines and the drawn ground of the tiles asked for (computed once each)."""

    def __init__(self, ctx: Context, within=None):
        self.dem = load_dem(ctx, "dem2")
        wb, self.pieces = _pieces(ctx, self.dem)
        self.rep = StageReport()
        self.gl = stage_lines.ground(
            ctx, self.rep, self.dem, np.empty(0, dtype=object), wb, self.pieces, within
        )
        self.within = within
        self.terrace = steps.terrace_of(self.gl.step_list, self.gl.profiles)
        self.step_lines = [shapely.LineString(s.xz) for s in self.gl.step_list]
        self.grids: dict = {}
        self.drawn = drawn_ground.DrawnGround(self.grids, self.step_lines)

    def settle(self) -> dict:
        """All the ground under the lines, and its corners off the ways beside walls as in 14_pack."""
        P = self.gl.profiles
        for geoms in (P.geoms, P.paths.geoms):
            _line, _s, x, z = evenness.samples(geoms)
            self.at(x, z)
        return path_level.settle(P, self.drawn, self.step_lines, self.gl.lines)[1]

    def at(self, x: np.ndarray, z: np.ndarray) -> np.ndarray:
        x, z = np.asarray(x, float), np.asarray(z, float)
        keys = np.unique(np.floor(np.column_stack([x, z]) / TILE_SIZE).astype(int), axis=0)
        for tx, tz in keys.tolist():
            if (tx, tz) not in self.grids:
                near = [
                    p
                    for dx in (-1, 0, 1)
                    for dz in (-1, 0, 1)
                    for p in self.pieces.get((tx + dx, tz + dz), [])
                ]
                self.grids[tx, tz] = tile_terrain(self.dem, tx, tz, 0, near, self.gl.profiles, self.terrace)
        return self.drawn.at(x, z)


def under_decks(G: Ground) -> list[list]:
    """[over m, x, z, headroom m, line row] of each graded line under a deck with ground in its way."""
    lines, P, bh = G.gl.lines, G.gl.profiles, G.gl.bh
    kind = lines["kind"].to_numpy()
    geoms = lines["geometry"].to_numpy()
    decks = np.flatnonzero(
        lines["bridge"].to_numpy(dtype=bool)
        & ~lines["deck_drop"].to_numpy(dtype=bool)
        & (bh.group >= 0)
        & np.isin(kind, (ln.KIND_ROAD, ln.KIND_RAIL))
    )
    tree = shapely.STRtree(geoms[decks])
    half = lines["width_m"].to_numpy(dtype=float)[decks] / 2
    pi, di = tree.query(P.geoms, predicate="crosses")
    s_of, i_of, d_of = [], [], []
    for i, d in zip(pi.tolist(), di.tolist(), strict=True):
        cut = shapely.intersection(P.geoms[i], shapely.buffer(geoms[decks[d]], half[d], cap_style="flat"))
        for part in shapely.get_parts(cut):
            if part.geom_type != "LineString" or part.length < 1:
                continue
            a, b = sorted(shapely.line_locate_point(P.geoms[i], shapely.get_point(part, [0, -1])).tolist())
            s = np.arange(a, b + 0.1, 2.0)
            s_of.append(s)
            i_of.append(np.full(len(s), i))
            d_of.append(np.full(len(s), d))
    if not s_of:
        return []
    s, i, d = np.concatenate(s_of), np.concatenate(i_of), np.concatenate(d_of)
    p = shapely.line_interpolate_point(P.geoms[i], s)
    q = shapely.line_interpolate_point(P.geoms[i], np.minimum(s + 0.5, P.length[i]))
    o = shapely.line_interpolate_point(P.geoms[i], np.maximum(s - 0.5, 0))
    ux, uz = shapely.get_x(q) - shapely.get_x(o), shapely.get_y(q) - shapely.get_y(o)
    n = np.maximum(np.hypot(ux, uz), 1e-9)
    f = np.linspace(-1, 1, 9)[None, :] * np.maximum(P.half[i] - 0.3, 0.3)[:, None]
    x = shapely.get_x(p)[:, None] - (uz / n)[:, None] * f
    z = shapely.get_y(p)[:, None] + (ux / n)[:, None] * f
    level = grading.profile_height(P, i, s)
    g = G.at(x.ravel(), z.ravel()).reshape(x.shape)
    deck = np.full(len(s), np.nan)
    for k in np.unique(d):
        m = d == k
        deck[m] = bh.heights(
            int(decks[k]), np.column_stack([shapely.get_x(p[m]), shapely.get_y(p[m])]), G.dem
        )
    # (a deck at the line's own level joins it; it does not pass over it)
    over = np.where((deck - level > 2.0)[:, None], g - level[:, None], -np.inf)
    out = []
    for k in np.unique(i):
        m = np.flatnonzero(i == k)
        a, b = np.unravel_index(int(np.nanargmax(over[m])), over[m].shape)
        w = over[m][a, b]
        if w > OVER_M:
            r = m[a]
            row = int(P.row[k])
            out.append(
                [round(float(w), 1), round(x[r, b]), round(z[r, b]), round(float(deck[r] - g[r, b]), 1), row]
            )
    return sorted(out, reverse=True)


def deck_steps(G: Ground) -> list[list]:
    """[ground - deck m, x, z, line row] at deck ends a graded line goes on from, off by over GAP_M."""
    lines, P, bh = G.gl.lines, G.gl.profiles, G.gl.bh
    geoms = lines["geometry"].to_numpy()
    rows = np.flatnonzero(
        lines["bridge"].to_numpy(dtype=bool) & ~lines["deck_drop"].to_numpy(dtype=bool) & (bh.group >= 0)
    )
    rail = P.rail
    out, seen = [], set()
    for at_end in (False, True):
        ends = shapely.get_point(P.geoms, -1 if at_end else 0)
        tree = shapely.STRtree(np.concatenate([shapely.get_point(geoms[rows], k) for k in (0, -1)]))
        pi, ri = tree.query(ends, predicate="dwithin", distance=0.3)
        for i, r in zip(pi.tolist(), ri.tolist(), strict=True):
            row = int(rows[r % len(rows)])
            if bool(rail[i]) != (int(lines["kind"].iat[row]) == ln.KIND_RAIL):
                continue
            s = np.minimum(np.array([1.0, 4.0]), P.length[i])
            q = shapely.line_interpolate_point(P.geoms[i], P.length[i] - s if at_end else s)
            deck = float(bh.heights(row, np.array([[ends[i].x, ends[i].y]]), G.dem)[0])
            g = G.at(shapely.get_x(q), shapely.get_y(q)) - deck
            w = float(g[int(np.nanargmax(np.abs(g)))]) if np.isfinite(g).any() else 0.0
            key = (round(ends[i].x), round(ends[i].y))
            if abs(w) > GAP_M and key not in seen:
                seen.add(key)
                out.append([round(w, 1), *key, int(P.row[i])])
    return sorted(out, key=lambda r: -abs(r[0]))


def _crossed(G: Ground, Q, i: int) -> list[list]:
    lines, bh, P = G.gl.lines, G.gl.bh, G.gl.profiles
    out = []
    for r in np.flatnonzero(shapely.crosses(lines["geometry"].to_numpy(), Q.geoms[i])).tolist():
        if int(lines["kind"].iat[r]) not in (ln.KIND_ROAD, ln.KIND_RAIL):
            continue
        p = shapely.get_point(shapely.shortest_line(Q.geoms[i], lines["geometry"].iat[r]), 0)
        s = float(shapely.line_locate_point(Q.geoms[i], p))
        deck = bool(lines["bridge"].iat[r]) and bh.group[r] >= 0
        h = float(bh.heights(r, np.array([[p.x, p.y]]), G.dem)[0]) if deck else np.nan
        for k in np.flatnonzero(P.row == r).tolist() if not deck else []:
            h = float(grading.profile_height(P, np.array([k]), shapely.line_locate_point(P.geoms[[k]], p))[0])
        own = float(grading.profile_height(Q, np.array([i]), np.array([s]))[0])
        out.append([round(s), r, "deck" if deck else "ground", round(h, 1), "own", round(own, 1)])
    return sorted(out)


def lines_at(G: Ground, x: float, z: float, radius: float) -> None:
    """Prints the ways at a point: their own level there and the drawn ground on them."""
    P, lines = G.gl.profiles, G.gl.lines
    here = shapely.Point(x, z)
    for name, Q in (("street/track", P), ("path", P.paths)):
        d = shapely.distance(Q.geoms, here)
        for i in np.flatnonzero(d < radius)[np.argsort(d[d < radius])][:8].tolist():
            s = shapely.line_locate_point(Q.geoms[i], here) + np.array([-10.0, -5.0, 0.0, 5.0, 10.0])
            s = s[(s >= 0) & (s <= Q.length[i])]
            p = shapely.line_interpolate_point(Q.geoms[i], s)
            level = grading.profile_height(Q, np.full(len(s), i), s)
            drawn = G.at(shapely.get_x(p), shapely.get_y(p))
            row = int(Q.row[i])
            print(
                f"  {name} row {row} cls {lines['cls'].iat[row]} {d[i]:.1f} m off, half {Q.half[i]:.1f}, "
                f"{Q.length[i]:.0f} m long: level {np.round(level, 1).tolist()} "
                f"drawn {np.round(drawn, 1).tolist()}"
            )
            if name == "path":  # what it crosses: [distance along, row, "deck" or "ground", its level]
                print(f"    crosses {_crossed(G, Q, i)}")


PORTAL_NEAR_M = 20.0  # tunnel mouths this near a probed point are described


def path_evenness(G: Ground) -> dict:
    """evenness.report for footways and paths (no stairs)."""
    P, Q = G.gl.profiles, G.gl.profiles.paths
    cls = G.gl.lines["cls"].to_numpy()[Q.row]
    return evenness.paths_report(P, Q, cls, ln.ROAD_CLASS["steps"], G.at)


def report(ctx: Context, points: list[str], radius: float, within: float | None = None) -> int:
    t0 = time.perf_counter()
    box = None
    if within:  # only the lines this near the points: a try at one place in a minute or less
        at = np.array([[float(v) for v in p.split(",")] for p in points])
        box = shapely.box(*(at.min(axis=0) - within), *(at.max(axis=0) + within))
    G = Ground(ctx, box)
    print(f"[pp] lines, decks and steps rebuilt in {time.perf_counter() - t0:.0f} s")
    for k in ("deck_land_ends", "deck_model_ends", "deck_ends_on_model", "deck_ends_met", "terrain_steps"):
        print(f"[pp] {k}: {G.rep.counts[k]}")
    print("[pp] corners beside walls:", {k: v for k, v in G.settle().items() if k != "ramps_x_z_m"})
    cell = LOD_CELL[0]
    for pt in points:
        x, z = (float(v) for v in pt.split(","))
        xs = np.arange(np.floor((x - radius) / cell), np.ceil((x + radius) / cell) + 1) * cell
        zs = np.arange(np.floor((z - radius) / cell), np.ceil((z + radius) / cell) + 1) * cell
        X, Z = np.meshgrid(xs, zs)
        g = G.at(X.ravel() + 1e-6, Z.ravel() + 1e-6).reshape(X.shape)
        print(f"\ndrawn ground near ({x:.1f}, {z:.1f}), columns x, rows z")
        print("          " + "".join(f"{v:7.0f}" for v in xs))
        for zz, row in zip(zs, g, strict=True):
            print(f"  {zz:7.0f} " + "".join(f"{v:7.1f}" for v in row))
        lines_at(G, x, z, radius)
        here = shapely.Point(x, z)
        for st, line in zip(G.gl.step_list, G.step_lines, strict=True):
            d = line.distance(here)
            if d < radius:
                a, b = st.xz[0], st.xz[-1]
                print(
                    f"  step ({st.source}) {d:.1f} m off, ({a[0]:.0f}, {a[1]:.0f}) -> "
                    f"({b[0]:.0f}, {b[1]:.0f}): top {st.top.min():.1f}-{st.top.max():.1f}, "
                    f"foot {st.bottom.min():.1f}-{st.bottom.max():.1f}"
                )
        for p in G.gl.profiles.portals or []:
            if np.hypot(p.x - x, p.z - z) < radius + PORTAL_NEAR_M and np.isfinite(p.track):
                walls = [
                    f"{sd:+.0f}: {off:.1f} m planned, "
                    + ("no drawn line" if wl is None else f"drawn from {np.round(wl.coords[0], 1).tolist()}")
                    for sd, off, wl in zip(p.wall_sides, p.wall_offs, p.wall_lines or (), strict=False)
                ]
                print(
                    f"  tunnel mouth ({p.x:.1f}, {p.z:.1f}) into ({p.dx:.2f}, {p.dz:.2f}): "
                    f"track {p.track:.1f}, top {p.top:.1f}, half {p.half:.1f}; walls {walls or 'none'}"
                )
    bad = under_decks(G)
    print(f"\n[pp] lines under a deck with the ground over {OVER_M} m in their way: {len(bad)}")
    print("     (over m, x, z, headroom m, line row):", bad[:SHOW])
    gaps = deck_steps(G)
    print(f"[pp] deck ends over {GAP_M} m off the line going on: {len(gaps)}")
    print("     (ground - deck m, x, z, line row):", gaps[:SHOW])
    P = G.gl.profiles
    print("[pp] lines settled:", G.rep.counts["lines_settled"])
    print("[pp] streets and tracks:", evenness.report(P, G.gl.lines["cls"].to_numpy()[P.row], G.at))
    print("[pp] footpaths:", path_evenness(G))
    print(f"[pp] {time.perf_counter() - t0:.0f} s")
    return 0
