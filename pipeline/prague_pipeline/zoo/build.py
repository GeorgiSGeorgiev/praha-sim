"""zoo.json: Prague Zoo for the web, from the curated table, OSM and the built city. Checked as it is made.

Format: docs/schemas.md ("zoo.json"). `pp zoo --build` makes and checks it alone; stage 15_content writes it.
"""

from __future__ import annotations

import re

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon

from ..era.build import load_curated
from ..pack.frame import wgs84_to_scene
from . import traits
from .enclosures import Enclosure, houses, resolve, visitor_paths
from .furnish import furnish
from .nav import PERCH, WATER, ways_for
from .osm_zoo import read
from .visit import Finder, from_path, inner_path, looks, net, places, room_to_stand, without_doors
from .zone import closed, zone

VERSION = 1
HIDE_SHARE = 0.4  # a drawn house this far inside an aviary's outline is that aviary
LIFT_CLEAR_M = 5.0  # on both sides of the chairlift: crowns keep off the chairs
POND_M2 = 4.0  # less of the map's water in a yard is the grain of the drawing
GAP_M = 0.6  # an outline may be open for so much in all: the grain of the drawing


def _r(v: float, n: int = 2) -> float:
    return round(float(v), n)


def _flat(p, n: int = 2) -> list[float]:
    return [_r(v, n) for c in np.asarray(p)[:, :2] for v in c]


def _rings(g) -> list[list[list[float]]]:
    """Polygons as [outer, holes…] flat rings without the closing corner."""
    out = []
    for p in shapely.get_parts(g):
        if p.geom_type == "Polygon" and p.area > 0.3:
            q = p.simplify(0.05)
            out.append([_flat(np.asarray(r.coords)[:-1]) for r in (q.exterior, *q.interiors)])
    return out


def species_rows() -> dict[str, dict]:
    out = {}
    for s in load_curated("zoo_species"):
        out[s["id"]] = {
            "cs": s["name"]["cs"], "en": s["name"]["en"], "la": s["latin"], "form": s["form"],
            "L": s["length_m"], "H": s["height_m"], "winter": int(bool(s["winter_indoors"])),
            **({"live": s["lives_in"]} if s.get("lives_in") else {}),
            **({"kg": s["weight_kg"]} if s.get("weight_kg") else {}),
            "src": s["sources"][0]["url"],
        }  # fmt: skip
    return out


def _hours(rec: dict) -> dict:
    return {k: v for k, v in rec.items() if k not in ("sources", "verified", "confidence", "notes", "note")}


def _drawn(ground, bld, hide) -> tuple[object, list[int], list[list[float]]]:
    """The city's own houses in the zoo without the hidden ones, those ones' ids and places."""
    box = shapely.box(-1650, -3850, -650, -2950)
    i = np.flatnonzero(shapely.intersects(ground.houses, box))
    ids = bld["building_id"].to_numpy()
    keep, gone, where = [], [], []
    for k in i:
        g = ground.houses[k]
        inside = hide is not None and g.intersection(hide).area > HIDE_SHARE * g.area
        if not inside:
            keep.append(g)
            continue
        gone.append(int(ids[k]))
        # (a little more than the house: its doors stand on the wall)
        where += [
            _flat(np.asarray(p.exterior.coords)[:-1], 1)
            for p in shapely.get_parts(g.buffer(0.6, join_style="mitre"))
        ]
    return shapely.union_all(keep), sorted(gone), where


