"""projects.json: the construction projects of data/curated/constructions.*.yaml for the web (M8).

One project is one bundle of changes: the houses it adds, the houses that go, the streets and tracks. The new
houses are simplified volumes of our own on the published outline and height. Here they are fitted into the
built city, so that none stands in a carriageway, on a tram track or in a house that stays:

- a house lying mostly inside a new outline goes with it (as do those the record names);
- what is left in the way is cut out of the new outline, which keeps its largest piece.
"""

from __future__ import annotations

import zlib

import numpy as np
import shapely

from ..era import codes as C
from ..era.build import load_curated
from ..era.codes import ERA_ID
from ..facade.params import KIT, KIT_EXTRA, code_id
from ..io import read_layer
from ..pack.facade_pack import OFF, RECORD_BYTES
from ..pack.fairs import Ground
from ..pack.frame import wgs84_to_scene
from . import sites
from .coords import osm_key
from .over_rails import Rails

VERSION = 1
MOST = 14  # (12 for the pilot; two more came with ring 1)
ID0 = 0xF0000000  # building ids of the projects' houses: far above the real ones
GONE_SHARE = 0.5  # a house this far inside a new outline goes
STAY_M = 0.4  # gap to a house that stays
ROAD_M = 1.0  # beside the carriageway (the kerb and a narrow pavement are drawn over it)
TRACK_M = 2.2
MIN_M2 = 60.0
HALL_M = 3.0
OVER_M = 30.0  # of track under a station building make it a deck
DEEP_M = {"office": 17.0, "residential": 14.0, "hotel": 15.0, "mixed": 16.0}  # from the street to the yard
YARD_M2 = 180.0
BACK_M = 2.4
SINK_M = 0.3  # the wall foot goes this far into the lowest ground under it
# look of the new houses by use: storey m, bay m, window, ground floor, wall, trim, roof material, roof, kit
LOOK = {
    "office": (3.7, 2.7, "curtain", "lobby", 0xC9CCCB, 0x5A6066, "bitumen", 0x8F918E, 0),
    "residential": (3.0, 3.4, "square", "shopfront", 0xE4DFD3, 0x6B6A66, "green", 0x737A5E, KIT["loggia"]),
    "culture": (4.5, 3.0, "curtain", "lobby", 0xE9E7E1, 0xB9B5AB, "bitumen", 0xD5D2CA, 0),
    "transport": (5.0, 4.0, "curtain", "lobby", 0xCFD2D1, 0x4E5459, "bitumen", 0xA9ACA9, 0),
    "retail": (4.2, 4.0, "ribbon", "shopfront", 0xD8D3C8, 0x5E5B55, "bitumen", 0x94938D, 0),
    "mixed": (3.3, 3.0, "ribbon", "shopfront", 0xD9CDBB, 0x5F5D59, "green", 0x737A5E, 0),
    "school": (3.8, 3.2, "ribbon", "lobby", 0xEDE6D2, 0x72706A, "green", 0x737A5E, 0),
    "hotel": (3.2, 3.0, "square", "lobby", 0xD5C9B6, 0x5C5953, "bitumen", 0x94938D, 0),
}
LINE_CLASS = {"road": 4, "street": 7, "tunnel": 2, "bridge": 2}


def _xy(points) -> np.ndarray:
    return np.array([wgs84_to_scene(float(lon), float(lat)) for lat, lon in points], dtype=float)


def _flat(xz: np.ndarray) -> list[float]:
    return [round(float(v), 2) for v in np.asarray(xz)[:, :2].ravel()]


def _house(bid, geom) -> list[float]:
    """[id, x, z] of a house that goes; the point decides its tile, as in the tile packing."""
    p = shapely.point_on_surface(geom)
    return [int(bid), round(float(p.x), 1), round(float(p.y), 1)]


def value(v):
    """The plain value of a sourced number or date, or None."""
    return v.get("value") if isinstance(v, dict) else v


def largest(poly) -> shapely.Polygon:
    parts = [p for p in shapely.get_parts(poly) if p.geom_type == "Polygon"]
    return max(parts, key=shapely.area) if parts else shapely.Polygon()


