"""The small bridges on footpaths: which are of wood, and what railing they have.

OSM tags the surface of a deck; a wooden one is drawn as timber (road classes 17 to 19, only in packed
lines). What the railings look like is recorded nowhere: Stromovka's bridges have the bent handrails of
the user's picture (estimate), its boardwalks none, all others plain posts with rails."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import shapely
import yaml

WOOD_BENT, WOOD_BOARDWALK, WOOD_PLAIN = 17, 18, 19
MAX_W_M, MAX_LEN_M = 6.0, 40.0
BENT_W_M = 3.0  # as wide as the bridge of the picture looks (estimate), where no width is mapped
FLUSH_M = 0.05  # a small footbridge ends level with its path (0.5 m was a step across it, 2026-12-30)
FOOT_CLASSES = (11, 12, 13)  # footway, cycleway, path
PARK = "stromovka.yaml"


def listed(curated: Path) -> dict[str, int]:
    """OSM way id -> class of the wooden bridges in the park's list."""
    path = curated / "parks" / PARK
    if not path.exists():
        return {}
    out = {}
    for b in yaml.safe_load(path.read_text(encoding="utf-8"))["bridges"]["list"]:
        if b.get("surface") == "wood":
            way = "w" + b["location"]["osm"].split("/")[1]
            out[way] = WOOD_BOARDWALK if "boardwalk" in b.get("type", "") else WOOD_BENT
    return out


def wood_class(ways: pd.DataFrame, curated: Path) -> np.ndarray:
    """Per way: the class of a short wooden footbridge, else 0."""
    known = listed(curated)
    cls = ways["osm_id"].astype(str).map(known).fillna(WOOD_PLAIN).to_numpy(dtype=int)
    # (an unmapped width is a street's here and says nothing: 67 of 72 wooden bridges were lost to it)
    guessed = ways["width_estimate"].to_numpy(dtype=bool) if "width_estimate" in ways else False
    size = (guessed | (ways["width_m"].to_numpy(dtype=float) <= MAX_W_M)) & (
        shapely.length(ways.geometry.to_numpy()) <= MAX_LEN_M
    )
    foot = ways["highway"].isin(["footway", "path", "cycleway", "track", "pedestrian"]).to_numpy()
    wood = (ways["surface"].fillna("") == "wood").to_numpy(dtype=bool)
    return np.where(ways["bridge"].astype(bool).to_numpy() & wood & size & foot, cls, 0)


def widen(lines: pd.DataFrame) -> pd.DataFrame:
    """The bridges with bent handrails at the width of the picture, not of a trodden path."""
    if "wood" not in lines:
        return lines
    w = lines["width_m"].to_numpy(dtype=float)
    bent = lines["wood"].to_numpy() == WOOD_BENT
    return lines.assign(width_m=np.where(bent, np.maximum(w, BENT_W_M), w))


def small(decks: pd.DataFrame) -> bool:
    """All decks of one bridge carry a footpath and are narrow and short."""
    return bool(
        (decks["kind"] == 0).all()
        and decks["cls"].isin(FOOT_CLASSES).all()
        and (decks["width_m"] <= MAX_W_M).all()
        and shapely.length(decks["geometry"].to_numpy()).sum() <= 2 * MAX_LEN_M
    )


def alone(rows: np.ndarray, pads: np.ndarray, wood: np.ndarray) -> np.ndarray:
    """Of the decks `rows`, the wooden ones that touch no deck of another make."""
    w = wood[rows] > 0
    if not w.any():
        return w
    a, b = shapely.STRtree(pads[~w]).query(pads[w], predicate="intersects")
    out = w.copy()
    out[np.flatnonzero(w)[np.unique(a)]] = False
    return out
