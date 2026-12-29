"""`pp gardens --at x,z`: what the sources and the last build hold round one point of the scene."""

from __future__ import annotations

import colorsys
import gzip
import json
from pathlib import Path

import numpy as np
import pandas as pd
import shapely

from ..areas import WEB_DATA
from ..context import Context
from ..io import read_layer
from ..pack.frame import to_scene
from .cells import CELL_M
from .things import KINDS


def _near(geoms: np.ndarray, at, r: float) -> np.ndarray:
    return shapely.intersects(geoms, at.buffer(r))


def published(x: float, z: float, r: float) -> None:
    """What stands there in the published squares, nearest first."""
    rows = []
    for i in range(int((x - r) // CELL_M), int((x + r) // CELL_M) + 1):
        for j in range(int((z - r) // CELL_M), int((z + r) // CELL_M) + 1):
            f = WEB_DATA / "gardens" / f"{i}_{j}.json.gz"
            if f.exists():
                d = json.loads(gzip.decompress(f.read_bytes()))
                rows += [(KINDS[t[0]], d["x"] + t[1] / 100, d["z"] + t[2] / 100, t[3]) for t in d["things"]]
    t = pd.DataFrame(rows, columns=["thing", "x", "z", "turn"])
    t["d"] = np.hypot(t["x"] - x, t["z"] - z).round(1)
    t = t[(t["d"] <= r) & (t["thing"] != "shrub")].sort_values("d")
    print(f"published: {len(t)} things\n{t.groupby('thing').head(3).to_string(index=False)}")


def show(ctx: Context, x: float, z: float, r: float) -> None:
    at = shapely.Point(x, z)
    published(x, z, r)
    table = ctx.paths.build("17_gardens") / "properties.csv"
    if table.exists():
        prop = pd.read_csv(table)
        d = np.hypot(prop["x"] - x, prop["z"] - z)
        print(prop.assign(d=d.round()).sort_values("d").head(6).to_string(index=False))
    f = ctx.paths.build("16_plots") / "plots.gpkg"
    box = (x - r, z - r, x + r, z + r)
    for name in ("lines", "areas", "plots"):
        t = read_layer(f, name, bbox=box)
        t = t[_near(t.geometry.to_numpy(), at, r)]
        size = shapely.length if name == "lines" else shapely.area
        keys = ["land"] if name == "plots" else ["kind", "sub"]
        s = t.assign(size=size(t.geometry.to_numpy())).groupby(keys)["size"].agg(["count", "sum", "max"])
        print(f"{name}:\n{s.round(1).to_string()}")
    for stage, file, name, cols in (
        ("06_roads", "roads.gpkg", "ways", ["highway", "surface", "width_m"]),
        ("07_landuse", "landuse.gpkg", "landuse", ["kind", "class_id"]),
        ("07_landuse", "landuse.gpkg", "osm_landuse", None),
        ("07_landuse", "landuse.gpkg", "trees", ["source", "kind", "height_m"]),
    ):
        t = read_layer(ctx.paths.build(stage) / file, name)
        g = to_scene(t.geometry.to_numpy())
        hit = _near(g, at, r)
        t = t[hit]
        cols = cols or [c for c in t.columns if c != "geometry"][:7]
        t = pd.DataFrame(t[cols]).assign(m2=shapely.area(g[hit]).round(), m=shapely.length(g[hit]).round())
        print(f"{name}: {len(t)}\n{t.sort_values('m2', ascending=False).head(18).to_string(index=False)}")


def draw(ctx: Context, x: float, z: float, r: float, out: Path) -> None:
    """The mapped areas and lines round a point as a plan (SVG, north up), each kind in its colour."""
    box = (x - r, z - r, x + r, z + r)
    f = ctx.paths.build("16_plots") / "plots.gpkg"
    rows, legend = [], {}
    for name in ("areas", "lines"):
        t = read_layer(f, name, bbox=box)
        for g, k, sub in zip(t.geometry, t["kind"], t["sub"], strict=True):
            hue = colorsys.hls_to_rgb((k * 0.618) % 1, 0.35 + 0.1 * (sub % 4), 0.8)
            col = "#" + "".join(f"{int(255 * v):02x}" for v in hue)
            legend[f"{name[0]}{k}/{sub}"] = col
            for part in shapely.get_parts(g):
                rings = [part.exterior, *part.interiors] if name == "areas" else [part]
                d = "".join(
                    "M" + "L".join(f"{a:.1f},{b:.1f}" for a, b in shapely.get_coordinates(q)) for q in rings
                )
                fill = f'fill="{col}" fill-opacity=".55" fill-rule="evenodd"' if name == "areas" else ""
                fill = fill or f'fill="none" stroke="{col}" stroke-width=".6"'
                rows.append(f'<path d="{d}" {fill}/>')
    keys = "".join(
        f'<text x="{x - r + 2}" y="{z - r + 6 + 5 * i}" font-size="5" fill="{c}">{k}</text>'
        for i, (k, c) in enumerate(sorted(legend.items()))
    )
    out.write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x - r} {z - r} {2 * r} {2 * r}" width="900" '
        f'height="900"><rect x="{x - r}" y="{z - r}" width="100%" height="100%" fill="#fff"/>'
        + "".join(rows) + keys + "</svg>",
        encoding="utf-8",
    )  # fmt: skip
