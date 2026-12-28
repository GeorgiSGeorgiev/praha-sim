"""Activity spots of peds.bin: places from 08_pois, transit stops from 10_transit, parks from 07_landuse
and curated landmarks as sights, each snapped to the nearest walkable edge (docs/schemas.md)."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely

from ..context import Context
from ..era.build import load_curated
from ..io import read_layer
from .frame import krovak_to_scene, wgs84_to_scene

FOOD, SHOP, SCHOOL, OFFICE, SIGHT, BENCH, PARK, STOP, CHURCH = range(1, 10)
POI_KIND = {
    "food_drink": FOOD,
    "shop_food": SHOP,
    "shop": SHOP,
    "pharmacy": SHOP,
    "bank": SHOP,
    "education": SCHOOL,
    "government": OFFICE,
    "attraction": SIGHT,
    "culture": SIGHT,
    "worship": CHURCH,
}
# weight (1-255) of a place of ~200 m² by kind, scaled by sqrt(area / 200) within 0.5-4x (estimate)
BASE_WEIGHT = {FOOD: 20, SHOP: 20, SCHOOL: 80, OFFICE: 40, SIGHT: 100, PARK: 40, STOP: 60, CHURCH: 50}
LANDMARK_WEIGHT = 160
STOP_WEIGHT = 60
PARK_CLASS = 15
PARK_MIN_M2 = 2000.0
PARK_M2_PER_SPOT = 8000.0
PARK_MAX_SPOTS = 6
SNAP_M = 60.0
STATUE_WEIGHT = 60
BENCH_WEIGHT = 10
SEED = 20261202


@dataclass
class Spots:
    xz: np.ndarray  # (S, 2) scene metres
    kind: np.ndarray
    weight: np.ndarray
    edge: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int64))
    s: np.ndarray = field(default_factory=lambda: np.zeros(0))  # metres along the edge

    @property
    def n(self) -> int:
        return len(self.kind)


def _weight(kind: int, area: np.ndarray) -> np.ndarray:
    scale = np.clip(np.sqrt(np.nan_to_num(area, nan=200.0) / 200.0), 0.5, 4.0)
    return np.clip(np.rint(BASE_WEIGHT[kind] * scale), 1, 255).astype(np.uint8)


def park_points(polys: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """A few seeded points inside each park polygon (count by area). Returns (xy, polygon area)."""
    rng = np.random.default_rng(SEED)
    pts, areas = [], []
    for g in polys:
        a = float(shapely.area(g))
        n = int(np.clip(round(a / PARK_M2_PER_SPOT), 1, PARK_MAX_SPOTS))
        x0, y0, x1, y1 = shapely.bounds(g)
        got = 0
        for _ in range(60 * n):
            x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
            if shapely.contains_xy(g, x, y):
                pts.append((x, y))
                areas.append(a)
                got += 1
                if got == n:
                    break
    return np.array(pts).reshape(-1, 2), np.array(areas)


MALL_SUBTYPES = ("shop=mall", "shop=department_store")


def mall_points(ctx: Context) -> np.ndarray:
    """Scene points (M, 2) of the shopping malls and department stores in 08_pois."""
    pois = read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois", columns=["subtype"])
    g = pois.geometry.to_numpy()[pois["subtype"].isin(MALL_SUBTYPES).to_numpy()]
    c = shapely.get_coordinates(g)
    sx, sz = krovak_to_scene(c[:, 0], c[:, 1])
    return np.column_stack([sx, sz]).reshape(-1, 2)


def collect(ctx: Context, benches: np.ndarray | None = None, sights: np.ndarray | None = None) -> Spots:
    """`benches`: (n, 2) scene points of the benches as they stand (pack/furniture.py)."""
    xs, kinds, weights = [], [], []

    def add(xy: np.ndarray, kind: np.ndarray | int, weight: np.ndarray) -> None:
        if len(xy):
            xs.append(np.asarray(xy, dtype=float).reshape(-1, 2))
            kinds.append(np.broadcast_to(np.asarray(kind, dtype=np.uint8), len(xy)))
            weights.append(weight)

    pois = read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois", columns=["category", "area_m2"])
    k = pois["category"].map(POI_KIND)
    for kind in sorted(set(POI_KIND.values())):
        sel = (k == kind).to_numpy()
        g = pois.geometry.to_numpy()[sel]
        c = shapely.get_coordinates(g)
        sx, sz = krovak_to_scene(c[:, 0], c[:, 1])
        add(np.column_stack([sx, sz]), kind, _weight(kind, pois["area_m2"].to_numpy(dtype=float)[sel]))
    stops = read_layer(ctx.paths.build("10_transit") / "transit.gpkg", "stops", columns=["underground"])
    stops = stops[~stops["underground"].astype(bool)]
    c = shapely.get_coordinates(stops.geometry.to_numpy())
    sx, sz = krovak_to_scene(c[:, 0], c[:, 1])
    add(np.column_stack([sx, sz]), STOP, np.full(len(c), STOP_WEIGHT, dtype=np.uint8))
    land = read_layer(
        ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse", columns=["class_id", "ground"]
    )
    parks = land[(land["class_id"] == PARK_CLASS) & land["ground"].astype(bool)].geometry.to_numpy()
    parks = parks[shapely.area(parks) >= PARK_MIN_M2]
    pk, area = park_points(parks)
    if len(pk):
        sx, sz = krovak_to_scene(pk[:, 0], pk[:, 1])
        add(np.column_stack([sx, sz]), PARK, _weight(PARK, area / 50.0))
    lm = [r["location"] for r in load_curated("landmarks") if isinstance(r.get("location"), dict)]
    lm = [q for q in lm if q.get("lat") is not None and q.get("lon") is not None]
    if lm:
        sc = np.array([wgs84_to_scene(float(q["lon"]), float(q["lat"])) for q in lm])
        add(sc, SIGHT, np.full(len(sc), LANDMARK_WEIGHT, dtype=np.uint8))
    if sights is not None and len(sights):  # the statues of a bridge: one stops there, looks, takes a picture
        add(sights, SIGHT, np.full(len(sights), STATUE_WEIGHT, dtype=np.uint8))
    if benches is not None:
        add(benches, BENCH, np.full(len(benches), BENCH_WEIGHT, dtype=np.uint8))
    if not xs:
        return Spots(np.zeros((0, 2)), np.zeros(0, np.uint8), np.zeros(0, np.uint8))
    return Spots(np.vstack(xs), np.concatenate(kinds), np.concatenate(weights))


def snap(spots: Spots, edge_lines: np.ndarray) -> Spots:
    """Each spot to the nearest walkable edge within SNAP_M (others are dropped): edge index and the
    distance along the edge from its first vertex."""
    if not spots.n or not len(edge_lines):
        return Spots(spots.xz[:0], spots.kind[:0], spots.weight[:0])
    tree = shapely.STRtree(edge_lines)
    pts = shapely.points(spots.xz)
    ((pi, ei),) = [tree.query_nearest(pts, max_distance=SNAP_M, all_matches=False)]
    s = shapely.line_locate_point(edge_lines[ei], pts[pi])
    return Spots(spots.xz[pi], spots.kind[pi], spots.weight[pi], ei.astype(np.int64), s)