def build(ctx, ground, bld) -> tuple[dict, dict]:
    outline, things = read(ctx)
    by_osm = houses(things)
    records = {r["id"]: r for r in load_curated("zoo_enclosures")}
    aviaries = [by_osm[r["outline"]["osm"]] for r in records.values()
                if r["has"].get("hidehouse") and r["outline"].get("osm") in by_osm]  # fmt: skip
    halls = [t.geom for t in things.values() if t.tags.get("aerialway") == "station" and t.geom.area > 9]
    drawn, gone, gone_at = _drawn(ground, bld, shapely.union_all([*aviaries, *halls]).buffer(0.8))
    found = resolve(things, outline, drawn)
    wet = shapely.union_all(
        [t.geom for t in things.values() if t.tags.get("natural") == "water" and t.geom.area > 6]
        + [g for g in ground.t_water.geometries if g.intersects(outline)]
    )
    spec = species_rows()
    paths = shapely.union_all([t.geom for t in visitor_paths(things)])
    visit = {r["id"]: r for r in load_curated("zoo_visit")}
    gates = [wgs84_to_scene(p["lon"], p["lat"]) for p in visit["zoo-entrances"]["points"]]
    joins = [
        LineString([wgs84_to_scene(lon, lat) for lat, lon in p["join"]])
        for p in visit["zoo-entrances"]["points"]
        if "join" in p
    ]
    ways, steps, pairs, nodes = net(things, outline, gates, joins)
    find = Finder(ways)
    rings = [e.ring for e in found]
    rows, problems, shut = [], [], 0
    total = {"animals": 0, "places": 0, "ways": 0, "looks": 0, "barrier_m": 0.0, "props": 0}
    kinds: dict[str, float] = {}
    extra_ways: list[np.ndarray] = [np.asarray(j.coords) for j in joins]
    for n, e in enumerate(found):
        problems += [f"{e.id}: {p}" for p in e.problems]
        if e.ring.is_empty:
            continue
        for a in e.rec["animals"]:
            a["form"], a["length"] = spec[a["species"]]["form"], spec[a["species"]]["L"]
        z = zone(e, wet)
        gap = closed(e, z)
        shut += gap <= GAP_M
        if gap > GAP_M:
            problems.append(f"{e.id}: {gap:.1f} m of its outline are open")
        has = e.rec["has"]
        inner, doors = [], []
        if has.get("walk"):
            inner, doors, extra = inner_path(e, paths, find)
            extra_ways += extra
            keep = shapely.union_all([LineString(p).buffer(1.1) for p in inner])
        else:
            keep = Polygon()
        i = ground.t_tree.query(e.ring, "intersects")
        trees = np.array([[ground.trees[k].x, ground.trees[k].y] for k in i]).reshape(-1, 2)
        block = shapely.union_all([drawn, keep])
        f = furnish(e, z, trees, block, wet)
        if e.rec["animals"] and has.get("gates") and not f.gates and not f.doors:
            problems.append(f"{e.id}: no gate for its keepers")
        animals = []
        for a in e.rec["animals"]:
            nav = ways_for(e, z, f, trees, drawn, wet, a)
            problems += check_nav(e, z, a, nav)
            m, w, y = a["count"]
            total["animals"] += m + w + y
            total["places"] += len(nav.nodes)
            total["ways"] += len(nav.ways)
            animals.append(
                {
                    "s": a["species"],
                    "n": [m, w, y],
                    "p": [v for q in nav.nodes for v in (_r(q[0]), _r(q[1]), q[2], _r(q[3]))],
                    "w": [k for q in nav.ways for k in q],
                }
            )
        first = [p for k, p in e.sides if k == "front"] or [p for k, p in e.sides if k in ("back", "house")]
        near = e.ring.buffer(20)
        beside = [r for k, r in enumerate(rings) if k != n and r.intersects(near)]
        block = shapely.union_all([drawn, wet.buffer(-0.2), *beside, e.ring.buffer(-0.05)])
        look = looks(e, find, block, first)
        if not look:
            look = looks(e, find, block, [np.asarray(e.ring.exterior.coords)])
        if not look:
            look = from_path(e, find, drawn)
        if not look and e.rec["animals"] and not has.get("walk") and not has.get("closed"):
            problems.append(f"{e.id}: nowhere to look in from, {e.ring.distance(paths):.1f} m from a path")
        total["props"] += len(f.props)
        lines = []
        for t, h, side, p in z.lines:
            for q in without_doors(p, doors):
                length = float(np.hypot(*np.diff(q, axis=0).T).sum())
                total["barrier_m"] += length
                kinds[t] = kinds.get(t, 0.0) + length
                lines.append([t, _r(h), side[0], _flat(q)])
        ponds = [
            r for g in shapely.get_parts(wet.intersection(e.ring)) if g.area > POND_M2 for r in _rings(g)
        ]
        if has.get("cascade") and not (ponds or f.pools or any(w for _, _, w in z.holes)):
            problems.append(f"{e.id}: its waterfall has no water to fall into")
        src = e.rec["sources"][0]["url"]
        rows.append(
            {
                "id": e.id,
                "cs": e.rec["name"]["cs"],
                "en": e.rec["name"]["en"],
                "part": e.rec["part"],
                "ring": _flat(np.asarray(e.ring.exterior.coords)[:-1]),
                "g": e.rec["ground"],
                "lines": lines,
                "holes": [[_r(d), w, r] for g, d, w in z.holes for r in _rings(g)],
                "pools": [r for g in f.pools for r in _rings(g)],
                "ponds": ponds,
                "props": [[k, _r(x), _r(y), _r(a), _r(s)] for k, x, y, a, s in f.props],
                "doors": [[_r(v) for v in d] for d in f.doors],
                "gates": [[_r(v) for v in d] for d in f.gates],
                "walk": [_flat(p) for p in inner],
                "ways_in": [[_r(v) for v in d] for d in doors],
                "look": [[_r(v) for v in q[:3]] + [q[3], _r(q[4], 1)] for q in look],
                "animals": animals,
                "has": {
                    k: v
                    for k, v in has.items()
                    if k
                    in (
                        "roofed",
                        "basalt",
                        "stand",
                        "terraces",
                        "tiers",
                        "site",
                        "closed",
                        "hotwire",
                        "walk",
                        "cascade",
                    )  # fmt: skip
                },
                **({"fact": e.rec["fact"]} if e.rec.get("fact") else {}),
                "est": e.rec["estimate"],
                "conf": e.rec["confidence"],
                "src": src,
            }
        )
    problems += [f"{k}: every place to look in from is in a barrier" for k in room_to_stand(rows)]
    total["looks"] = sum(len(r["look"]) for r in rows)
    lift = visit["zoo-chairlift"]
    ends = [[_r(v) for v in wgs84_to_scene(lon, lat)] for lat, lon in lift["ends"]]
    doors_in = []
    for p in visit["zoo-entrances"]["points"]:
        x, y = wgs84_to_scene(p["lon"], p["lat"])
        doors_in.append({"name": p["name"], "x": _r(x), "z": _r(y)})
    if len(halls) != 2:
        problems.append(f"chairlift: {len(halls)} stations")
    for d in doors_in:
        i, along, far = find.at(d["x"], d["z"])
        d |= {"way": i, "at": _r(along, 1)}
        if far > 12:
            problems.append(f"entrance {d['name']}: {far:.0f} m from any path")
    houses_in = []
    for p in load_curated("zoo_pavilions"):
        g = by_osm.get(p["osm"])
        if g is None:
            problems.append(f"{p['id']}: {p['osm']} is no house in OSM")
            continue
        c = g.representative_point()
        ids = bld["building_id"].to_numpy()[ground.t_house.query(c, "within")]
        i, along, _ = find.at(c.x, c.y)
        houses_in.append(
            {
                "id": p["id"],
                "cs": p["name"]["cs"],
                "en": p["name"]["en"],
                "x": _r(c.x),
                "z": _r(c.y),
                "b": [int(k) for k in ids],
                "ring": _flat(np.asarray(g.exterior.coords)[:-1]) if g.geom_type == "Polygon" else [],
                "species": p["species"],
                "fact": p["fact"],
                "src": p["sources"][0]["url"],
                "way": i,
                "at": _r(along, 1),
            }  # fmt: skip
        )
    rock = shapely.union_all([t.geom for t in things.values() if t.tags.get("natural") == "bare_rock"])
    cliff = [t.geom for t in things.values() if t.tags.get("natural") == "cliff"]
    edge = max(shapely.get_parts(outline), key=lambda p: p.area).exterior
    spots = [{**p, "x": _r(p["x"]), "z": _r(p["z"]), "at": _r(p["at"], 1)} for p in places(things, find)]
    doc = {
        "version": VERSION,
        "outline": _flat(np.asarray(edge.coords)[:-1], 1),
        "species": {k: v for k, v in spec.items() if _named(k, records, houses_in)},
        "enclosures": rows,
        "pavilions": houses_in,
        "gone": gone,
        "gone_at": gone_at,
        "bare": _bare(rows, found, wet, ends),
        "ways": [_flat(w, 1) for w in ways],
        "steps": steps,
        "ends": [int(v) for v in pairs.ravel()],
        "nodes": _flat(nodes, 1),
        "paths": [_flat(w, 1) for w in extra_ways],
        "rock": _rings(rock.simplify(0.4)),
        "cliff": [_flat(g.simplify(0.3).coords, 1) for c in cliff for g in shapely.get_parts(c)],
        "lift": {"ends": [v for p in ends for v in p], **_line(things, halls, ends),
                 "chairs": lift["chairs"], "length": lift["length_m"],
                 "rise": lift["rise_m"], "season": _dates(lift["season_2026"])},  # fmt: skip
        "entrances": doors_in,
        "places": spots,
        "hours": _hours(visit["zoo-hours"]),
        "talks": {k: visit["zoo-feeding"][k] for k in ("talks", "minutes", "days")}
        | {"season": _dates(visit["zoo-feeding"]["season"])},
    }  # fmt: skip
    rep = {
        "enclosures": len(rows), "closed": shut, "species": len(doc["species"]),
        "hidden_houses": len(gone), "paths_m": round(sum(LineString(w).length for w in ways)),
        **{k: round(v) for k, v in total.items()},
        "barriers_m": {k: round(v) for k, v in sorted(kinds.items())},
        "problems": problems,
    }  # fmt: skip
    return doc, rep


