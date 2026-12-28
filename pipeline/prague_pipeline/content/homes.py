"""homes.json: what the happiness of each house needs that stands still (web src/mood/, M8).

Houses with residents (09): place, residents, municipal district, metres on foot to the nearest primary
school and practice (OSM) and in a straight line to the nearest public green of half a hectare (IPR land use),
and the river's flow at which water reaches the house, with and without the barriers (12). The factors with
their weights (mood_factors), the few numbers of the model that are not weights (MODEL) and, per district,
the share of a typical income that rent takes. Walks are straight lines times DETOUR."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import shapely

from ..boundaries import layer
from ..era.build import load_curated
from ..io import read_layer
from ..pack.frame import krovak_to_scene

VERSION = 1
DETOUR = 1.3  # way on foot / straight line in a dense street network (estimate)
PARK_M2 = 5000.0
PARK_GAP_M = 8.0  # paths and streets this wide do not part a park
NEVER = 65535
FAR_M = 5000
# Rent as a share of income (estimate): a flat of FLAT_M2, WAGES earners on Prague's mean gross wage, NET left
FLAT_M2, WAGES, NET = 50.0, 1.4, 0.77
# All estimates, like the weights: the happiness of a house nothing speaks for or against, how much
# of a flood counts for a home the hundred-year flood reaches, open or behind barriers; a way to work without
# delay, how much of the delay on the streets around it is felt, and the most minutes a standing queue adds.
MODEL = {
    "base": 72,
    "risk_open": 0.35,
    "risk_kept": 0.1,
    "q100": 4020,
    "detour": DETOUR,
    "commute_min": 26,
    "delay_share": 0.5,
    "queue_max_min": 30,
}
SCHOOL = ("amenity=school",)
DOCTOR = ("amenity=doctors", "amenity=clinic", "healthcare=doctor", "healthcare=clinic", "healthcare=centre")


def world_people() -> dict:
    """Where visitors and the people of the city come from, and first names there (world_people.yaml)."""
    recs = {
        r["id"].rsplit("-", 1)[0] if r["id"][-4:].isdigit() else r["id"]: r
        for r in load_curated("world_people")
    }
    looks = recs["world-looks"]
    visitors, residents = recs["visitors-prague"], recs["residents-prague"]
    names = {r["code"]: r for r in recs.values() if "women" in r}
    abroad = residents["foreigners_total"] / residents["prague_population"]
    listed = sum(c["count"] for c in residents["countries"])
    out = {
        "elsewhere": looks["elsewhere"],
        "home": {"share": round(1 - abroad, 4), "tones": looks["city"]},
        "countries": [],
    }
    here = {c["code"]: c for c in visitors["countries"]}
    live = {c["code"]: c for c in residents["countries"]}
    for code in sorted({*here, *live}):
        rec = names.get(code)
        out["countries"].append(
            {
                "code": code,
                "name": (rec or here[code])["name"],
                "visits": here[code]["count"] if code in here else 0,
                # (those of countries not listed are spread over the listed ones)
                "lives": round(abroad * live[code]["count"] / listed, 5) if code in live else 0,
                "tones": looks["tones"][code],
                "women": rec["women"] if rec else [],
                "men": rec["men"] if rec else [],
            }
        )
    return out


def _near(xy: np.ndarray, pts: np.ndarray) -> np.ndarray:
    """Metres on foot from each of xy to the nearest of pts."""
    if not len(pts):
        return np.full(len(xy), FAR_M)
    tree = shapely.STRtree(shapely.points(pts))
    _, d = tree.query_nearest(shapely.points(xy), return_distance=True, all_matches=False)
    return np.minimum(d * DETOUR, FAR_M)


def parks(ctx) -> np.ndarray:
    """Public parks and woods of at least PARK_M2, in EPSG:5514."""
    lu = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse")
    ok = lu["kind"].isin(["park", "forest"]) & lu["access"].isin(["public", "public_restricted"])
    whole = shapely.union_all(shapely.buffer(lu.geometry.to_numpy()[ok], PARK_GAP_M / 2))
    out = shapely.get_parts(shapely.buffer(whole, -PARK_GAP_M / 2))
    return out[shapely.area(out) >= PARK_M2]


def flood_flows(ctx, x: np.ndarray, z: np.ndarray, r: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The lowest flow (m3/s) that wets the ground at a house (middle and four points r away), without and
    with the barriers."""
    d = ctx.paths.build("12_flood")
    meta = json.loads((d / "flood.json").read_text(encoding="utf-8"))
    free, bar = np.full(len(x), NEVER), np.full(len(x), NEVER)
    if meta.get("empty"):
        return free, bar
    g, cells = meta["grid"], np.load(d / "cells.npz")
    for dx, dz in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
        ix = np.floor((x + dx * r - g["x0"]) / g["cell"]).astype(int)
        iz = np.floor((z + dz * r - g["z0"]) / g["cell"]).astype(int)
        ok = (ix >= 0) & (ix < g["nx"]) & (iz >= 0) & (iz < g["nz"])
        at = np.where(ok, iz * g["nx"] + ix, 0)
        free = np.where(ok, np.minimum(free, cells["free_0"].ravel()[at]), free)
        bar = np.where(ok, np.minimum(bar, cells["bar_0"].ravel()[at]), bar)
    return free, bar


