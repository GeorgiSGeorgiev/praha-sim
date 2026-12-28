"""Protests, marches, parades and other gatherings of city_events.json (M9 parts 13 A and 14).

Places and routes come from data/curated/protests.*.yaml and street_events.yaml. Each place gets its own
crowd, scaled to the ground that is truly free there (gather_ground.py); each march a way through the streets
in the order of the record, that never touches itself (course.py). `pp.py gatherings` prints them all without
packing the area. Format: docs/schemas.md ("Simulation globals", city_events.json).
"""

from __future__ import annotations

import json

import numpy as np
import shapely

from ..era.build import load_curated
from . import course as cs
from . import film_sets
from .fairs import STALL_D, STALL_W, Ground, _boxes
from .frame import wgs84_to_scene
from .gather_ground import Place, gates

DRAWN_MAX, DRAWN_HUGE, HUGE = 900, 1500, 10_000  # people drawn; of a crowd as large as HUGE
PER_POLICE = 45
SHUT_BEYOND_M = 16.0  # a street stays shut this far beyond its crowd
ROW_M, ABREAST = 1.8, 4  # a column on the march
MARCH_MAX = 420
HOOK_M = 60.0
TOUCH_M = 7.0  # a column never comes closer to its own way
SCHEDULE = ("from", "to", "easter", "near", "days", "hours")


def _at(loc: dict) -> tuple[float, float]:
    x, z = wgs84_to_scene(float(loc["lon"]), float(loc["lat"]))
    return float(x), float(z)


def _flat(p: np.ndarray) -> list[float]:
    return [round(float(v), 1) for v in np.asarray(p).reshape(-1)]


def drawn(rec: dict) -> int:
    """People drawn of a crowd: all of a small one, a part of a large one."""
    most = rec["crowd_max"]
    typical = rec["crowd_typical"]
    n = typical if typical <= 250 else 250 + (typical - 250) * 0.3
    return int(min(n, DRAWN_HUGE if most >= HUGE else DRAWN_MAX))


def stalls_of(f: dict) -> object | None:
    """The ground a market takes."""
    s = np.asarray(f.get("stalls") or []).reshape(-1, 3)
    keep = [shapely.Point(f["x"], f["z"])]
    if len(s):
        keep += list(_boxes(s[:, :2], s[:, 2], STALL_W + 0.8, STALL_D / 2 + 0.3, STALL_D / 2 + 1.8))
    if f.get("tree"):
        keep.append(shapely.Point(f["tree"][:2]).buffer(0.24 * f["tree"][2] + 1.5))
    keep += [shapely.Point(q[:2]).buffer(5.0) for q in f.get("stage") or []]
    t = np.asarray(f.get("tables") or []).reshape(-1, 3)
    keep += [shapely.Point(q[:2]).buffer(1.8) for q in t]
    return shapely.union_all(keep) if len(keep) > 1 else None


def clashes(fairs: list[dict], ground) -> list[str]:
    """Markets that stand where this crowd would: it is not held while they are."""
    out = []
    for f in fairs:
        took = stalls_of(f)
        if took is not None and took.intersects(ground):
            out.append(f["id"])
    return sorted(set(out))


def _streets(names, edge_names, edge_geoms, norm, near=None) -> list[np.ndarray]:
    """Merged lines of the streets, cut to the ground `near`."""
    want = {norm(n) for n in names}
    own = [g for n, g in zip(edge_names, edge_geoms, strict=True) if n and norm(n) in want and g is not None]
    if not own:
        return []
    line = shapely.line_merge(shapely.union_all(own))
    if near is not None:
        line = shapely.intersection(line, near)
    parts = [q for q in shapely.get_parts(line) if q.geom_type == "LineString" and q.length > 4]
    return [shapely.get_coordinates(shapely.simplify(q, 1.0)) for q in parts]


