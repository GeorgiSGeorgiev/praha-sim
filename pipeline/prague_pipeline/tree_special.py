"""Trees somebody has named: the memorial trees of the state register (AOPK ČR, CC BY 4.0) and the trees of
park signs (data/curated/parks/*_sign_trees.yaml, species and rough places). Each name goes to the measured
crown that stands nearest to it, one crown each; a name without a crown near it is left out. And the shares of
kinds in parks whose trees a source describes (tree_mixes.yaml).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
import yaml

from . import tree_kinds
from .context import Context
from .crs import gdf_to_5514
from .fetch.common import ensure
from .fetch.sources import MEMORIAL_TREES

CURATED = Path(__file__).resolve().parents[2] / "data" / "curated" / "parks"
MEMORIAL_WITHIN_M = 15.0  # the register's points lie on the trunk or a few metres off it
MIN_HEIGHT_M = 5.0
WET_KINDS = ("willow", "alder", "redwood")  # by a pond, these are given the crown at the water first
WET_BONUS_M = 12.0


def _to_5514(lon, lat) -> np.ndarray:
    import geopandas as gpd

    g = gpd.GeoDataFrame(geometry=shapely.points(lon, lat), crs="EPSG:4326")
    return shapely.get_coordinates(gdf_to_5514(g).geometry.to_numpy())


def named(ctx: Context) -> pd.DataFrame:
    """x, y (EPSG:5514), kind, within (m), from: the nearest-first match order of `give`."""
    rows = []
    doc = json.loads(Path(ensure(ctx, "memorial_trees", MEMORIAL_TREES)).read_text(encoding="utf-8"))
    for f in doc.get("features", []):
        kind = tree_kinds.of_name(*_words((f.get("properties") or {}).get("NAZEV") or ""))
        geo = f.get("geometry") or {}
        pts = geo.get("coordinates") or []
        if geo.get("type") == "Point":
            pts = [pts]
        if kind is not None:
            rows += [(p[0], p[1], kind, MEMORIAL_WITHIN_M, "memorial") for p in pts]
    for path in sorted(CURATED.glob("*_sign_trees.yaml")):
        d = yaml.safe_load(path.read_text(encoding="utf-8"))
        for t in d["trees"]:
            kind = tree_kinds.of_name(t["taxon"])
            if kind is not None:
                rows.append((t["lon"], t["lat"], kind, float(d["within_m"]), "sign"))
    df = pd.DataFrame(rows, columns=["x", "y", "kind", "within", "from"])
    if len(df):
        df[["x", "y"]] = _to_5514(df["x"].to_numpy(), df["y"].to_numpy())
    return df


def mixes(x: np.ndarray, y: np.ndarray) -> list[tuple[str, np.ndarray, dict]]:
    """(park, which of the trees stand in it, shares of its kinds); the first that has a tree keeps it."""
    doc = yaml.safe_load((CURATED / "tree_mixes.yaml").read_text(encoding="utf-8"))
    free, out = np.ones(len(x), bool), []
    for a in doc["areas"]:
        cx, cy = _to_5514([a["location"]["lon"]], [a["location"]["lat"]])[0]
        at = free & (np.hypot(x - cx, y - cy) < a["r_m"])
        free &= ~at
        out.append((a["id"], at, a["mix"]))
    return out


def _words(name: str) -> list[str]:
    """The register's names are free text ("Velký dub letní", "Lípy u kostela"): every word is tried."""
    singular = {"lípy": "lípa", "duby": "dub", "buky": "buk", "platany": "platan", "jasany": "jasan"}
    return [singular.get(w, w) for w in re.findall(r"\w+", name.lower())]


def give(df: pd.DataFrame, names: pd.DataFrame, place: np.ndarray) -> tuple[pd.DataFrame, dict]:
    """`df` (trees with x, y, height_m, known) with the kinds of `names` on the crowns nearest to them."""
    if not len(names) or not len(df):
        return df, {"named": 0, "without_a_crown": len(names)}
    tall = np.flatnonzero(df["height_m"].to_numpy(dtype=float) >= MIN_HEIGHT_M)
    x, y = df["x"].to_numpy(dtype=float)[tall], df["y"].to_numpy(dtype=float)[tall]
    at_water = np.asarray(place)[tall] == "water"
    pairs = []
    for i, n in enumerate(names.itertuples()):
        d = np.hypot(x - n.x, y - n.y)
        near = np.flatnonzero(d <= n.within)
        cost = d[near]
        if tree_kinds.KINDS[n.kind] in WET_KINDS and at_water[near].any():
            cost = cost - WET_BONUS_M * at_water[near]
        pairs += [(c, i, j) for c, j in zip(cost.tolist(), near.tolist(), strict=True)]
    known = df["known"].to_numpy(dtype=object).copy()
    done, used = set(), set()
    for _, i, j in sorted(pairs):
        if i in done or j in used:
            continue
        done.add(i)
        used.add(j)
        known[tall[j]] = int(names["kind"].iloc[i])
    return df.assign(known=known), {"named": len(done), "without_a_crown": len(names) - len(done)}
