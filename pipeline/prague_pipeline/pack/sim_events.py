"""city_events.json (M6 Part 6): the streets a city event closes and where its crowd gathers, from
data/curated/events_calendar.yaml matched by name to the simulation network's edges (06_roads names).

The Prague Marathon closes its Praha 1 route list (the venue named "Praha 1 route: ..."); a
demonstration fills Václavské náměstí. Each street becomes merged polylines in scene metres, in
the network's edge order (the worker closes a band along each: web/src/sim/events/city-events.ts).
Format: docs/schemas.md ("Simulation globals").
"""

from __future__ import annotations

import json
import re

import numpy as np
import shapely

from ..era.build import load_curated
from .frame import wgs84_to_scene

VERSION = 1
# People drawn at the venue and along the route: a token crowd (the real one is thousands).
PEOPLE = {"marathon": 30, "demonstration": 40}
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


def _value(v, fallback: float) -> float:
    if isinstance(v, dict):
        v = v.get("value")
    return float(v) if isinstance(v, (int, float)) else fallback


def _lines(
    names: list[str], edge_names: list[str], edge_geoms: np.ndarray
) -> tuple[list[list[float]], list[str]]:
    """Merged scene polylines of the edges named in `names`; and the names that matched no edge."""
    want = {_norm(n) for n in names}
    found: set[str] = set()
    out: list[list[float]] = []
    by_name: dict[str, list] = {}
    for i, n in enumerate(edge_names):
        key = _norm(n) if n else ""
        if key in want and edge_geoms[i] is not None:
            by_name.setdefault(key, []).append(edge_geoms[i])
            found.add(key)
    for key in sorted(by_name):
        merged = shapely.line_merge(shapely.multilinestrings(by_name[key]))
        parts = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
        for g in parts:
            g = shapely.simplify(g, 1.0)
            xy = np.asarray(g.coords)[:, :2]
            out.append([round(float(v), 1) for v in xy.reshape(-1)])
    missing = [n for n in names if _norm(n) not in found]
    return out, missing


def build_json(events: list[dict], edge_names: list[str], edge_geoms: np.ndarray) -> tuple[bytes, dict]:
    out = []
    counts: dict = {}
    for rec in events:
        rid = rec.get("id")
        if rid == "event-prague-marathon":
            kind = "marathon"
            names = _route_names(rec)
            hours = MARATHON_HOURS
        elif rid == "event-demonstrations-central-prague":
            kind = "demonstration"
            names = ["Václavské náměstí"]
            hours = _value((rec.get("effects") or {}).get("duration_h"), 3.0)
        else:
            continue
        loc = rec.get("location") or {}
        x, z = wgs84_to_scene(float(loc["lon"]), float(loc["lat"]))
        lines, missing = _lines(names, edge_names, edge_geoms)
        name = rec.get("name") or {}
        out.append(
            {
                "id": rid,
                "kind": kind,
                "name": {"cs": name.get("cs", ""), "en": name.get("en", "")},
                "x": round(float(x), 1),
                "z": round(float(z), 1),
                "lines": lines,
                "hours": hours,
                "people": PEOPLE[kind],
            }
        )
        counts[kind] = {"lines": len(lines), "missing": missing}
    data = json.dumps({"version": VERSION, "events": out}, ensure_ascii=False, separators=(",", ":"))
    return data.encode("utf-8"), counts


def build(edge_names: list[str], edge_geoms: np.ndarray) -> tuple[bytes, dict]:
    return build_json(load_curated("events_calendar"), edge_names, edge_geoms)