def publish(src, web, idx: dict) -> None:
    """zoo.json into the published data; `idx` (index.json) learns of it and of the houses it takes away."""
    import json

    doc = json.loads(src.read_text(encoding="utf-8"))
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    (web / "zoo.json").write_text(text, encoding="utf-8")
    idx["globals"]["zoo"] = "zoo.json"
    idx["gone"] = doc["gone"]
    idx["goneAt"] = doc["gone_at"]
    idx["bare"] = doc["bare"]


def _line(things: dict, halls: list, ends: list) -> dict:
    """The chairlift's pylons as shares of its line, and its stations' houses [x, z, turn, length, width]."""
    line = LineString(ends)
    masts = [t.geom.centroid for t in things.values() if t.tags.get("aerialway") == "pylon"]
    rows = []
    for g in sorted(halls, key=lambda g: line.project(g.centroid)):
        c = np.asarray(shapely.minimum_rotated_rectangle(g).exterior.coords)
        u, v = c[1] - c[0], c[2] - c[1]
        row = (g.centroid.x, g.centroid.y, np.arctan2(u[1], u[0]), np.hypot(*u), np.hypot(*v))
        rows.append([_r(q, 3) for q in row])
    on = sorted(line.project(p, normalized=True) for p in masts if line.distance(p) < 3)
    return {"pylons": [_r(q, 3) for q in on], "halls": rows}


