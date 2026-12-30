"""Which ground belongs to which house: cadastral plots joined into properties.

A Czech house usually stands on a plot of its own shape ("built-up area"), with the garden, the drive and the
yard as further plots round it. So a fence on every cadastral line would be wrong. A plot joins the house it
shares the longest border with, unless a real fence of the technical map stands along that border.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
import shapely

GARDEN, ORCHARD, MEADOW, BUILT, OTHER = 5, 6, 7, 13, 14  # RÚIAN druh pozemku
JOINS = (GARDEN, ORCHARD, MEADOW, BUILT, OTHER)
MAX_JOIN_M2 = 6000.0  # a bigger plot without a house is no family's garden
MAX_OTHER_M2 = 900.0  # "other area" is the street too: only small ones are drives and front gardens
STREET_SHARE = 0.4  # ... and not where this much of it is road or pavement
MIN_BORDER_M = 1.5
FENCED_SHARE = 0.55  # of a border under a real fence: two properties
FENCE_NEAR_M = 0.6
ROUNDS = 4  # a garden behind the garden behind the house
MIN_HOUSE_M2 = 35.0

# what stands on it
VILLA, FAMILY, TERRACED, FLATS, BLOCK, ESTATE, VILLAGE, INSTITUTION, WORKS, HUT = range(10)
TYPES = (
    "villa", "family", "terraced", "flats", "block", "estate", "village", "institution", "works", "hut",
)  # fmt: skip
HOME_TYPES = (VILLA, FAMILY, TERRACED, FLATS, VILLAGE)


@dataclass
class Properties:
    """One row per property: its ground, its main house and the kind of place it is."""

    ground: np.ndarray  # polygons (scene)
    house: np.ndarray  # row of the main house in `buildings`
    kind: np.ndarray
    ident: np.ndarray  # a stable number (the smallest plot id): seeds everything generated on it
    of_plot: np.ndarray  # property of each plot, -1 none
    fronts: dict = field(default_factory=dict)  # property: style, height, tone of its street fence (curated)
    tables: list = field(default_factory=list)  # x, z of known tables under parasols (curated)
    belts: dict = field(default_factory=dict)  # property: lowest and tallest evergreen behind that fence


def borders(geoms: np.ndarray, of: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Pairs of touching plots (only those marked in `of`) and their common border lines."""
    rows = np.arange(len(geoms)) if of is None else np.flatnonzero(of)
    a, b = shapely.STRtree(geoms[rows]).query(geoms[rows])
    a, b = rows[a], rows[b]
    keep = a < b
    a, b = a[keep], b[keep]
    keep = shapely.intersects(geoms[a], geoms[b])
    a, b = a[keep], b[keep]
    line = shapely.intersection(shapely.boundary(geoms[a]), shapely.boundary(geoms[b]))
    ok = shapely.length(line) >= MIN_BORDER_M
    return a[ok], b[ok], line[ok]


def fenced(lines: np.ndarray, fences: np.ndarray) -> np.ndarray:
    """Share of each line that has a real fence or wall along it."""
    out = np.zeros(len(lines))
    if not len(fences) or not len(lines):
        return out
    li, fi = shapely.STRtree(fences).query(lines, predicate="dwithin", distance=FENCE_NEAR_M)
    part = shapely.intersection(lines[li], shapely.buffer(fences[fi], FENCE_NEAR_M, quad_segs=2))
    np.add.at(out, li, shapely.length(part))  # (two fences side by side count twice: capped)
    return np.minimum(out / np.maximum(shapely.length(lines), 1e-6), 1.0)


def join(owner: np.ndarray, may: np.ndarray, a, b, length: np.ndarray, open_: np.ndarray) -> np.ndarray:
    """`owner`: property of the plots that have one, -1 the others. Each free plot that `may` takes the
    property beside it with the longest open border, round by round outwards from the houses."""
    owner = owner.copy()
    src, dst = np.concatenate([a, b]), np.concatenate([b, a])
    w, ok = np.tile(length, 2), np.tile(open_, 2)
    for _ in range(ROUNDS):
        use = ok & (owner[src] >= 0) & (owner[dst] < 0) & may[dst]
        if not use.any():
            break
        d = pd.DataFrame({"to": dst[use], "of": owner[src[use]], "w": w[use]})
        d = d.groupby(["to", "of"], as_index=False)["w"].sum()
        best = d.sort_values(["to", "w", "of"], ascending=[True, False, True]).drop_duplicates("to")
        owner[best["to"].to_numpy()] = best["of"].to_numpy()
    return owner


