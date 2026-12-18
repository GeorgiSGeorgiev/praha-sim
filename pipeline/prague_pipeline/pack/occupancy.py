"""People in a building besides its residents (M6b Part 4, data/curated/occupancy.yaml, all estimates):
workers and visitors at the weekday peak from gross floor area (footprint x floors) and a density per
use, and the hourly profile the runtime scales them by (fire.bin sections 4 and 5)."""

from __future__ import annotations

import numpy as np
import pandas as pd

from ..era.build import load_curated

# Profile codes in fire.bin (section 5 rows, in this order); 0 = no workers (homes).
PROFILES = (
    "prof-home",
    "prof-office",
    "prof-shop",
    "prof-school",
    "prof-civic",
    "prof-museum",
    "prof-industrial",
    "prof-transport",
)
STOREY_M = 3.2
# OSM building tags that pick a class's sub-type (class-map `by_subtype`) or a shop (class 2).
SHOP_TAGS = {"retail", "shop", "supermarket", "kiosk", "mall", "commercial_retail"}


def load() -> tuple[dict[str, float], dict[str, dict], dict[int, dict]]:
    """Densities (id -> m2 per person, typical), profiles (id -> record) and the class map."""
    recs = load_curated("occupancy")
    dens = {r["id"]: float(r["m2_per_person_typical"]) for r in recs if "m2_per_person_typical" in r}
    prof = {r["id"]: r for r in recs if "weekday" in r}
    cmap = next(r["classes"] for r in recs if r.get("id") == "class-map")
    return dens, prof, {int(k): v for k, v in cmap.items()}


def profile_table(prof: dict[str, dict]) -> np.ndarray:
    """u8 [len(PROFILES) x 25]: the weekday share present at hours 0..23 and the weekend factor, x100."""
    out = np.zeros((len(PROFILES), 25), dtype=np.uint8)
    for i, pid in enumerate(PROFILES):
        r = prof[pid]
        out[i, :24] = np.clip(np.round(np.asarray(r["weekday"], dtype=float) * 100), 0, 100)
        out[i, 24] = np.clip(round(float(r["weekend_factor"]) * 100), 0, 255)
    return out.ravel()


def workers_at_peak(
    use: np.ndarray,
    osm_building: pd.Series | None,
    footprint_m2: np.ndarray,
    eave_h: np.ndarray,
    floors: np.ndarray,
    params: tuple[dict[str, float], dict[str, dict], dict[int, dict]],
) -> tuple[np.ndarray, np.ndarray]:
    """Per building: people at the weekday peak besides the residents, and its profile code."""
    dens, _, cmap = params
    n = len(use)
    tags = (
        osm_building.astype("string").str.lower().fillna("").to_numpy(dtype=object)
        if osm_building is not None
        else np.full(n, "", dtype=object)
    )
    fl = np.asarray(floors, dtype=float)
    est = np.maximum(1, np.round(np.nan_to_num(np.asarray(eave_h, dtype=float), nan=STOREY_M) / STOREY_M))
    fl = np.where(np.isnan(fl) | (fl < 1), est, fl)
    gfa = np.asarray(footprint_m2, dtype=float) * fl
    ground = np.asarray(footprint_m2, dtype=float)
    workers = np.zeros(n)
    code = np.zeros(n, dtype=np.uint8)
    for i in range(n):
        c = cmap.get(int(use[i]), cmap[0])
        tag = str(tags[i])
        d, p, area = c.get("density"), c.get("profile"), gfa[i]
        sub = (c.get("by_subtype") or {}).get(tag)
        if sub:
            d, p = sub
        elif c.get("ground_floor_retail") and (d is None or tag in SHOP_TAGS):
            # mixed: shops on the ground floor only; commercial tagged as a shop: the whole building
            d, p = c["ground_floor_retail"], c.get("retail_profile", p)
            area = ground[i] if c.get("density") is None else gfa[i]
        if d is None:
            continue
        workers[i] = area / dens[d] * float(c.get("scale", 1.0))
        code[i] = PROFILES.index(p) if p in PROFILES else 0
    return np.round(workers), code