def place(g: Ground, rec: dict, fairs: list[dict], names, geoms, norm) -> tuple[dict | None, dict]:
    """One protest: the crowd before its speaker, the police round it, the street shut."""
    x, z = _at(rec["location"])
    want = drawn(rec)
    p = Place(g, x, z, set(rec["closes"]), reach=70 + 2.2 * np.sqrt(want))
    stage, people = p.crowd(want, big=want >= 420)
    if stage is None or len(people) < 25:
        return None, {"left_out": f"room for {len(people)}"}
    mid = people.mean(axis=0)
    ground = shapely.convex_hull(shapely.multipoints(people)).buffer(4.0)
    lines = _streets(rec["closes"], names, geoms, norm, ground.buffer(SHUT_BEYOND_M))
    taken = [shapely.buffer(shapely.multipoints(people), 1.1)]
    vans = [p.box(5.6, 2.4, (mid[0], mid[1]), (6, 80), taken) for _ in range(1 + (want > 300))]
    out = {
        "id": rec["id"],
        "kind": "protest",
        "pool": "protest",
        "name": rec["name"],
        "note": rec["why_here"],
        "x": round(float(mid[0]), 1),
        "z": round(float(mid[1]), 1),
        "lines": [_flat(q) for q in lines],
        "hours": 3.0,
        "people": rec["crowd_typical"],
        "stage": stage,
        "stand": _flat(people),
        "police": p.rim(people, max(3, len(people) // PER_POLICE)),
        "vans": [v for v in vans if v],
        "gates": gates(lines),
        "clash": clashes(fairs, ground),
    }
    far = np.hypot(*(people - np.array(stage[:2])).T).max()
    note = {k: len(out[k]) for k in ("police", "vans", "gates", "clash")}
    note |= {"people": len(people), "of": want, "deep_m": round(float(far)), "stage": stage}
    note["from_point_m"] = round(float(np.hypot(mid[0] - x, mid[1] - z)))
    return out, note


def _unhooked(xz: np.ndarray, level: np.ndarray, half: np.ndarray):
    """Small loops of the line (a zigzag of paths at a junction, up to HOOK_M) cut off at the crossing."""
    most = int(HOOK_M / cs.STEP_M)
    i = 0
    while i < len(xz) - 4:
        a = shapely.LineString(xz[i : i + 2])
        for j in range(min(len(xz) - 2, i + most), i + 2, -1):
            if a.intersects(shapely.LineString(xz[j : j + 2])):
                keep = np.r_[0 : i + 1, j + 1 : len(xz)]
                xz, level, half = xz[keep], level[keep], half[keep]
                break
        i += 1
    return xz, level, half


def _before_itself(xz: np.ndarray, level: np.ndarray) -> int:
    """How many points a way keeps: it ends before it would cross or touch itself."""
    s = np.arange(len(xz)) * cs.STEP_M
    for i in range(len(xz)):
        old = (s < s[i] - 60) & (level == level[i])
        if old.any() and np.hypot(*(xz[old] - xz[i]).T).min() < TOUCH_M:
            return max(2, i - 2)
    return len(xz)


def walk(ways: cs.Ways, houses, heights, rec: dict, norm) -> tuple[dict | None, dict]:
    """The way of a march or parade from its beginning to its end."""
    order = [norm(n) for n in rec["streets"]]
    a, b = _at(rec["from"]), _at(rec["to"])
    route, missing = cs.find(ways, order[1:-1], set(order), a, end=b)
    if not route:
        return None, {"left_out": "no way", "unreached": missing}
    xz, level, half = cs.points(ways, cs.without_loops(ways, cs.without_spurs(route)), houses)
    xz, level, half = _unhooked(xz, level, half)
    keep = _before_itself(xz, level)
    xz, level, half = xz[:keep], level[:keep], half[:keep]
    y = np.full(len(xz), np.nan)
    runs = []
    cut = np.flatnonzero(np.diff(level)) + 1
    for i, j in zip([0, *cut], [*cut, len(level)], strict=True):
        runs.append([int(level[i]), int(i), int(j)])
        if level[i] != cs.GROUND:
            y[i:j] = heights(xz[i:j], int(level[i]))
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
    s = np.arange(len(xz)) * cs.STEP_M
    d = np.hypot(*(xz[:, None, :] - xz[None, :, :]).transpose(2, 0, 1))
    apart = np.abs(s[:, None] - s[None, :]) > 45
    same = level[:, None] == level[None, :]
    close = float(np.where(apart & same, d, np.inf).min())
    inside = houses.distance(shapely.linestrings(np.stack([xz[:-1], xz[1:]], axis=1)))
    note = {
        "km": round(len(xz) * cs.STEP_M / 1000, 2),
        "unreached": missing,
        "crossings": cs.crossings(xz, level),
        "nearest_itself_m": round(close, 1),
        "in_houses": [_flat(xz[i]) for i in np.flatnonzero((inside <= 0) & (level[:-1] != cs.TUNNEL))],
        "ends_off_m": [round(float(np.hypot(*(xz[k] - np.array(q)))), 1) for k, q in ((0, a), (-1, b))],
        "narrowest_m": round(float(half.min()), 1),
    }
    return {"course": row, "runs": runs}, note


def march(ways, houses, heights, rec: dict, fairs: list[dict], norm) -> tuple[dict | None, dict]:
    track, note = walk(ways, houses, heights, rec, norm)
    if track is None or len(track["course"]) < 8:  # (hardly any of it lies in a small area)
        return None, note
    c = np.array(track["course"], dtype=object).reshape(-1, 4)[:, :2].astype(float)
    typical = rec.get("people_typical") or rec["people"]
    real = "people_typical" in rec
    n = int(min(MARCH_MAX, typical if typical < 200 or not real else 200 + 0.12 * (typical - 200)))
    out = {
        "id": rec["id"],
        "kind": "march" if real else "parade",
        "name": rec["name"],
        "x": round(float(c[0][0]), 1),
        "z": round(float(c[0][1]), 1),
        "lines": [],
        "hours": round(len(c) * cs.STEP_M / 1.25 / 3600 + 0.3, 2),
        "people": typical,
        "walkers": n,
        **track,
        "clash": clashes(fairs, shapely.LineString(c).buffer(2.2)),
    }
    if real:
        out["pool"] = "protest"
    return out, note | {"walkers": n, "clash": out["clash"]}


def street_event(g: Ground, rec: dict, fairs: list[dict], ways, houses, heights, names, geoms, norm):
    """A yearly event of street_events.yaml: a parade or a crowd that stands about."""
    if rec["kind"] == "parade":
        out, note = march(ways, houses, heights, rec, fairs, norm)
    else:
        x, z = _at(rec["at"])
        near = [f for f in fairs if np.hypot(f["x"] - x, f["z"] - z) < 260 and _same_days(f, rec["when"])]
        took = [q for q in (stalls_of(f) for f in near) if q is not None]
        p = Place(g, x, z, set(rec["closes"]), reach=150, taken=shapely.union_all(took) if took else None)
        people = p.loose(rec["people"], spread=1.35 if rec["people"] > 400 else 6.0)
        if len(people) < 25:
            return None, {"left_out": f"room for {len(people)}"}
        ground = shapely.convex_hull(shapely.multipoints(people)).buffer(3.0)
        lines = _streets(rec["closes"], names, geoms, norm, ground.buffer(SHUT_BEYOND_M))
        out = {
            "id": rec["id"],
            "kind": "gathering",
            "name": rec["name"],
            "x": round(x, 1),
            "z": round(z, 1),
            "lines": [_flat(q) for q in lines],
            "hours": 3.0,
            "people": len(people),
            "stand": _flat(people),
            "gates": gates(lines),
        }
        reach = np.hypot(people[:, 0] - x, people[:, 1] - z).max()
        note = {
            "people": len(people),
            "of": rec["people"],
            "reach_m": round(float(reach)),
            "gates": len(out["gates"]),
        }
        note["beside"] = [f["id"] for f in near]
    if out is not None:
        out |= {
            "theme": rec["theme"],
            "note": rec["summary"],
            "when": {k: v for k, v in rec["when"].items() if k in SCHEDULE},
        }
        out.pop("clash", None)  # (its day is its day: markets were left room, or there are none)
    return out, note


def _same_days(f: dict, when: dict) -> bool:
    """Whether a market is there on the day of the event (both by date; what moves is left out)."""
    if "from" not in f or "from" not in when:
        return False
    a, b, d = f["from"], f["to"], when["from"]
    return a <= d <= b if a <= b else d >= a or d <= b


def rows(
    g: Ground, fairs: list[dict], names, geoms, ways, houses, heights, norm, films=False
) -> tuple[list[dict], dict]:
    out, counts = [], {}
    for rec in [] if films else load_curated("protests"):
        if rec["kind"] == "place":
            row, note = place(g, rec, fairs, names, geoms, norm)
        else:
            row, note = march(ways, houses, heights, rec, fairs, norm)
        counts[rec["id"]] = note
        if row:
            out.append(row)
    for rec in [] if films else load_curated("street_events"):
        row, note = street_event(g, rec, fairs, ways, houses, heights, names, geoms, norm)
        counts[rec["id"]] = note
        if row:
            out.append(row)
    more, note = film_sets.rows(g, fairs, names, geoms, ways, houses, heights, norm)
    return out + more, counts | note


def report(ctx, out=None, films=False, survey=None) -> int:
    """`pp.py gatherings`: every gathering and its numbers, without packing the area."""
    from ..io import read_layer
    from . import boats, fairs, sim_events

    g = fairs.load(ctx)
    if survey:
        from . import film_places as fp
        from .film_scripts import FRAMES

        for k, f in FRAMES.items():
            if any(q in k for q in survey.split(",")):
                at, found = fp.frame(g, *f)
                print(k, [round(v, 2) for v in at], found, *fp.survey(g, at), sep="\n")
        return 0
    ways, houses = sim_events.load_ways(ctx)
    r = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "edges")
    names = r["name"].fillna("").astype(str).tolist()
    packed = ctx.paths.build("14_pack") / "out" / "fairs.json"
    berths = packed.with_name("boats.json")
    g.berths = boats.berths(berths.read_bytes()) if berths.exists() else []
    held = json.loads(packed.read_bytes())["fairs"] if packed.exists() else []
    flat = lambda xz, _: np.zeros(len(xz))  # noqa: E731
    found, counts = rows(
        g, held, names, fairs._scene(r.geometry.to_numpy()), ways, houses, flat, sim_events._norm, films
    )
    for k, v in counts.items():
        print(f"{k}: {v}")
    # (how high a bridge is only the whole pack knows: from the last one)
    last = packed.with_name("city_events.json")
    decks = [e for e in json.loads(last.read_bytes())["events"] if e.get("deck")] if last.exists() else []
    for row in found:
        if row.get("deck") and decks:
            row["y"] = min(decks, key=lambda e: np.hypot(e["x"] - row["x"], e["z"] - row["z"]))["y"]
    data = json.dumps(found, ensure_ascii=False, separators=(",", ":")).encode()
    print(f"{len(held)} markets; {len(found)} gatherings, {len(data) / 1e3:.0f} kB")
    if out:
        out.write_bytes(data)
    return 0