def fit(shape: shapely.Polygon, g: Ground, gone: set[int], others: list) -> tuple[shapely.Polygon, set[int]]:
    """(the outline without what stays in the way, rows of the houses that go); `gone`: already going."""
    rows = [int(i) for i in g.t_house.query(shape, predicate="intersects")]
    take = {i for i in rows if shapely.intersection(g.houses[i], shape).area >= GONE_SHARE * g.houses[i].area}
    cut = [shapely.buffer(g.houses[i], STAY_M, join_style="mitre") for i in rows if i not in take | gone]
    near = g.t_road.query(shape, predicate="dwithin", distance=12.0)
    cut += [shapely.buffer(g.roads[i], g.road_half[i] + ROAD_M, cap_style="flat") for i in near]
    tram = g.t_tram.query(shape, predicate="dwithin", distance=TRACK_M)
    cut += [shapely.buffer(g.t_tram.geometries[i], TRACK_M) for i in tram]
    cut += [shapely.buffer(o, STAY_M, join_style="mitre") for o in others]
    left = largest(shapely.difference(shape, shapely.union_all(cut))) if cut else shape
    # no slivers and spikes along a cut, no more corners than the walls need
    opened = shapely.buffer(shapely.buffer(left, -1.0, join_style="mitre"), 1.0, join_style="mitre")
    left = largest(shapely.intersection(opened, left))
    return shapely.simplify(shapely.Polygon(left.exterior), 0.25), take


def facade(use: str, height: float, floors: int, key: str) -> list[int]:
    """The 32-byte facade record (docs/schemas.md) of a new house: contemporary, plain, by its use."""
    storey, bay, window, ground, wall, trim, roof_m, roof, kit = LOOK[use]
    rec = np.zeros(RECORD_BYTES, dtype=np.uint8)
    n = max(1, floors)
    gh = height if n == 1 else min(height / n * 1.25, height - (n - 1) * 2.4)
    sh = storey if n == 1 else (height - gh) / (n - 1)
    dm = lambda v: int(np.clip(round(v * 10), 0, 255))  # noqa: E731
    rec[OFF["era"]] = rec[OFF["structure_era"]] = ERA_ID["E14"]
    rec[OFF["variant"]] = 1
    rec[OFF["confidence"]] = 100
    rec[OFF["floors"]] = min(n, 255)
    rec[OFF["ground_h_dm"]], rec[OFF["storey_h_dm"]] = dm(gh), dm(sh)
    rec[OFF["bay_w_dm"]] = dm(bay)
    rec[OFF["ground_floor"]] = code_id(C.GROUND_FLOORS, ground)
    rec[OFF["corner"]] = code_id(C.CORNERS, "none")
    rec[OFF["roof_material"]] = code_id(C.ROOF_MATERIALS, roof_m)
    for off, rgb in (("wall_rgb", wall), ("trim_rgb", trim), ("roof_rgb", roof)):
        rec[OFF[off] : OFF[off] + 3] = [rgb >> 16, (rgb >> 8) & 255, rgb & 255]
    rec[OFF["plinth_dm"]] = 3
    canopy = KIT_EXTRA["canopy"] if use in ("culture", "transport", "hotel") else 0
    rec[OFF["kit"]] = code_id(C.WINDOW_SHAPES, window) | (canopy << 4)
    rec[OFF["kit"] + 1] = kit
    seed = np.array([zlib.crc32(f"facade:{key}".encode())], dtype="<u4")
    rec[OFF["seed"] : OFF["seed"] + 4] = seed.view(np.uint8)
    return rec.tolist()


def _ring(ring) -> list[float]:
    return _flat(shapely.get_coordinates(ring)[:-1])


def yards(shape: shapely.Polygon, use: str) -> shapely.Polygon:
    """The house with a courtyard where it is too deep for daylight (halls are allowed to be deep)."""
    if use not in DEEP_M:
        return shape
    inner = largest(shapely.buffer(shape, -DEEP_M[use], join_style="mitre"))
    if inner.area < YARD_M2:
        return shape
    inner = shapely.simplify(shapely.Polygon(inner.exterior), 0.5)
    return largest(shapely.difference(shape, inner))


