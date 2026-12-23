"""Coordinate check for curated records (M3 "done when": every record coordinate-checked).

A record passes when its point (EPSG:5514) is
- inside the Prague bounding box, and
- within OSM_NODE_M of its OSM node, or inside or within OSM_SHAPE_M of its OSM way/relation, and
- (when its Wikidata item has a P625 point) that point lies within WD_M of the OSM shape, or of the
  record's point when it has no OSM id: this catches an `osm` and a `wikidata` id that name
  different places.
A record with neither id needs `confidence: low` (schema rule); it is confirmed when it lies within
WALL_M of a building outline of the area (murals, plaques), and otherwise reported as unchecked and
left out of the game. OSM shapes come from the Geofabrik extract (pyogrio, `osm.read`); Wikidata points from
one SPARQL query per set of ids, cached under data/raw/wikidata/.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path

import shapely

from ..crs import wgs84_to_5514

OSM_NODE_M = 20.0
WALL_M = 15.0  # a mural or plaque without OSM/Wikidata ids must lie this close to a building outline
OSM_SHAPE_M = 25.0
WD_M = 150.0
POINT = re.compile(r"Point\(([-\d.]+) ([-\d.]+)\)")


@dataclass
class Check:
    id: str
    file: str
    ok: bool = True
    problems: list[str] = field(default_factory=list)
    osm_m: float | None = None  # distance record point -> OSM shape (0 inside)
    wd_m: float | None = None  # distance Wikidata point -> OSM shape (or record point)
    checked_by: list[str] = field(default_factory=list)  # "osm", "wikidata", "building"

    @property
    def unchecked(self) -> bool:
        """Passed only on `confidence: low`: nothing confirmed the position (not shipped)."""
        return self.ok and not self.checked_by


def record_point(rec: dict) -> shapely.Point:
    loc = rec["location"]
    e, n = wgs84_to_5514().transform(float(loc["lon"]), float(loc["lat"]))
    return shapely.Point(e, n)


def osm_key(ref: str) -> str:
    """'way/123' -> 'w123' (the `osm_id` form of `osm.read`)."""
    kind, num = ref.split("/")
    return kind[0] + num


def osm_refs(records: list[tuple[str, dict]]) -> set[str]:
    out = set()
    for _, rec in records:
        ref = (rec.get("location") or {}).get("osm")
        if isinstance(ref, str) and "/" in ref:
            out.add(osm_key(ref))
    return out


def wikidata_ids(records: list[tuple[str, dict]]) -> set[str]:
    return {
        str(rec["location"]["wikidata"])
        for _, rec in records
        if isinstance(rec.get("location"), dict) and rec["location"].get("wikidata")
    }


def parse_wd_points(bindings: list[dict]) -> dict[str, tuple[float, float]]:
    """SPARQL rows (item, coord as 'Point(lon lat)') -> {qid: (lon, lat)}; the first point wins."""
    out: dict[str, tuple[float, float]] = {}
    for b in bindings:
        qid = b["item"]["value"].rsplit("/", 1)[-1]
        m = POINT.match(b["coord"]["value"])
        if m and qid not in out:
            out[qid] = (float(m.group(1)), float(m.group(2)))
    return out


def wikidata_points(qids: set[str], cache_dir: Path) -> dict[str, tuple[float, float]]:
    """P625 points of the given items, fetched once per id set and cached."""
    if not qids:
        return {}
    ids = sorted(qids, key=lambda q: int(q[1:]))
    key = hashlib.sha256(" ".join(ids).encode()).hexdigest()[:12]
    path = cache_dir / f"content-coords-{key}.json"
    if path.exists():
        return {k: tuple(v) for k, v in json.loads(path.read_text(encoding="utf-8")).items()}
    from ..fetch.wikidata import _run

    out: dict[str, tuple[float, float]] = {}
    for i in range(0, len(ids), 200):
        values = " ".join(f"wd:{q}" for q in ids[i : i + 200])
        out |= parse_wd_points(
            _run(f"SELECT ?item ?coord WHERE {{ VALUES ?item {{ {values} }} ?item wdt:P625 ?coord }}")
        )
    path.write_text(json.dumps(out, sort_keys=True), encoding="utf-8")
    return out


def _covers(walls: shapely.STRtree, p: shapely.Point) -> bool:
    if not len(walls.geometries):
        return False
    x0, y0, x1, y1 = shapely.total_bounds(walls.geometries)
    return bool(x0 <= p.x <= x1 and y0 <= p.y <= y1)


def check_records(
    records: list[tuple[str, dict]],
    shapes: dict[str, shapely.Geometry],
    wd: dict[str, tuple[float, float]],
    city_bbox_5514: tuple[float, float, float, float],
    walls: shapely.STRtree | None = None,
) -> list[Check]:
    """One Check per record. `shapes` maps osm keys ('w123') to EPSG:5514 geometries. `walls` (the
    area's building outlines) confirm low-confidence records without ids that lie on a building."""
    to5514 = wgs84_to_5514()
    e0, n0, e1, n1 = city_bbox_5514
    out: list[Check] = []
    for file, rec in records:
        c = Check(str(rec.get("id")), file)
        out.append(c)
        loc = rec.get("location")
        if not isinstance(loc, dict) or loc.get("lat") is None:
            c.ok, c.problems = False, ["no location"]
            continue
        p = record_point(rec)
        if not (e0 <= p.x <= e1 and n0 <= p.y <= n1):
            c.problems.append("outside the Prague bounding box")
        target = p
        ref = loc.get("osm")
        if ref:
            shape = shapes.get(osm_key(ref))
            if shape is None:
                c.problems.append(f"OSM {ref} not found in the extract (deleted, or untagged?)")
            else:
                target = shape
                c.osm_m = round(float(shapely.distance(p, shape)), 1)
                limit = OSM_NODE_M if ref.startswith("node/") else OSM_SHAPE_M
                if c.osm_m > limit:
                    c.problems.append(f"{c.osm_m:.0f} m from OSM {ref} (max {limit:.0f} m)")
                else:
                    c.checked_by.append("osm")
        qid = loc.get("wikidata")
        if qid and qid in wd:
            lon, lat = wd[qid]
            q = shapely.Point(*to5514.transform(lon, lat))
            c.wd_m = round(float(shapely.distance(q, target)), 1)
            # a long structure (viaduct, wall) may be mapped in segments: its Wikidata point can lie
            # on another segment, up to half its sourced length (`extent_m`) away
            limit = max(WD_M, float(rec.get("extent_m") or 0) / 2)
            if c.wd_m > limit:
                c.problems.append(f"Wikidata {qid} point is {c.wd_m:.0f} m away (max {limit:.0f} m)")
            else:
                c.checked_by.append("wikidata")
        if not c.checked_by and not c.problems and walls is not None and not (ref or qid):
            near = walls.query_nearest(p, max_distance=WALL_M, return_distance=True)
            if len(near[0]):
                c.checked_by.append("building")
        # a record pinned to a building (no ids) can only be confirmed where the area's buildings are
        away = walls is not None and not (ref or qid) and not _covers(walls, p)
        if not c.checked_by and rec.get("confidence") != "low" and not away:
            c.problems.append("no OSM shape or Wikidata point confirms the position")
        c.ok = not c.problems
    return out


def summary(checks: list[Check]) -> dict[str, dict[str, int]]:
    """Per file: total, ok (confirmed), failed, unchecked (low confidence, not shipped), and how many
    each source confirmed."""
    out: dict[str, dict[str, int]] = {}
    for c in checks:
        s = out.setdefault(
            c.file, {"total": 0, "ok": 0, "failed": 0, "unchecked": 0, "osm": 0, "wikidata": 0, "building": 0}
        )
        s["total"] += 1
        s["unchecked" if c.unchecked else "ok" if c.ok else "failed"] += 1
        for k in ("osm", "wikidata", "building"):
            s[k] += k in c.checked_by
    return out
