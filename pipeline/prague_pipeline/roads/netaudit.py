"""`pp net-audit`: counts and the worst places of each car-network fault in the built 06 graph.

Reads `06_roads/roads.gpkg` (edges, ways) and prints scene coordinates (x east, z = -north) so the
places can be looked at in the app. The checks live in roads/netcheck.py.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..boundaries import area_polygon
from ..context import Context
from ..io import read_layer
from ..pack.frame import krovak_to_scene
from . import netcheck as nc
from .cleanup import snappable

GRAPH_BUFFER_M = 1000.0  # 06_roads GRAPH_BUFFER: dead ends near this cut are not faults
CUT_INSET_M = 50.0
DRAWN_NEAR_M = 2.5  # a drawn drivable way farther than this from every graph edge is not a car path
DRAWN_MIN_M = 10.0


def audit(edges: pd.DataFrame, inner=None) -> dict[str, pd.DataFrame]:
    """All checks on a graph table (columns u, v, oneway, highway, name, bridge, tunnel, layer, geometry)."""
    g = edges.geometry.to_numpy()
    u, v = edges["u"].to_numpy(), edges["v"].to_numpy()
    lvl = nc.level_key(edges["bridge"].to_numpy(), edges["tunnel"].to_numpy(), edges["layer"].to_numpy())
    one = edges["oneway"].to_numpy()
    dup = nc.duplicates(g, u, v, one, lvl)
    big = nc.components(u, v)
    du, dv = nc.end_degrees(u, v)
    orphan = np.flatnonzero(~big | ((du == 1) & (dv == 1)))
    mid = shapely.line_interpolate_point(g[orphan], 0.5, normalized=True)
    orph = pd.DataFrame(
        {
            "edge": orphan,
            "kind": np.where(big[orphan], "both-dead", "component"),
            "length_m": shapely.length(g[orphan]).round(1),
            "x": shapely.get_x(mid),
            "y": shapely.get_y(mid),
        }
    )
    gaps = nc.dead_end_gaps(g, u, v, edges["highway"].to_numpy(), lvl, edges["name"].to_numpy(), inner)
    kinks = nc.kinks(g, u, v)
    kinks["highway"] = edges["highway"].to_numpy()[kinks["edge"].to_numpy(dtype=int)]
    return {
        "duplicate": dup,
        "orphan": orph,
        "gap": gaps,
        "kink": kinks,
    }


def drawn_only(ways: pd.DataFrame, edges: pd.DataFrame, poly) -> pd.DataFrame:
    """Drivable drawn ways inside the area that no graph edge follows for at least half their length."""
    w = ways[ways["drivable"].astype(bool) & ~ways["area"].astype(bool)]
    w = w[shapely.intersects(w.geometry.to_numpy(), poly)]
    geoms = w.geometry.to_numpy()
    length = shapely.length(geoms)
    k = np.maximum(1, np.ceil(length / 5.0)).astype(int)
    row = np.repeat(np.arange(len(w)), k)
    first = np.repeat(np.cumsum(k) - k, k)
    pts = shapely.line_interpolate_point(
        geoms[row], (np.arange(len(row)) - first + 0.5) / k[row], normalized=True
    )
    tree = shapely.STRtree(edges.geometry.to_numpy())
    near = np.zeros(len(row), bool)
    near[np.unique(tree.query(pts, predicate="dwithin", distance=DRAWN_NEAR_M)[0])] = True
    share = 1 - np.bincount(row, weights=near, minlength=len(w)) / k
    sel = (share >= 0.5) & (length >= DRAWN_MIN_M)
    mid = shapely.line_interpolate_point(geoms[sel], 0.5, normalized=True)
    return pd.DataFrame(
        {
            "osm_id": w["osm_id"].to_numpy()[sel],
            "highway": w["highway"].to_numpy()[sel],
            "uncovered": share[sel].round(2),
            "length_m": length[sel].round(1),
            "x": shapely.get_x(mid),
            "y": shapely.get_y(mid),
        }
    )


def summary(res: dict[str, pd.DataFrame]) -> dict[str, int]:
    d, o, g = res["duplicate"], res["orphan"], res["gap"]
    return {
        "dup_stubs": int((d["kind"] == "stub").sum()),
        "dup_doubled": int((d["kind"] == "dup").sum()),
        "orphan_edges": int((o["kind"] == "component").sum()),
        "orphan_both_dead": int((o["kind"] == "both-dead").sum()),
        "false_dead_ends": len(g),
        "false_dead_ends_snappable": int(snappable(g).sum()) if len(g) else 0,
        "kink_vertices": len(res["kink"]),
        "kink_vertices_not_service": int((res["kink"]["highway"] != "service").sum()),
        "kink_edges": int(res["kink"]["edge"].nunique()),
    }


def _scene(df: pd.DataFrame) -> pd.DataFrame:
    x, z = krovak_to_scene(df["x"].to_numpy(dtype=float), df["y"].to_numpy(dtype=float))
    return df.drop(columns=["x", "y", "px", "py"], errors="ignore").assign(x=np.round(x, 1), z=np.round(z, 1))


def _named(df: pd.DataFrame, edges: pd.DataFrame) -> pd.DataFrame:
    e = df["edge"].to_numpy()
    name = edges["name"].astype("string").fillna("").to_numpy()
    out = df.assign(
        edge_id=edges["edge_id"].to_numpy()[e],
        highway=edges["highway"].to_numpy()[e],
        oneway=edges["oneway"].to_numpy()[e],
        name=name[e],
    )
    if "partner" in df:
        p = df["partner"].to_numpy()
        out = out.assign(beside=[f"{edges['highway'].iat[i]}:{name[i]}" if i >= 0 else "" for i in p])
    return out.drop(columns=["partner"], errors="ignore")


def run(ctx: Context, top: int = 20) -> int:
    gpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    if not gpkg.exists():
        print("[pp] 06_roads is not built")
        return 1
    edges = read_layer(gpkg, "edges")
    poly = area_polygon(ctx)
    res = audit(edges, poly.buffer(GRAPH_BUFFER_M - CUT_INSET_M))
    drawn = drawn_only(read_layer(gpkg, "ways"), edges, poly)
    counts = {**summary(res), "drawn_only_drivable_ways": len(drawn)}
    print(f"net-audit {ctx.area.name}: {len(edges)} edges")
    for k, n in counts.items():
        print(f"  {k:<28} {n}")
    order = {
        "duplicate": (["share", "length_m"], [False, False]),
        "orphan": (["length_m"], [False]),
        "gap": (["name_match", "gap"], [False, True]),
        "kink": (["turn_deg"], [False]),
    }
    with pd.option_context("display.width", 200, "display.max_columns", 20, "display.max_colwidth", 28):
        for kind, df in res.items():
            if not len(df):
                continue
            by, asc = order[kind]
            worst = _scene(_named(df.sort_values(by, ascending=asc).head(top), edges))
            print(f"\n{kind}: worst {len(worst)} of {len(df)}")
            print(worst.drop(columns=["edge"]).to_string(index=False))
        if len(drawn):
            worst = _scene(drawn.sort_values("length_m", ascending=False).head(top))
            print(f"\ndrawn-only drivable ways: worst {len(worst)} of {len(drawn)}")
            print(worst.to_string(index=False))
    return 0
