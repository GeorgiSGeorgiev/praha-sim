"""city_events.json (M6 Part 6): the streets a city event closes and where its crowd gathers, from
data/curated/events_calendar.yaml matched by name to the simulation network's edges (06_roads names).

The Prague Marathon closes its Praha 1 route list (the venue named "Praha 1 route: ..."); protests,
parades and film sets are gatherings.py's. Each street becomes merged polylines in scene metres, in
the network's edge order (the worker closes a band along each: web/src/sim/events/city-events.ts), at its
level: a race through a tunnel leaves the road over it open. The race itself runs one course from start to
finish (course.py) through streets with and without cars, with the height of its bridges and tunnels.
Format: docs/schemas.md ("Simulation globals").
"""

from __future__ import annotations

import json
import re

import numpy as np
import shapely

from ..era.build import load_curated
from ..io import read_layer
from . import course as cs
from . import gatherings
from . import sim_heights as sh
from .frame import krovak_to_scene, wgs84_to_scene

VERSION = 3
# People drawn at the venue and along the route: a token crowd (the real one is thousands).
PEOPLE = {"marathon": 30}
# Closure hours when the record gives none (estimate): the marathon's 07:00-15:00 window.
MARATHON_HOURS = 8.0
ABBREV = [(r"\bnám\.", "náměstí"), (r"\bnábř\.", "nábřeží")]


def _norm(name: str) -> str:
    s = name.strip()
    for pat, rep in ABBREV:
        s = re.sub(pat, rep, s)
    return re.sub(r"\s+", " ", s).casefold()


def _route_names(rec: dict) -> list[str]:
    """Street names of the record's 'Praha 1 route:' venue (the official Praha 1 list)."""
    for v in rec.get("venues") or []:
        name = str(v.get("name", ""))
        if name.startswith("Praha 1 route:"):
            return [n.strip() for n in name.split(":", 1)[1].split(",") if n.strip()]
    return []


def _lines(
    names: list[str], edge_names: list[str], edge_geoms: np.ndarray, edge_level: np.ndarray
) -> tuple[list[list[float]], list[int], list[str]]:
    """Merged scene polylines of the edges named in `names`, per level (course.py); the level of each;
    and the names that matched no edge."""
    want = {_norm(n) for n in names}
    found: set[str] = set()
    out: list[list[float]] = []
    levels: list[int] = []
    by_name: dict[tuple[str, int], list] = {}
    for i, n in enumerate(edge_names):
        key = _norm(n) if n else ""
        if key in want and edge_geoms[i] is not None:
            by_name.setdefault((key, int(edge_level[i])), []).append(edge_geoms[i])
            found.add(key)
    for key in sorted(by_name):
        merged = shapely.line_merge(shapely.multilinestrings(by_name[key]))
        parts = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
        for g in parts:
            g = shapely.simplify(g, 1.0)
            xy = np.asarray(g.coords)[:, :2]
            out.append([round(float(v), 1) for v in xy.reshape(-1)])
            levels.append(key[1])
    missing = [n for n in names if _norm(n) not in found]
    return out, levels, missing


def _course(
    rec: dict, ways: cs.Ways, start: tuple[float, float], heights, houses: cs.Houses | None = None
) -> tuple[dict, dict]:
    """The record's course: points (x, z, height or null: on the terrain, half width) and the stretches of
    one level; and counts. `heights(xz, level)`: metres along a bridge or in a tunnel (NaN: none)."""
    order = [_norm(n) for n in (rec.get("course_order") or {}).get("value") or []]
    named = {_norm(n) for n in _route_names(rec)} | set(order)
    route, missing = cs.find(ways, order, named, start)
    xz, level, half = cs.points(ways, cs.without_loops(ways, cs.without_spurs(route)), houses)
    keep = cs.finish_apart(xz, level, half)
    xz, level, half = xz[:keep], level[:keep], half[:keep]
    y = np.full(len(xz), np.nan)
    runs: list[list[int]] = []
    cut = np.flatnonzero(np.diff(level)) + 1
    for a, b in zip([0, *cut], [*cut, len(level)], strict=True):
        if b <= a:
            continue
        runs.append([int(level[a]), int(a), int(b)])
        if level[a] != cs.GROUND:
            y[a:b] = heights(xz[a:b], int(level[a]))
    row = [
        v
        for (px, pz), h, w in zip(xz, y, half, strict=True)
        for v in (
            round(float(px), 1),
            round(float(pz), 1),
            None if np.isnan(h) else round(float(h), 2),
            round(float(w), 1),
        )
    ]
    counts = {"points": len(xz), "km": round(len(xz) * cs.STEP_M / 1000, 1), "unreached": missing}
    counts["crossings"] = cs.crossings(xz, level)
    if houses is not None:
        d = houses.distance(shapely.linestrings(np.stack([xz[:-1], xz[1:]], axis=1)))
        bad = np.flatnonzero((d <= 0) & (level[:-1] != cs.TUNNEL))
        counts["in_houses"] = [[round(float(v), 1) for v in xz[i]] for i in bad]
        counts["narrow"] = int((half < cs.THIN_M).sum())
    return {"course": row, "runs": runs}, counts


