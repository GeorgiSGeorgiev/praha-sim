"""`pp deck-profile`: the packed deck height along one OSM way, against the DEM below it. The way is
an OSM id (w123), a name, or a scene point "x,z" (the ways within 3 m of it); for a ground line the
graded profile (pack/grading.py: the height the terrain takes under it) is printed instead of a deck.

A diagnostic for bridge and tunnel heights (the Nusle bridge sagging into the valley): it rebuilds the
line table and the bridge groups the way 14_pack does (hung decks and the IPR fit, without building
lifts and clearance) and prints the group's land ends, its members and a profile every STEP_M metres
(DEM, packed deck, IPR deck). Reads 02/03/06 outputs and the IPR bridge model, writes nothing.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..boundaries import area_bbox
from ..context import Context
from ..fetch.common import ensure
from ..fetch.sources import IPR_BRIDGES_3D
from ..io import read_layer
from ..terrain import load_dem
from . import deck_ends, deck_surface, grading, meta, sidewalks, tram_join, underpass, water
from . import lines as ln
from .frame import to_scene
from .grading import sample_dem

STEP_M = 25.0


def _select(df, needle: str):
    if needle.startswith(("w", "r")) and needle[1:].isdigit():
        return df[df["osm_id"].astype(str) == needle]
    xz = needle.split(",")  # "x,z" (ways within 3 m) or "x,z,r" (within r metres)
    if len(xz) in (2, 3):
        try:
            p = shapely.Point(float(xz[0]), float(xz[1]))
            r = float(xz[2]) if len(xz) == 3 else 3.0
        except ValueError:
            p = None
        if p is not None:
            return df[df.geometry.distance(p) < r]
    return df[df["name"].astype(str) == needle]


def profile(ctx: Context, needle: str, step: float = STEP_M) -> int:
    dem = load_dem(ctx, "dem2")
    rgpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    ways = meta.scene_frame(read_layer(rgpkg, "ways"))
    rail = meta.scene_frame(read_layer(rgpkg, "rail"))
    picked = [_select(ways, needle), _select(rail, needle)]
    picked = [p for p in picked if len(p)]
    if not picked:
        print(f"[pp] no way or rail with osm_id or name {needle!r}")
        return 1
    lines, _ = tram_join.join_gaps(ln.prepare(ways, rail, dem))
    lines = ln.bridge_neighbours(lines)
    bh = ln.bridge_heights(lines, dem)
    lgpkg = ctx.paths.build("07_landuse") / "landuse.gpkg"
    ipr, osm = read_layer(lgpkg, "landuse"), read_layer(lgpkg, "osm_landuse")
    ipr = ipr[ipr["ground"].astype(bool)]
    wb = water.bodies(
        to_scene(ipr.geometry.to_numpy())[ipr["class_id"].to_numpy() == water.WATER_CLASS],
        to_scene(osm.geometry.to_numpy())[osm["class_id"].to_numpy() == water.WATER_CLASS],
    )
    print("[pp] land ends:", deck_ends.probe_land_ends(lines, bh, dem, wb))
    print("[pp] hung:", deck_surface.hang_decks(lines, bh, dem))
    surf, info = deck_surface.read_surface(
        ensure(ctx, "ipr_bridges_3d", IPR_BRIDGES_3D), area_bbox(ctx, 300.0)
    )
    print("[pp] IPR bridges 3D:", info)
    print("[pp] model ends:", deck_ends.lift_model_ends(lines, bh, dem, surf, wb))
    print("[pp] fit:", deck_surface.fit_decks(lines, bh, dem, surf, wb))
    rivers = deck_surface.river_groups(lines, bh, wb)
    geoms = lines["geometry"].to_numpy()
    tree = shapely.STRtree(geoms)
    # the profiles as the pack stage leaves them for the terrain steps (pack/stage_lines.py)
    P = grading.profiles(lines, dem)
    print("[pp] streets near tunnel mouths, evened out more:", getattr(P, "mouth_loose", None))
    underpass.lower_roads_under_decks(P, lines, bh, dem)
    grading.raise_roads_over_underpasses(P)
    underpass.road_clearance(P, lines, bh, dem)
    grading.meet_slab_decks(P, lines, bh, dem)
    met = deck_ends.meet_deck_ends(P, lines, bh, dem)
    print("[pp] deck ends met:", met)
    PP = grading.profiles(lines, dem, paths=True)
    sidewalks.follow_streets(PP, P)
    th = ln.tunnel_heights(lines, P, dem)
    graded_row = {int(r): (P, k) for k, r in enumerate(P.row)}
    graded_row |= {int(r): (PP, k) for k, r in enumerate(PP.row)}
    for df in picked:
        for _, w in df.iterrows():
            g = w.geometry
            print(
                f"\n{w.get('osm_id')} {w.get('name')} bridge={w.get('bridge')} tunnel={w.get('tunnel')} "
                f"layer={w.get('layer')} length={g.length:.0f} m"
            )
            mid = g.interpolate(0.5, normalized=True)
            cand = [int(i) for i in tree.query(mid, predicate="dwithin", distance=0.5)]
            if not cand:
                print("  not in the packed line table")
                continue
            # a bridge's midpoint can lie on the street it crosses: the line most like the whole way
            row = min(cand, key=lambda i: shapely.hausdorff_distance(geoms[i], g))
            kind = int(lines["kind"].iat[row])
            gid = int(bh.group[row])
            ports = [c for c in ("portal_start", "portal_end") if c in lines and bool(lines[c].iat[row])]
            cls = int(lines["cls"].iat[row])
            print(f"  line row {row}: kind {kind}, cls {cls}, group {gid} {' '.join(ports)}".rstrip())
            if gid >= 0:
                pts, hs = bh.ends[gid]
                members = int((bh.group == gid).sum())
                plane = gid in bh.planes
                print(f"  group {gid}: {members} lines, {len(pts)} land ends, {'plane' if plane else 'IDW'}")
                gd = sample_dem(dem, pts[:, 0], pts[:, 1])
                for p, h, d in zip(pts, hs, gd, strict=True):
                    print(f"    end ({p[0]:8.1f}, {p[1]:8.1f})  h {h:6.1f}  dem {d:6.1f}")
                for m in np.flatnonzero(bh.group == gid):
                    c = shapely.get_coordinates(geoms[m])
                    src = ways if int(lines["kind"].iat[m]) in (ln.KIND_ROAD, ln.KIND_ROAD_TUNNEL) else rail
                    near = src[src.geometry.distance(geoms[m].interpolate(0.5, normalized=True)) < 0.5]
                    tag = ", ".join(
                        f"{r.osm_id} {getattr(r, 'highway', getattr(r, 'railway', ''))} layer={r.layer}"
                        for r in near.itertuples()
                    )
                    print(
                        f"    member {m}: kind {int(lines['kind'].iat[m])} cls {int(lines['cls'].iat[m])} "
                        f"w {float(lines['width_m'].iat[m]):.1f} len {geoms[m].length:.0f} "
                        f"({c[0, 0]:.1f}, {c[0, 1]:.1f}) -> ({c[-1, 0]:.1f}, {c[-1, 1]:.1f})  [{tag}]"
                    )
            n = max(int(g.length // step), 1)
            s = np.linspace(0.0, g.length, n + 1)
            p = shapely.line_interpolate_point(g, s)
            xz = np.column_stack([shapely.get_x(p), shapely.get_y(p)])
            dem_h = sample_dem(dem, xz[:, 0], xz[:, 1])
            if row in bh.hung:
                print(f"  hung from row {bh.hung[row][0]}, {bh.hung[row][1]} m below its deck")
            ipr = (
                deck_surface.deck_at(surf, xz, bh.heights(row, xz, dem, lift=False), wb, dem, gid in rivers)
                if gid >= 0
                else dem_h * np.nan
            )
            if gid >= 0:
                deck = bh.heights(row, xz, dem)
            elif kind in (ln.KIND_ROAD, ln.KIND_RAIL) and row in graded_row:
                G, k = graded_row[row]
                gs = np.minimum(np.arange(G.count[k]) * grading.STEP_M, G.length[k])
                deck = np.interp(s, gs, G.h[G.start[k] : G.start[k] + G.count[k]])
                print("  ground line: 'deck' is its graded profile (a path: its level for terrain steps)")
            elif th is not None and kind in (ln.KIND_ROAD_TUNNEL, ln.KIND_RAIL_TUNNEL):
                deck = th.heights(row, xz)
            else:
                deck = dem_h
            print("       s        x        z     dem    deck     ipr")
            for a, b, c in zip(s, xz, zip(dem_h, deck, ipr, strict=True), strict=True):
                print(f"  {a:6.0f} {b[0]:8.1f} {b[1]:8.1f}  {c[0]:6.1f}  {c[1]:6.1f}  {c[2]:6.1f}")
    return 0