def kind_of(h: pd.DataFrame, area: np.ndarray, allotment: np.ndarray) -> np.ndarray:
    """What kind of place a property is, from its main house (columns footprint_m2, floors, flats, party,
    residential, public, era, built) and the size of its ground."""
    n = len(h)
    foot, floors = h["footprint_m2"].to_numpy(float), h["floors"].to_numpy(float)
    flats, party = h["flats"].to_numpy(float), h["party"].to_numpy(float)
    home = h["residential"].to_numpy(bool)
    free = area - foot
    out = np.full(n, WORKS)
    # the later line wins
    out[home] = FAMILY
    out[home & (party >= 0.33)] = TERRACED
    out[home & (flats > 3)] = FLATS
    out[home & (party >= 0.33) & (floors >= 3) & (flats > 3)] = BLOCK
    # a big house in the green shared by many: an estate has no plot of its own round it, or a tiny one
    out[home & (flats > 24) & (floors >= 5)] = ESTATE
    out[home & (flats > 3) & (party < 0.33) & (free < 0.35 * foot)] = ESTATE
    big = home & (party < 0.2) & (flats <= 3) & ((foot >= 150) | (floors >= 3))
    out[big & (h["old"].to_numpy(bool))] = VILLA
    out[home & (flats <= 3) & (floors <= 2) & h["ancient"].to_numpy(bool)] = VILLAGE
    out[h["public"].to_numpy(bool)] = INSTITUTION
    out[allotment & (foot < 60)] = HUT
    return out


def build(plots: pd.DataFrame, geoms: np.ndarray, houses: pd.DataFrame, house_geoms: np.ndarray,
          fences: np.ndarray, streets: np.ndarray, hut: np.ndarray) -> Properties:  # fmt: skip
    """`plots`: id, land; `houses`: see kind_of; `streets`: road and pavement polygons; all scene metres;
    `hut`: which houses are huts of an allotment colony (colony.py)."""
    land, area = plots["land"].to_numpy(), shapely.area(geoms)
    paved = np.zeros(len(geoms))
    small = np.flatnonzero((land == OTHER) & (area <= MAX_OTHER_M2))
    if len(streets) and len(small):
        si, ti = shapely.STRtree(streets).query(geoms[small], predicate="intersects")
        si = small[si]
        np.add.at(paved, si, shapely.area(shapely.intersection(geoms[si], streets[ti])))
    may = np.isin(land, JOINS) & (area <= MAX_JOIN_M2)
    may &= (land != OTHER) | ((area <= MAX_OTHER_M2) & (paved < STREET_SHARE * area))
    # each house to the plot that holds most of it, the biggest house of a plot is its main one
    hi, pi = shapely.STRtree(geoms).query(house_geoms, predicate="intersects")
    share = shapely.area(shapely.intersection(house_geoms[hi], geoms[pi]))
    d = pd.DataFrame({"h": hi, "p": pi, "s": share})
    d = d.sort_values(["h", "s"], ascending=[True, False], kind="stable").drop_duplicates("h")
    foot = houses["footprint_m2"].to_numpy(float)
    d["rank"] = foot[d["h"]] * np.where(houses["residential"].to_numpy(bool)[d["h"]], 3.0, 1.0)
    d = d[(foot[d["h"]] >= MIN_HOUSE_M2) | hut[d["h"]]]
    main = d.sort_values(["p", "rank"], ascending=[True, False], kind="stable").drop_duplicates("p")
    owner = np.full(len(geoms), -1)
    owner[main["p"].to_numpy()] = np.arange(len(main))
    house = main["h"].to_numpy()

    a, b, line = borders(geoms, may | (owner >= 0))
    open_ = fenced(line, fences) < FENCED_SHARE
    length = shapely.length(line)
    # a garage or a shed on a plot of its own goes with the house beside it
    minor = (owner >= 0) & ~houses["residential"].to_numpy(bool)[house[np.maximum(owner, 0)]]
    minor &= (foot[house[np.maximum(owner, 0)]] < 60) & ~hut[house[np.maximum(owner, 0)]]
    first = np.where(minor, -1, owner)
    owner2 = join(first, may | minor, a, b, length, open_)
    left = minor & (owner2 < 0)
    owner2[left] = owner[left]

    used, of_plot = np.unique(owner2[owner2 >= 0], return_inverse=True)
    prop = np.full(len(geoms), -1)
    prop[owner2 >= 0] = of_plot
    order = np.argsort(prop, kind="stable")
    order = order[prop[order] >= 0]
    cut = np.flatnonzero(np.diff(prop[order])) + 1
    ground = np.array([shapely.union_all(geoms[k]) for k in np.split(order, cut)], dtype=object)
    ids = plots["id"].to_numpy(np.int64)
    ident = np.array([ids[k].min() for k in np.split(order, cut)])
    house = house[used]
    kind = kind_of(houses.iloc[house].reset_index(drop=True), shapely.area(ground), hut[house])
    return Properties(ground, house, kind, ident, prop)


def known(p: Properties, records: list[dict], styles: tuple[str, ...]) -> int:
    """Puts the curated street fences (data/curated/gardens.yaml) on their properties; how many were found."""
    from ..pack.frame import wgs84_to_scene

    tree = shapely.STRtree(p.ground)
    for r in records:
        at = shapely.Point(wgs84_to_scene(r["location"]["lon"], r["location"]["lat"]))
        hit = tree.query(at, predicate="within")
        if len(hit):
            f = r["fence"]
            p.fronts[int(hit[0])] = (styles.index(f["style"]), float(f["height_m"]), int(f.get("tone", 0)))
            if "belt_m" in r:
                p.belts[int(hit[0])] = tuple(r["belt_m"])
            p.tables += [wgs84_to_scene(lon, lat) for lat, lon in r.get("tables", [])]
            p.kind[hit[0]] = INSTITUTION  # laid out for itself: no family's things in it
    return len(p.fronts)