def setback(shape: shapely.Polygon, body: dict, key: str, bid: int) -> dict | None:
    """The top floor as a house of its own standing back from the edge; the body loses that floor."""
    floors, storey = body["floors"], body["f"][OFF["storey_h_dm"]] / 10
    if floors < 4 or body["use"] not in DEEP_M:
        return None
    whole = yards(shape, body["use"])
    back = largest(shapely.buffer(whole, -BACK_M, join_style="mitre"))
    if back.area < 0.45 * whole.area:
        return None
    body["h"] = round(body["h"] - storey, 2)
    body["floors"] = floors - 1
    body["f"][OFF["floors"]] = floors - 1
    f = facade(body["use"], storey, 1, key + ":top")
    f[OFF["ground_floor"]] = code_id(C.GROUND_FLOORS, "plain")
    return {
        "id": bid,
        "ring": _ring(back.exterior),
        "yards": [_ring(r) for r in back.interiors],
        "y": round(body["y"] + body["h"] - 0.2, 2),
        "h": round(storey + 0.2, 2),
        "floors": 1,
        "f": f,
    }


def _foot(g: Ground, ring: np.ndarray) -> float:
    """The lowest ground along an outline (m Bpv)."""
    line = shapely.segmentize(shapely.LinearRing(ring), 2.0)
    p = shapely.get_coordinates(line)
    return float(np.nanmin(sample(g, p[:, 0], p[:, 1])))


def sample(g: Ground, x, z):
    from ..pack.grading import sample_dem

    return sample_dem(g.dem, np.asarray(x, dtype=float), np.asarray(z, dtype=float))


def houses(
    rec: dict, g: Ground, rails: Rails, osm: dict[str, int], n0: int
) -> tuple[list, set[int], list, list]:
    """(the new houses, rows of the houses that go, outline and height of each, remarks for the log)."""
    remarks: list[str] = []
    gone = {osm[k] for k in (osm_key(r) for r in rec.get("removes") or []) if k in osm}
    if len(gone) < len(rec.get("removes") or []):
        remarks.append(f"{len(rec['removes']) - len(gone)} of the houses to remove are not in the data")
    out, placed, shells = [], [], []
    for i, b in enumerate(rec.get("buildings") or []):
        want = shapely.make_valid(shapely.Polygon(_xy(b["outline"])))
        under = rails.under(want) if b["use"] == "transport" else 0.0
        over = under > OVER_M or bool(b.get("deck"))
        left, take = rails.clear(largest(want), g) if over else fit(largest(want), g, gone, placed)
        gone |= take
        share = left.area / max(want.area, 1e-6)
        name = b["name"]["en"]
        if b["use"] == "transport":
            remarks.append(f"'{name}': {under:.0f} m of track under it, {'a deck' if over else 'a house'}")
        if left.area < MIN_M2 or share < 0.4:
            remarks.append(f"'{name}' dropped: {left.area:.0f} m² of {want.area:.0f} m² are free")
            continue
        if share < 0.97:
            remarks.append(f"'{name}' cut to {share:.0%} of its outline")
        placed.append(left)
        shells.append((left, float(value(b["height_m"]))))
        h = float(value(b["height_m"]))
        floors = int(value(b.get("floors")) or max(1, round(h / LOOK[b["use"]][0])))
        y = _foot(g, shapely.get_coordinates(left.exterior)) - SINK_M
        key = f"{rec['id']}:{i}"
        deck = None
        if over:
            level = rails.level(left, g)
            deck = {"y": round(level, 2), "columns": rails.columns(left, g)}
            # what is left over the deck is a hall; an open deck (a square over the tracks) has none
            hall = h - rails.CLEAR_M - rails.SLAB_M
            y, h, floors = level - SINK_M, (hall if hall > HALL_M else 0.0), 1
        body = {
            "deck": deck,
            "id": n0 + ID0,
            "name": b["name"],
            "ring": _ring(left.exterior),
            "yards": [_ring(r) for r in yards(left, b["use"]).interiors],
            "y": round(y, 2),
            "h": round(h + SINK_M, 2) if h else 0.0,
            "floors": floors,
            "use": b["use"],
            "f": facade(b["use"], max(h, HALL_M), floors, key),
            "top": None,
            "progress": value(b.get("progress")) or 0,
            "est": bool((b["height_m"] or {}).get("estimate") or (b["outline_from"] or {}).get("estimate")),
        }
        n0 += 1
        body["top"] = setback(left, body, key, n0 + ID0)
        n0 += body["top"] is not None
        out.append(body)
    return out, gone, shells, remarks