def _bare(rows: list[dict], found: list[Enclosure], water, ends: list) -> list[list[float]]:
    """Where no tree of the map is drawn: in the water of an enclosure and in the way of the chairlift."""
    yards = shapely.union_all([e.ring for e in found])
    pools = [Polygon(np.reshape(p[0], (-1, 2))) for r in rows for p in r["pools"]]
    ponds = [w for w in shapely.get_parts(water) if w.intersects(yards)]
    strip = LineString(ends).buffer(LIFT_CLEAR_M, cap_style="square")
    bare = shapely.union_all([strip, *pools, *ponds]).buffer(0.4)
    return [_flat(np.asarray(g.exterior.simplify(0.2).coords)[:-1], 1) for g in shapely.get_parts(bare)]


def _dates(text: str) -> list[str]:
    return re.findall(r"\d{4}-\d{2}-\d{2}", text)[:2]


def _named(key: str, records: dict, pavilions: list[dict]) -> bool:
    return any(a["species"] == key for r in records.values() for a in r["animals"]) or any(
        key in p["species"] for p in pavilions
    )


def check_nav(e: Enclosure, z, animal: dict, nav) -> list[str]:
    """What is wrong with an animal's places and ways: they must stay inside every barrier."""
    out = []
    who = f"{e.id}/{animal['species']}"
    land = z.land.buffer(0.02)
    ground = [p for p in nav.nodes if p[2] != PERCH and p[2] != 3]
    if len(ground) < 2:
        out.append(f"{who}: only {len(ground)} place to be")
    if any(not land.contains(Point(p[:2])) for p in ground):
        out.append(f"{who}: a place lies outside")
    for a, b in nav.ways:
        w = LineString([nav.nodes[a][:2], nav.nodes[b][:2]])
        if w.difference(z.land.buffer(0.9)).length > 0.05:
            out.append(f"{who}: a way leads outside")
            break
    if animal["form"] in ("sealion", "hippo", "gharial", "penguin", "otter") and not any(
        p[2] == WATER for p in nav.nodes
    ):
        out.append(f"{who}: no water to swim in")
    if animal["form"] in traits.CLIMB | traits.FLY and not any(p[2] == PERCH for p in nav.nodes):
        out.append(f"{who}: nothing to climb or sit on")
    return out


def summary(ctx, keep: bool = True) -> int:
    """`pp zoo --build`: makes it, prints counts and problems."""
    import json

    from ..io import read_layer, write_json
    from ..pack import fairs

    bld = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    bld = bld[~(bld.geometry.is_empty | bld.geometry.isna())]
    doc, rep = build(ctx, fairs.load(ctx), bld)
    if keep:
        write_json(doc, ctx.paths.build("15_content") / "out" / "zoo.json")
    for k, v in rep.items():
        if k != "problems":
            print(f"[pp] zoo {k}: {v}")
    for p in rep["problems"]:
        print(f"    !! {p}")
    size = len(json.dumps(doc, ensure_ascii=False)) / 1e3
    print(f"[pp] zoo.json: {size:.0f} kB, {len(rep['problems'])} problems")
    return 1 if rep["problems"] else 0
