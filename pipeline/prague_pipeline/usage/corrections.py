"""Corrections by hand (data/curated/building_use.yaml): they win over every rule and survive new data, since
a building is found by its place, not by its number."""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from ..crs import wgs84_to_5514
from ..era.build import load_curated
from . import rules as R

FILE = "building_use"


def check(rec: dict) -> list[str]:
    out = []
    if rec.get("class") not in R.CLASS_ID:
        out.append(f"'class' must be one of {sorted(R.CLASS_ID)}")
    if rec.get("kind") and rec["kind"] not in R.KINDS:
        out.append(f"'kind' must be one of {[k for k in R.KINDS if k]}")
    if not isinstance(rec.get("location"), dict) or not {"lat", "lon"} <= set(rec["location"]):
        out.append("'location' (lat, lon of a point inside the building) is required")
    return out


def apply(use: pd.DataFrame, b: gpd.GeoDataFrame, recs: list[dict] | None = None) -> int:
    """Write the corrections into `use` (rows as in `b`); returns how many buildings they set."""
    recs = load_curated(FILE) if recs is None else recs
    if not recs:
        return 0
    fp = b.geometry.to_numpy()
    lon = np.array([r["location"]["lon"] for r in recs], dtype=float)
    lat = np.array([r["location"]["lat"] for r in recs], dtype=float)
    x, y = wgs84_to_5514().transform(lon, lat)
    pts = shapely.points(x, y)
    hit = dict(zip(*shapely.STRtree(fp).query(pts, predicate="within"), strict=True))
    n = 0
    for k, r in enumerate(recs):
        if k not in hit:
            continue
        i = hit[k]
        use.loc[i, ["class_id", "class", "confidence"]] = [R.CLASS_ID[r["class"]], r["class"], "high"]
        use.loc[i, "kind"] = r.get("kind") or ("structure" if r["class"] == "technical" else "")
        use.loc[i, "look"] = {
            "technical": R.LOOK_OF_KIND.get(r.get("kind"), "shed"),
            "outbuilding": "shed",
        }.get(r["class"], "")
        use.loc[i, "estimated"] = False
        use.loc[i, "reasons"] = "by_hand"
        n += 1
    return n
