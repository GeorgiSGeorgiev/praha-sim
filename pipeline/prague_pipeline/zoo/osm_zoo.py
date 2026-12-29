"""What OpenStreetMap has mapped inside Prague Zoo, in scene metres, with every tag (`pp zoo --survey`)."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import shapely

from .. import osm
from ..content.osm_shapes import as_area
from ..context import Context
from ..crs import wgs84_to_5514
from ..pack.frame import krovak_to_scene

CONF = Path(osm.__file__).with_name("osmconf_zoo.ini")
VERSION = 1
ZOO_RELATION = "r2412567"
BBOX_WGS84 = (14.3975, 50.1130, 14.4145, 50.1235)  # west, south, east, north, with some room
_HSTORE = re.compile(r'"((?:[^"\\]|\\.)*)"=>"((?:[^"\\]|\\.)*)"')
_NOT_TAGS = {"osm_id", "geometry", "other_tags", "osm_way_id"}


@dataclass
class Thing:
    """One mapped object: its id, its shape in scene metres (x, z) and its tags."""

    id: str
    geom: object
    tags: dict[str, str] = field(default_factory=dict)

    @property
    def name(self) -> str:
        return self.tags.get("name", "")


def scene(g):
    return shapely.transform(g, lambda c: np.column_stack(krovak_to_scene(c[:, 0], c[:, 1])))


def bbox_5514() -> tuple[float, float, float, float]:
    w, s, e, n = BBOX_WGS84
    xs, ys = wgs84_to_5514().transform([w, w, e, e], [s, n, s, n])
    return min(xs), min(ys), max(xs), max(ys)


def read(ctx: Context) -> tuple[object, dict[str, Thing]]:
    """(the zoo's outline, the things in or across it by id); kept in the area's cache, since reading the
    whole city's extract takes half a minute."""
    pbf = osm.fetch(ctx)
    stat = pbf.stat()
    text = f"v{VERSION} {pbf.name} {stat.st_size} {int(stat.st_mtime)} {BBOX_WGS84} {CONF.read_text()}"
    tag = hashlib.sha256(text.encode()).hexdigest()[:12]
    path = ctx.paths.area_root() / "content_cache" / f"zoo-{tag}.json"
    if not path.exists():
        outline, things = _read(pbf)
        rows = [[t.id, shapely.to_wkt(t.geom, 3), t.tags] for t in things.values()]
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps([shapely.to_wkt(outline, 3), rows], ensure_ascii=False), encoding="utf-8")
    outline, rows = json.loads(path.read_text(encoding="utf-8"))
    return shapely.from_wkt(outline), {i: Thing(i, shapely.from_wkt(g), t) for i, g, t in rows}


def _read(pbf: Path) -> tuple[object, dict[str, Thing]]:
    things: dict[str, Thing] = {}
    for layer in ("multipolygons", "lines", "points"):
        df = osm.read(pbf, layer, bbox_5514(), conf=CONF)
        for row in df.to_dict("records"):
            tags = {k: str(v) for k, v in row.items() if k not in _NOT_TAGS and isinstance(v, str) and v}
            for k, v in _HSTORE.findall(str(row.get("other_tags") or "")):
                tags[k] = v.replace('\\"', '"')
            g = row["geometry"]
            if g is None or g.is_empty:
                continue
            if tags.get("highway") is None or tags.get("area") == "yes":
                g = as_area(g)
            if row["osm_id"] not in things:
                things[row["osm_id"]] = Thing(row["osm_id"], scene(g), tags)
    if ZOO_RELATION not in things:
        raise RuntimeError(f"the zoo's outline {ZOO_RELATION} is not in the OSM extract")
    outline = things.pop(ZOO_RELATION).geom
    inside = {k: t for k, t in things.items() if t.geom.intersects(outline)}
    return outline, inside


def survey(ctx: Context, only: str | None = None) -> None:
    """Prints every thing inside: id, middle, size and tags."""
    outline, things = read(ctx)
    print(
        f"[pp] zoo: {outline.area:.0f} m2, bounds {[round(v) for v in outline.bounds]}, {len(things)} things"
    )
    skip = {"source", "osm_version", "osm_timestamp", "osm_uid", "osm_user", "osm_changeset"}
    for t in sorted(things.values(), key=lambda t: (t.geom.geom_type, t.name)):
        text = " ".join(
            f"{k}={v}"
            for k, v in t.tags.items()
            if k not in skip and not k.startswith(("addr:", "ref:ruian", "building:ruian"))
        )
        if only and not re.search(only, text):
            continue
        c = t.geom.centroid
        g = t.geom.geom_type
        size = f"{t.geom.area:.0f}m2" if "Polygon" in g else f"{t.geom.length:.0f}m" if "Line" in g else ""
        print(f"{t.id} {c.x:.0f},{c.y:.0f} {size} {text}")
