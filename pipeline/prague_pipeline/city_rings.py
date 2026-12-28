"""The rings the city grows by (docs/m9-plan.md): ring 1 holds every cadastral area (KÚ) that the
present area covers in part or touches, ring 2 every one that touches ring 1, and so on to the city limit.
`ALSO` names the few taken a ring earlier, so that no ring leaves a notch beside what it builds.

ZSJ nest in KÚ, so a ring is a union of whole ZSJ and the census totals stay exact.
`uv run pp.py rings` prints the list with area, residents and the size of the raw 3D sheets;
`--points FILE` tells the ring, KÚ and municipal district (MČ) of places given as [{"lat", "lon", …}].
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from .boundaries import _to_5514, layer
from .context import Context
from .fetch.sheets import load_index

TOUCH_M = 1.0  # shared borders of the register agree to a few millimetres
MIN_BORDER_M = 25.0  # a shorter common border is a corner, no neighbour
INSIDE = 0.999
# Dejvice and Střešovice touch only the parts that ring 1 adds; without them a notch stays beside the Castle.
ALSO = {1: ("729272", "729302")}


@dataclass
class Ring:
    no: int
    ku: pd.DataFrame  # kod, nazev, km2 (still to build), residents (still to build), share_before
    sheets: list[str] = field(default_factory=list)


def _border_m(geom: np.ndarray, area) -> np.ndarray:
    """Length of a KÚ's outline that runs along (or inside) the area."""
    return shapely.length(shapely.intersection(shapely.boundary(geom), shapely.buffer(area, TOUCH_M)))


def rings(
    ku: gpd.GeoDataFrame,
    zsj: gpd.GeoDataFrame,
    residents: pd.Series,
    start,
    also: dict[int, tuple[str, ...]] | None = None,
) -> list[Ring]:
    """Rings round the polygon `start` until every KÚ is taken. `residents`: ZSJ code -> people;
    `also`: ring number -> KÚ codes taken with that ring though they do not touch what stands before it."""
    kg = ku.geometry.to_numpy()
    built = {k for k, a in zip(zsj["kod"], zsj.geometry, strict=True) if _inside(a, start)}
    left = np.ones(len(ku), dtype=bool)
    area = start
    out: list[Ring] = []
    # KÚ wholly built already belong to no ring
    share = shapely.area(shapely.intersection(kg, start)) / shapely.area(kg)
    left &= share < INSIDE
    while left.any():
        near = left & (_border_m(kg, area) >= MIN_BORDER_M)
        near |= left & ku["kod"].isin((also or {}).get(len(out) + 1, ())).to_numpy()
        if not near.any():
            near = left.copy()  # (cannot happen in one connected city; never loop for ever)
        rows = []
        for i in np.flatnonzero(near):
            new = zsj[(zsj["ku_kod"] == ku["kod"].iloc[i]) & ~zsj["kod"].isin(built)]
            rows.append(
                {
                    "kod": ku["kod"].iloc[i],
                    "nazev": ku["nazev"].iloc[i],
                    "km2": float(new.geometry.area.sum()) / 1e6,
                    "residents": int(residents.reindex(new["kod"]).fillna(0).sum()),
                    "share_before": round(float(share[i]), 3),
                }
            )
        grown = shapely.union_all([area, *kg[near]])
        out.append(Ring(len(out) + 1, pd.DataFrame(rows).sort_values("nazev").reset_index(drop=True)))
        out[-1].sheets = sorted(_sheets(grown) - _sheets(area))
        area = grown
        left &= ~near
    return out


def _inside(geom, area) -> bool:
    return bool(shapely.area(shapely.intersection(geom, area)) >= INSIDE * shapely.area(geom))


def _sheets(area) -> set[str]:
    return {s.name for s in load_index() if shapely.intersects(shapely.box(*s.bbox), area)}


def locate(ctx: Context, found: list[Ring], src: Path, dst: Path) -> int:
    """Adds `ring` (0: built, None: outside the city), `ku` and `mc` to the places of a JSON list."""
    pts = json.loads(src.read_text(encoding="utf-8"))
    e, n = _to_5514().transform([p["lon"] for p in pts], [p["lat"] for p in pts])
    at = gpd.GeoSeries.from_xy(e, n, crs=5514)
    ku, mc = layer(ctx, "ku"), layer(ctx, "momc")
    built = shapely.within(at.to_numpy(), layer(ctx, "area").geometry.iloc[0])
    ring_of = {k: r.no for r in found for k in r.ku["kod"]}
    for lay, key in ((ku, "ku"), (mc, "mc")):
        i, j = lay.sindex.query(at, predicate="within")
        for a, b in zip(i, j, strict=True):
            pts[a][key] = lay["nazev"].iloc[b]
            if key == "ku":
                pts[a]["ring"] = 0 if built[a] else ring_of.get(lay["kod"].iloc[b], 0)
    dst.write_text(json.dumps(pts, ensure_ascii=False), encoding="utf-8")
    print(f"{len(pts)} places written to {dst}")
    return 0


def report(ctx: Context, points: Path | None = None, out: Path | None = None) -> int:
    from importlib import import_module

    pop = import_module("prague_pipeline.stages.09_population")
    census = pop.read_zsj_census(pop.fetch(ctx)[0])["residents"]
    start = layer(ctx, "area").geometry.iloc[0]
    ku, zsj = layer(ctx, "ku"), layer(ctx, "zsj")
    found = rings(ku, zsj, census, start, ALSO)
    if points:
        return locate(ctx, found, points, out or points)
    mb = {s.name: (s.ipr3d_bytes or 0) / 1e6 for s in load_index()}
    have = census.reindex(zsj.loc[zsj["in_area"], "kod"]).fillna(0).sum()
    print(
        f"now     : {start.area / 1e6:6.1f} km², {int(have):8,d} residents, "
        f"{sum(mb[x] for x in _sheets(start)):,.0f} MB raw 3D ({ctx.area.name})"
    )
    km2, people = start.area / 1e6, int(have)
    for r in found:
        a, p = float(r.ku["km2"].sum()), int(r.ku["residents"].sum())
        km2, people = km2 + a, people + p
        print(
            f"ring {r.no:<2d} : {a:6.1f} km², {p:8,d} residents, {len(r.ku)} KÚ, {len(r.sheets)} new sheets "
            f"({sum(mb[s] for s in r.sheets):,.0f} MB raw 3D) -> {km2:.1f} km², {people:,d}"
        )
        for t in r.ku.itertuples():
            part = f", {t.share_before:.0%} built before" if t.share_before > 0.001 else ""
            print(f"    {t.kod} {t.nazev:<18s} {t.km2:6.2f} km² {t.residents:7,d}{part}")
    return 0