def _site(rec: dict, g: Ground, shells: list, gone: set[int]) -> dict | None:
    """The building site: the mapped outline, or for a planned project the ground round its houses."""
    if rec.get("site"):
        area = shapely.make_valid(shapely.Polygon(_xy(rec["site"])))
    elif shells:
        area = shapely.union_all([shapely.buffer(s, 8.0, join_style="mitre") for s, _ in shells])
    else:
        return None
    n = value((rec.get("today") or {}).get("cranes"))
    n = min(3, 1 + len(shells) // 2) if n is None else int(n)
    p = sites.plan(area, shells, n if shells else 0, g, gone, zlib.crc32(rec["id"].encode()))
    if (bad := sites.on_ways(p["fence"], g)) > 0.5:
        raise RuntimeError(f"{rec['id']}: {bad:.1f} m of its fence stand on an open street, track or path")
    return {
        "lots": [_flat(shapely.get_coordinates(q.exterior)[:-1]) for q in p["pieces"]],
        "fence": [[round(float(v), 2) for v in f.ravel()] for f in p["fence"]],
        "cranes": p["cranes"],
        "stock": p["stock"],
    }


def project(
    rec: dict, g: Ground, rails: Rails, ids: np.ndarray, osm: dict[str, int], n0: int
) -> tuple[dict, list[str]]:
    x, z = wgs84_to_scene(float(rec["location"]["lon"]), float(rec["location"]["lat"]))
    new, gone, shells, remarks = (
        houses(rec, g, rails, osm, n0) if rec["area"] == "pilot" else ([], set(), [], [])
    )
    site = _site(rec, g, shells, gone) if rec["area"] == "pilot" else None
    fx = rec["effects"]
    doc = {k: rec[k] for k in ("id", "name", "area", "kind", "status", "summary", "before", "after", "owner")}
    doc |= {
        "district": rec.get("district"),
        "x": round(x, 1),
        "z": round(z, 1),
        "start": value(rec.get("start")),
        "end": value(rec.get("expected_end")),
        "site": site,
        "progress": value((rec.get("today") or {}).get("progress")) or 0,
        "buildings": new,
        "gone": [_house(ids[i], g.houses[i]) for i in sorted(gone)],
        "lines": [
            {
                "kind": ln["kind"],
                "name": ln.get("name"),
                "path": _flat(_xy(ln["path"])),
                "est": bool((ln.get("path_from") or {}).get("estimate")),
                "stops": [[s["name"], *_flat(_xy([[s["lat"], s["lon"]]]))] for s in ln.get("stops") or []],
            }
            for ln in rec.get("lines") or []
        ],
        "radius": value(fx.get("happiness_radius_m")) or 0,
        "delta": value(fx.get("happiness_delta")) or 0,
        "changes": fx.get("network_changes") or [],
        "figures": fx.get("figures") or [],
        "sources": [{"url": s["url"], "title": s["title"]} for s in rec["sources"]],
        "verified": str(rec["verified"]),
        "confidence": rec["confidence"],
        "note": rec.get("note"),
    }
    return doc, remarks


def build(ctx, g: Ground) -> tuple[dict, dict]:
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    b = b[~(b.geometry.is_empty | b.geometry.isna())]
    ids = b["building_id"].to_numpy()
    osm = {o: i for i, o in enumerate(b["osm_id"]) if isinstance(o, str)} if "osm_id" in b else {}
    docs, remarks, n = [], {}, 0
    rails = Rails(ctx)
    recs = [r for r in load_curated("constructions") if not r.get("left_out")]
    if len(recs) > MOST:
        raise RuntimeError(f"{len(recs)} projects, at most {MOST} are shown (docs/m8-plan.md)")
    for rec in sorted(recs, key=lambda r: r["id"]):
        doc, said = project(rec, g, rails, ids, osm, n)
        n += sum(2 if b["top"] else 1 for b in doc["buildings"])
        docs.append(doc)
        if said:
            remarks[rec["id"]] = said
    counts = {
        "projects": len(docs),
        "buildings": n,
        "gone": sum(len(d["gone"]) for d in docs),
        "remarks": remarks,
    }
    return {"version": VERSION, "projects": docs}, counts