def rent_share(econ: list[dict]) -> dict[str, dict]:
    """District -> {rent, share of income %}; those without a rent of their own get the city's."""
    by = {r["district"]: r["metrics"] for r in econ}
    wage = by["Praha"]["avg_gross_wage_czk"]["value"]
    out = {}
    for name, m in by.items():
        own = m.get("avg_asking_rent_czk_m2")
        rent = (own or by["Praha"]["avg_asking_rent_czk_m2"])["value"]
        out[name] = {
            "rent": rent,
            "own": bool(own),
            "share": round(100 * rent * FLAT_M2 / (wage * WAGES * NET), 1),
        }
    return out


def build(ctx) -> tuple[dict, dict]:
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    b = b[~(b.geometry.is_empty | b.geometry.isna())]
    pop = pd.read_csv(ctx.paths.build("09_population") / "population.csv")
    b = b[["building_id", "geometry"]].merge(pop[["building_id", "population", "momc_kod"]], on="building_id")
    b = b[b["population"] > 0].sort_values("building_id", ignore_index=True)
    c = shapely.centroid(b.geometry.to_numpy())
    xy = shapely.get_coordinates(c)
    x, z = krovak_to_scene(xy[:, 0], xy[:, 1])
    poi = read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois")
    at = {
        k: shapely.get_coordinates(shapely.centroid(poi.geometry.to_numpy()[poi["subtype"].isin(kinds)]))
        for k, kinds in (("school", SCHOOL), ("doctor", DOCTOR))
    }
    free, bar = flood_flows(ctx, x, z, np.sqrt(shapely.area(b.geometry.to_numpy())) / 2)
    momc = layer(ctx, "momc")
    names = {str(k): str(n) for k, n in zip(momc["kod"], momc["nazev"], strict=True)}
    b["momc_kod"] = b["momc_kod"].astype(str)
    kods = sorted(b["momc_kod"].unique(), key=lambda k: -int(b.loc[b["momc_kod"] == k, "population"].sum()))
    rent = rent_share(load_curated("districts_econ"))
    green = parks(ctx)
    green_m = np.full(len(c), float(FAR_M))  # (an area without a park: far from everybody)
    if len(green):
        _, near = shapely.STRtree(green).query_nearest(c, return_distance=True, all_matches=False)
        green_m = np.minimum(near, FAR_M)
    walk = {k: np.rint(_near(xy, p)).astype(int) for k, p in at.items()}
    factors = {
        r["factor"]: {
            "name": r["name"],
            **{k: r["weight"][k] for k in ("none_at", "full_at", "points")},
            "sources": [{"url": s["url"], "title": s["title"]} for s in r["sources"]],
        }
        for r in load_curated("mood_factors")
    }
    census = {
        r["district"]: {k: r[k]["shares"] for k in ("ages", "households", "activity")}
        for r in load_curated("age_groups")
    }
    doc = {
        "version": VERSION,
        "districts": [
            {
                "name": str(names[k]),
                **rent.get(str(names[k]), rent["Praha"]),
                "people": census.get(str(names[k]), census["Praha"]),
            }
            for k in kods
        ],
        "names": [{k: r[k] for k in ("born", "women", "men")} for r in load_curated("first_names")],
        "world": world_people(),
        "id": np.diff(b["building_id"].to_numpy(), prepend=0).tolist(),
        "x": np.rint(x).astype(int).tolist(),
        "z": np.rint(z).astype(int).tolist(),
        "people": b["population"].astype(int).tolist(),
        "district": [kods.index(k) for k in b["momc_kod"]],
        "school": walk["school"].tolist(),
        "doctor": walk["doctor"].tolist(),
        "wet": free.astype(int).tolist(),
        "wetBar": bar.astype(int).tolist(),
        "green": np.rint(green_m).astype(int).tolist(),
        "model": MODEL,
        "factors": factors,
    }
    counts = {
        "homes": len(b),
        "people": int(b["population"].sum()),
        "parks": len(green),
        "park_ha": round(float(shapely.area(green).sum()) / 1e4, 1),
        **{k: {"places": len(at[k]), "median_m": int(np.median(walk[k]))} for k in at},
        "green_median_m": int(np.median(green_m)),
        "flooded_at_4020": [int((v <= 4020).sum()) for v in (free, bar)],
        "rent_share": {d["name"]: d["share"] for d in doc["districts"]},
    }
    return doc, counts