def build_json(
    events: list[dict],
    edge_names: list[str],
    edge_geoms: np.ndarray,
    edge_level: np.ndarray | None = None,
    ways: cs.Ways | None = None,
    heights=None,
    houses: cs.Houses | None = None,
) -> tuple[bytes, dict]:
    if edge_level is None:
        edge_level = np.zeros(len(edge_geoms), dtype=int)
    out = []
    counts: dict = {}
    for rec in events:
        rid = rec.get("id")
        if rid == "event-prague-marathon":
            kind = "marathon"
            names = _route_names(rec)
            hours = MARATHON_HOURS
        else:
            continue
        loc = rec.get("location") or {}
        x, z = wgs84_to_scene(float(loc["lon"]), float(loc["lat"]))
        lines, levels, missing = _lines(names, edge_names, edge_geoms, edge_level)
        track, track_counts = {}, {}
        if kind == "marathon" and ways is not None:
            track, track_counts = _course(rec, ways, (float(x), float(z)), heights, houses)
        name = rec.get("name") or {}
        out.append(
            {
                "id": rid,
                "kind": kind,
                "name": {"cs": name.get("cs", ""), "en": name.get("en", "")},
                "x": round(float(x), 1),
                "z": round(float(z), 1),
                "lines": lines,
                "levels": levels,
                **track,
                "hours": hours,
                "people": PEOPLE[kind],
            }
        )
        counts[kind] = {"lines": len(lines), "missing": missing, **track_counts}
    data = json.dumps({"version": VERSION, "events": out}, ensure_ascii=False, separators=(",", ":"))
    return data.encode("utf-8"), counts


def build(
    ctx,
    hm: sh.HeightModel,
    edge_names: list[str],
    edge_geoms: np.ndarray,
    edge_bridge: np.ndarray,
    edge_tunnel: np.ndarray,
    ground=None,
    held: list[dict] | None = None,
) -> tuple[bytes, dict]:
    level = np.where(edge_tunnel, cs.TUNNEL, np.where(edge_bridge, cs.BRIDGE, cs.GROUND))
    ways, houses = load_ways(ctx)

    def heights(xz: np.ndarray, lev: int) -> np.ndarray:
        if lev == cs.BRIDGE:
            y = sh.walk_heights(hm, xz, True)[0]
        else:
            y = sh.annotate(hm, xz, "road", road_edge_bridge=False)[0]
        m = y.astype(float) / 100 + sh.H_OFFSET_M
        m[y == sh.DRAPE] = np.nan
        ok = np.isfinite(m)
        # (gaps between known heights are filled along the way)
        return np.interp(np.arange(len(m)), np.flatnonzero(ok), m[ok]) if ok.any() else m

    data, counts = build_json(
        load_curated("events_calendar"), edge_names, edge_geoms, level, ways, heights, houses
    )
    if ground is None:
        return data, counts
    more, note = gatherings.rows(ground, held or [], edge_names, edge_geoms, ways, houses, heights, _norm)
    doc = json.loads(data)
    doc["events"] += more
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode(), counts | note


def load_ways(ctx) -> tuple[cs.Ways, cs.Houses]:
    """Every mapped way (06_roads) and the houses beside them (03_buildings), scene metres."""
    w = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "ways")
    w = w[w.geometry.geom_type == "LineString"]
    coords = shapely.get_coordinates(w.geometry.to_numpy())
    x, z = krovak_to_scene(coords[:, 0], coords[:, 1])
    ends = np.cumsum(shapely.get_num_coordinates(w.geometry.to_numpy()))[:-1]
    ways = cs.Ways(
        np.split(np.column_stack([x, z]), ends),
        [_norm(n) if isinstance(n, str) else "" for n in w["name"]],
        w["highway"].fillna("").tolist(),
        w["bridge"].to_numpy(dtype=bool),
        w["tunnel"].to_numpy(dtype=bool),
        w["width_m"].fillna(6.0),
        w["drivable"].to_numpy(dtype=bool),
    )

    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings").geometry
    b = b[~(b.is_empty | b.isna())]
    houses = cs.Houses(
        shapely.transform(b.to_numpy(), lambda c: np.column_stack(krovak_to_scene(c[:, 0], c[:, 1])))
    )
    ways.houses(houses)
    return ways, houses


def report_course(ctx) -> int:
    """`pp.py course`: the marathon's course and what is wrong with it, without packing the area."""
    ways, houses = load_ways(ctx)
    rec = next(e for e in load_curated("events_calendar") if e.get("id") == "event-prague-marathon")
    loc = rec["location"]
    x, z = wgs84_to_scene(float(loc["lon"]), float(loc["lat"]))
    row, counts = _course(rec, ways, (float(x), float(z)), lambda xz, _: np.full(len(xz), np.nan), houses)
    for k, v in counts.items():
        print(f"{k}: {v}")
    pts = np.array(row["course"], dtype=object).reshape(-1, 4)[:, :2].astype(float)
    print("every 200 m:", " ".join(f"{a:.0f},{b:.0f}" for a, b in pts[::25]))
    return 0
