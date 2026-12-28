"""Film sets of city_events.json (M9 part 13 B and C): the invented agent chase, sets of real productions.

data/curated/film_sets.*.yaml has what was shot where and by whom. Here each place gets a set scaled to its
free ground (gather_ground.py): the scene in the middle, cameras and lamps round it, the producers' tent,
make-up, lorries and barriers at the edge, people who look on behind them. How a set looks (`theme`) is drawn
by web render/street. The chase drives a closed loop of streets once: its line is here, how fast and how far
sideways is worked out by the simulation (web sim/events/chase.ts).
"""

from __future__ import annotations

import re
from functools import cache
from itertools import groupby

import numpy as np
import shapely

from ..era.build import load_curated
from . import cordon
from . import course as cs
from . import film_layout as fl
from .film_places import frame
from .film_scripts import FRAMES, JOBS, SCENES
from .frame import wgs84_to_scene
from .gather_ground import Place, gates

# Which places of a production are played (film_scripts.py has their scenes), and the streets shut for it.
SETS = {
    "film-mission-impossible-1996": (
        "fog",
        {
            "kampa-stairs": [],
            "na-kampe": [],
            "liechtenstein-palace": [],
            "kampa-gate": [],
            "charles-bridge": ["Karlův most"],
            "old-town-square": [],
        },
    ),
    "film-casino-royale-2006": (
        "gala",
        {"danube-house": [], "ministry-of-transport": [], "strahov-monastery": [], "national-museum": []},
    ),
    "film-the-bourne-identity-2002": (
        "cold",
        {
            "kampa-park": [],
            "17-listopadu": ["17. listopadu"],
            "petschek-palace": ["Politických vězňů"],
            "panska-7": ["Panská"],
            "v-cipu": ["V Cípu"],
        },
    ),
    "film-xxx-2002": ("stunt", {"radnicke-schody": [], "charles-bridge": ["Karlův most"]}),
    "film-ballerina-2025": ("duel", {"rasinovo-naplavka": [], "nova-scena": [], "divadelni": ["Divadelní"]}),
    "film-blade-runner-2099": ("neon", {"nova-scena": [], "hradcanska-metro": []}),
}
# Things of a set: length along its direction, depth (m); how far from the scene they stand (fewest, most m).
SIZE = {
    "camera": (1.6, 1.4),
    "lamp": (1.6, 1.6),
    "tent": (3.4, 3.4),
    "makeup": (2.4, 1.8),
    "table": (2.6, 1.4),
    "truck": (8.4, 2.6),
    "van": (5.6, 2.3),
    "crane": (3.2, 2.2),
    "rail": (6.0, 1.2),
    "car": (4.8, 2.0),
    "bench": (1.9, 0.8),
    "ramp": (4.4, 2.4),
    "stall": (2.8, 2.4),
    "sign": (1.0, 0.6),
    "carpet": (7.0, 2.2),
    "generator": (2.4, 1.4),
    "bike": (2.1, 0.8),
    "mat": (2.6, 2.0),
}
# (the crew keeps in the background: its lorries stand far off)
EQUIPMENT = [
    ("lamp", 2, 6.5, 15.0),
    ("tent", 1, 9.0, 26.0),
    ("makeup", 1, 12.0, 30.0),
    ("table", 1, 13.0, 32.0),
    ("generator", 1, 18.0, 45.0),
    ("van", 1, 20.0, 60.0),
    ("truck", 1, 24.0, 75.0),
]
# The crew's things stand no farther outside the barriers than this (m).
BEYOND_M = 5.0
# A place with a better score than this is taken at once.
SEEN_WELL = -1.0
WOMAN_JOB = re.compile(r"(nt|ř|er|kt|or)ka\b")
CHASE_ORDER = ["Dvořákovo nábřeží", "17. listopadu", "Široká", "Dušní"]
CHASE_AT = {"lat": 50.09155, "lon": 14.41716}
NOT_A_ROAD = 60.0


def _at(p: dict) -> tuple[float, float]:
    x, z = wgs84_to_scene(float(p["lon"]), float(p["lat"]))
    return float(x), float(z)


def _person(p: Place, x: float, z: float, look: tuple[float, float], role: int, taken: list) -> list | None:
    """Someone near (x, z), looking at `look`, on free ground."""
    g = p.grid
    o = np.argsort(np.hypot(g[:, 0] - x, g[:, 1] - z))[:40]
    for q in g[o]:
        dot = shapely.Point(q)
        if any(t.distance(dot) < 0.35 for t in taken):
            continue
        taken.append(dot.buffer(0.35))
        h = float(np.arctan2(look[1] - q[1], look[0] - q[0]))
        return [round(float(q[0]), 1), round(float(q[1]), 1), round(h, 2), role]
    return None


def cards_of(rec: dict, scenes: dict) -> list[dict]:
    """The cast and the crew, and who else is known from these very days."""
    cast = [{"name": q["name"], "role": q["role"]} for q in rec["cast"]]
    crew = [{"name": q["name"], "job": q["job"]} for q in rec["crew"]]
    seen = {q["name"] for q in cast + crew}
    for q in scenes.get("people_here", []):
        name, job = q["name"].split(" (")[0], q.get("job")
        if name in seen:
            continue
        if q.get("role") or (isinstance(job, str) and job.startswith("cast: ")):
            cast.append({"name": name, "role": q.get("role") or job[6:]})
        elif isinstance(job, dict):
            crew.append({"name": name, "job": job})
        elif job in JOBS:
            crew.append({"name": name, "job": {"en": job, "cs": JOBS[job]}})
    return [q | _woman(q) for q in cast + crew]


@cache
def _people() -> tuple[frozenset[str], frozenset[str]]:
    recs = load_curated("film_people")
    return tuple(frozenset(n for r in recs for n in r[k]) for k in ("women", "men"))


def _woman(q: dict) -> dict:
    """Whether the figure is a woman, where it is known (the Czech credit may say so too: "producentka")."""
    women, men = _people()
    if q["name"] in women or WOMAN_JOB.search(q.get("job", {}).get("cs", "")):
        return {"woman": 1}
    return {"woman": 0} if q["name"] in men else {}


def one(
    g, rec: dict, spot: dict, theme: str, shut: list[str], notes: dict, lines_of, ways: cs.Ways
) -> tuple[dict | None, dict]:
    x, z = _at(spot)
    s = SCENES[f"{rec['id']}@{spot['id']}"]
    p, scene, tried = None, None, []
    # (the free ground the point is on, or another piece close by where one sees it better)
    here, found = None, {}
    if (f := FRAMES.get(f"{rec['id']}@{spot['id']}")) is not None:
        here, found = frame(g, *f)
        p = Place(g, here[0] + 4 * np.cos(here[2]), here[1] + 4 * np.sin(here[2]), set(shut), reach=95)
        scene = fl.lay(p, here[:2], s, here)
    for r, k in [] if here else [(0, 0), *((r, k) for r in (30, 55) for k in range(8))]:
        q = (x + r * np.cos(k * np.pi / 4), z + r * np.sin(k * np.pi / 4))
        if any(t.free.contains(shapely.Point(q)) for t in tried):
            continue
        t = Place(g, *q, set(shut), reach=95)
        tried.append(t)
        other = fl.lay(t, (x, z), s) if len(t.grid) >= 40 else None
        if other and (scene is None or other["score"] > scene["score"]):
            p, scene = t, other
        if scene and scene["score"] > SEEN_WELL:
            break
    if scene is None:
        return None, {"left_out": "no room", "m2": round(sum(t.free.area for t in tried))}
    # (the middle of what one looks at: between the large thing and the camera)
    mid = tuple(
        np.round(np.mean([shapely.get_coordinates(b.centroid)[0] for b in scene["taken"]], axis=0), 1)
    )
    things = scene["things"]
    main = next(t for t in things if t[0] == "camera")
    taken = scene["taken"]
    view = shapely.LineString([main[1:3], mid]).buffer(1.6)
    solid = [*taken, *scene["ways"], view]
    # nothing of the crew's own in the picture, for the film camera and for one who looks from behind it
    h = scene["at"][2]
    u, v = np.array([np.cos(h), np.sin(h)]), np.array([-np.sin(h), np.cos(h)])
    o = np.array(scene["at"][:2])
    picture = shapely.Polygon([o - v * 7, o + v * 7, o + u * 34 + v * 15, o + u * 34 - v * 15])
    if v0 := scene["view"]:
        # (what one sees from the place to look from)
        e, w = np.array(v0[:2]), np.array(v0[3:5]) - v0[:2]
        w, n0 = w / np.hypot(*w), np.array([-w[1], w[0]]) / np.hypot(*w)
        picture = shapely.Polygon([e - w - n0, e - w + n0, e + w * 30 + n0 * 20, e + w * 30 - n0 * 20])
        # (nobody right before one's eyes, nor in the middle further on)
        solid.append(shapely.Polygon([e - w - n0, e - w + n0, e + w * 7 + n0 * 5.5, e + w * 7 - n0 * 5.5]))
        solid.append(shapely.Polygon([e, e + w * 14 + n0 * 4, e + w * 14 - n0 * 4]))
    seen = shapely.union_all(solid[-2:]) if v0 else None
    aside = [*solid, picture]
    for kind, n, near, far in EQUIPMENT:
        for _ in range(n):
            facing = "to" if kind in ("lamp", "tent") else None
            b = p.box(*SIZE[kind], mid, (near, far), aside, facing)
            if b:
                things.append([kind, *b])
                taken.append(aside[-1])
                solid.append(aside[-1])
    cards = cards_of(rec, notes)
    who = {c.get("role"): k for k, c in enumerate(cards) if c.get("role")}
    acts = [
        {"card": who.get(q["role"], -1), "look": q["look"], "steps": q["steps"]}
        | ({"gone": 1} if q["gone"] else {})
        | {k: q[k] for k in ("items", "inside", "then") if q.get(k)}
        for q in scene["acts"]
    ]
    lost = [q["role"] for q in scene["acts"] if q["role"] and q["role"] not in who]
    assert not lost, (rec["id"], spot["id"], lost)
    # the director beside the camera, with a clear way to the actors
    first = next(k for k, c in enumerate(cards) if c.get("job", {}).get("en", "").startswith("director"))
    director = fl.talk(p, scene, main, taken, seen)
    dots = list(solid)
    if director:
        director["card"] = first
        dots += [shapely.LineString([director["at"], director["to"]]).buffer(0.45)]
    # the crew at their things
    folk = []
    where = {k: [t for t in things if t[0] == k] for k in ("camera", "tent", "makeup", "lamp")}
    for j, q in enumerate(cards):
        job = q.get("job", {}).get("en")
        if not job or j == first or "company" in job or "service" in job:
            continue
        want = "camera" if "photo" in job or "camera" in job else "makeup" if "costume" in job else "tent"
        t = (where[want] or where["tent"] or where["camera"])[0]
        folk.append(_person(p, t[1], t[2], mid, j, dots))
    for t in things:
        for _ in range({"camera": 1, "crane": 1, "makeup": 1, "table": 2, "truck": 1, "van": 1}.get(t[0], 0)):
            folk.append(_person(p, t[1], t[2], mid, -1, dots))
    folk = [f for f in folk if f]
    about = fl.walks(p, mid, dots, 9, len(things))
    core = shapely.union_all([*taken, *scene["ways"], *[shapely.LineString([w[:2], w[2:]]) for w in about]])
    ground = core.convex_hull.buffer(2.0)
    # (all of it closed: what the camera sees of the street too, and a guard at every way in)
    closed = cordon.ring(g, ground, main, mid, p.shut_deck)
    ways_in = cordon.ways_in(g, ways, closed, p.deck is not None)
    # (where a house or the water cuts the ring short, what the crew left beyond it is not there)
    near = [closed.distance(shapely.Point(t[1:3])) <= BEYOND_M or t[0] == "safeboat" for t in things]
    things = [t for t, ok in zip(things, near, strict=True) if ok]
    folk = [f for f in folk if closed.distance(shapely.Point(f[:2])) <= BEYOND_M]
    edge = _ring(p, closed)
    rows_in = shapely.union_all([_row(q) for q in ways_in]) if ways_in else shapely.Point()
    edge = [q for q in edge if rows_in.distance(shapely.Point(q[:2])) > 1.3]
    look = _outside(g, p, closed, ways_in)
    d = shapely.distance(closed, shapely.points(look)) if len(look) else np.empty(0)
    fans = look[(d < 4.8) & (np.random.default_rng(5).random(len(d)) < 0.4)][:90]
    # (a bridge for people on foot has no traffic to shut out)
    lines = lines_of(shut, ground.buffer(25.0)) if shut and p.deck is None else []
    told = next((q for q in notes.get("scenes", []) if _id(q["place"]) == spot["id"]), {})
    out = {
        "id": f"{rec['id']}@{spot['id']}",
        "kind": "film",
        "pool": "film",
        "theme": theme,
        "name": rec["name"],
        "place": spot["name"],
        "year": rec["year"],
        "note": spot.get("shot"),
        "stands_for": told.get("stands_for") or spot.get("stands_for"),
        "cards": cards,
        "x": float(mid[0]),
        "z": float(mid[1]),
        "deck": bool(p.deck is not None),
        "lines": lines,
        "gates": gates([np.array(q).reshape(-1, 2) for q in lines]) if lines else [],
        "hours": 4.0,
        "people": len(folk) + len(acts) + len(about) + 1,
        "folk": folk,
        "things": things,
        "fence": edge,
        "cordon": [round(float(v), 1) for v in shapely.get_coordinates(closed)[:-1].reshape(-1)],
        "ways_in": ways_in,
        "floor": cordon.floor(g, closed),
        "rails": cordon.shuts(g, ways, closed)["rail_m"] > 0,
        "stand": [round(float(v), 1) for v in fans.reshape(-1)],
        "ground": [round(float(v), 1) for v in shapely.get_coordinates(ground.simplify(1.0)).reshape(-1)],
        "scene": {
            "key": s["key"],
            "title": told.get("title"),
            "beats": told.get("beats", []),
            "facts": [f for f in told.get("crew_facts") or [] if isinstance(f, dict)],
            "inside": bool(s.get("inside")),
            "at": [round(v, 2) for v in scene["at"]],
            "len": s["len"],
            "acts": acts,
            "movers": scene["movers"],
            "cues": scene["cues"],
            "swaps": scene["swaps"],
            # (only where there are any)
            **{k: scene[k] for k in ("fights", "shots", "stairs", "rails") if scene[k]},
            "director": director,
            "camera": main[1:4],
            "lights": scene["lights"],
            "view": scene["view"],
            "walks": about,
        },
    }
    if s.get("needs"):
        old = {"fog-night": {"night": 1, "weather": "fog"}, "snow": {"weather": "snow", "season": "winter"}}
        out["needs"] = old[s["needs"]] if isinstance(s["needs"], str) else s["needs"]
    note = {
        "m_from_point": round(float(np.hypot(scene["at"][0] - x, scene["at"][1] - z))),
        "score": scene["score"],
        "left_out": scene["left"],
        "things": len(things),
        "folk": len(folk),
        "walks": len(about),
        "shut": len(lines),
        "director": bool(director and director["at"] != director["to"]),
        "onlookers": len(fans),
        "fence": len(edge),
        "ways_in": len(ways_in),
        **cordon.shuts(g, ways, closed),
        "misfits": scene["misfits"],
        "hung": scene["hung"],
        **found,
    }
    return out, note


def _id(place) -> str | None:
    return place["id"] if isinstance(place, dict) else place


def _row(q: list) -> shapely.LineString:
    """The row of barriers at a way in."""
    u = np.array([np.cos(q[2]), np.sin(q[2])]) * q[3]
    return shapely.LineString([np.array(q[:2]) - u, np.array(q[:2]) + u])


def _apart(s: np.ndarray, far: float) -> np.ndarray:
    """Those of the points, in their order, that are more than `far` from everyone taken before
    (nobody in somebody else). By cells: against all of them it took minutes where a set has many places."""
    cells: dict[tuple[int, int], list] = {}
    taken = []
    for q in s:
        i, j = int(q[0] // far), int(q[1] // far)
        near = (o for a in (-1, 0, 1) for b in (-1, 0, 1) for o in cells.get((i + a, j + b), ()))
        if all(np.hypot(o[0] - q[0], o[1] - q[1]) > far for o in near):
            taken.append(q)
            cells.setdefault((i, j), []).append(q)
    return np.array(taken).reshape(-1, 2)


def _outside(g, p: Place, closed, ways_in: list) -> np.ndarray:
    """Places to look on from: outside the barriers, on free ground and in the streets beyond."""
    out = [p.grid]
    for q in ways_in:
        # (the street goes on behind the row: people stand there, a little uneven)
        a = np.arange(-q[3] + 0.6, q[3] - 0.5, 0.8)
        n = np.array([-np.sin(q[2]), np.cos(q[2])])
        if closed.contains(shapely.Point(np.array(q[:2]) + n * 1.5)):
            n = -n
        u = np.array([np.cos(q[2]), np.sin(q[2])])
        for back in (0.9, 1.8):
            out.append(np.array(q[:2]) + a[:, None] * u + n * back + (back - 0.9) * 0.4 * u)
    s = np.vstack(out)
    s = s[~shapely.contains_xy(closed.buffer(0.7), s[:, 0], s[:, 1])]
    dots = shapely.points(s)
    keep = np.ones(len(s), bool)
    for tree, far in ((g.t_house, 0.4), (g.t_tree, 0.6), (g.t_water, 0.6)):
        keep[tree.query(dots, predicate="dwithin", distance=far)[0]] = False
    return _apart(s[keep], 0.55)


def _ring(p: Place, ground) -> list:
    """Barriers along the edge of the set, where there is ground for them."""
    ring = shapely.get_exterior_ring(ground)
    free = p.free.buffer(-0.1)
    out = []
    for s in np.arange(1.1, ring.length, 2.25):
        a, b = (np.array(ring.interpolate(s + d).coords[0]) for d in (-1.1, 1.1))
        if free.contains(shapely.LineString([a, b])):
            m, v = (a + b) / 2, b - a
            out.append(
                [round(float(m[0]), 1), round(float(m[1]), 1), round(float(np.arctan2(v[1], v[0])), 2)]
            )
    return out


def _loop(ways: cs.Ways, order: list[str], at: tuple[float, float]) -> tuple[list[int], list[str]]:
    """Round the block for cars: from the first street of `order` along each next one and back."""
    import igraph

    g = igraph.Graph(n=len(ways.p), edges=np.column_stack([ways.a, ways.b]).tolist())
    own = ways.car & np.isin(ways.names, order)
    cost = ways.len * np.where(ways.car, 1.0, NOT_A_ROAD) * np.where(own, 0.3, 1.0)
    ends = [np.unique(np.r_[ways.a[own & (ways.names == n)], ways.b[own & (ways.names == n)]]) for n in order]
    missing = [n for n, e in zip(order, ends, strict=True) if not len(e)]
    if missing:
        return [], missing
    stops = [int(ends[0][np.argmin(np.hypot(*(ways.p[ends[0]] - np.array(at)).T))])]
    for a, b in zip(ends, [*ends[1:], ends[0]], strict=True):
        # where one street meets the next (or comes nearest to it)
        d = np.hypot(*(ways.p[a][:, None] - ways.p[b][None, :]).transpose(2, 0, 1))
        stops.append(int(a[np.unravel_index(np.argmin(d), d.shape)[0]]))
    route: list[int] = []
    for i, j in zip(stops, [*stops[1:], stops[0]], strict=True):
        n = i
        for e in g.get_shortest_paths(i, j, weights=cost.tolist(), output="epath")[0]:
            out = ways.a[e] == n
            route.append(e + 1 if out else -(e + 1))
            n = int(ways.b[e] if out else ways.a[e])
    return route, []


AGENT = {
    "key": "agent",
    "title": {"cs": "Honička kolem Josefova", "en": "The chase round Josefov"},
    "beats": [
        {
            "en": "The agent's car leaves the embankment with three black cars behind it.",
            "cs": "Agentův vůz vyjíždí z nábřeží a za ním tři černá auta.",
        },
        {
            "en": "A rocket from its tail blows up the first one.",
            "cs": "Raketa ze zádi vyhodí první z nich do vzduchu.",
        },
        {
            "en": "A wall of smoke: the second one hits the kerb blind.",
            "cs": "Kouřová clona: druhé auto naslepo narazí do obrubníku.",
        },
        {
            "en": "Oil on the road: the third one spins and burns.",
            "cs": "Olej na vozovce: třetí se roztočí a vzplane.",
        },
    ],
    "facts": [],
}


def chase(ways: cs.Ways, houses, norm, g, names, geoms) -> tuple[dict | None, dict]:
    """The loop of the agent chase: streets for cars only, back to where it began."""
    order = [norm(n) for n in CHASE_ORDER]
    route, missing = _loop(ways, order, _at(CHASE_AT))
    if not route:
        return None, {"left_out": "no way", "unreached": missing}
    xz, level, half = cs.points(ways, cs.without_spurs(route), houses)
    used = [n for n, _ in groupby(ways.names[abs(e) - 1] for e in route)]
    flat = [round(float(v), 1) for p, h in zip(xz, half, strict=True) for v in (*p, h)]
    d = np.hypot(*(xz[:, None, :] - xz[None, :, :]).transpose(2, 0, 1))
    k = np.arange(len(xz))
    s = np.abs(k[:, None] - k[None, :]) * cs.STEP_M
    apart = (s > 60) & (s < len(xz) * cs.STEP_M - 90)
    x, z = float(xz[0][0]), float(xz[0][1])
    out = {
        "id": "film-agent-chase",
        "kind": "chase",
        "pool": "chase",
        # (the one film that is invented: its own title, no year, no names)
        "name": {"cs": "Protokol Astroláb", "en": "The Astrolabe Protocol"},
        "place": {"cs": "ulice Starého Města a Josefova", "en": "streets of the Old Town and Josefov"},
        "scene": AGENT,
        "x": round(x, 1),
        "z": round(z, 1),
        "lines": [[round(float(v), 1) for v in xz.reshape(-1)]],
        "track": flat,
        "hours": 3.0,
        "people": 60,
    }
    p = Place(g, x, z, set(), reach=110)
    taken: list = [shapely.LineString(xz).buffer(5.0)]
    things = []
    for kind, n, near, far in [("camera", 3, 5.0, 60.0), *EQUIPMENT]:
        for _ in range(n):
            facing = "to" if kind in ("camera", "lamp", "tent") else None
            b = p.box(*SIZE[kind], (x, z), (near, far), taken, facing) if len(p.grid) else None
            if b:
                things.append([kind, *b])
    folk = [_person(p, t[1], t[2], (x, z), -1, taken) for t in things for _ in range(2)] if things else []
    out |= {"things": things, "folk": [f for f in folk if f]}
    note = {
        "km": round(len(xz) * cs.STEP_M / 1000, 2),
        "streets": used,
        "unreached": missing,
        "nearest_itself_m": round(float(np.where(apart, d, np.inf).min()), 1),
        "way": " ".join(f"{q[0]:.0f},{q[1]:.0f}" for q in xz[::3]),
        "closes_m": round(float(np.hypot(*(xz[-1] - xz[0]))), 1),
        "narrowest_m": round(float(half.min()), 1),
        "levels": sorted({int(v) for v in level}),
        "things": len(things),
        "folk": len(out["folk"]),
    }
    return out, note


# The run along the river of the stunt film: at Výtoň, where a still shows the open car on the tram rails.
# How far they drove there no source says (film_scenes.D.yaml). It ends well before the Palacký Bridge.
ROAD = "Rašínovo nábřeží"
ROAD_FROM = {"lat": 50.06745, "lon": 14.41535}
ROAD_TO = {"lat": 50.0709, "lon": 14.41445}
PASS_M = 5.0  # the middle of the boat from the hull of a moored one


def river(ways: cs.Ways, houses, norm, g, rec: dict, notes: dict) -> tuple[dict | None, dict]:
    """The car that races the boat: an open line along the embankment, and where the water is beside it."""
    import igraph

    a, b = _at(ROAD_FROM), _at(ROAD_TO)
    low = (ways.names == norm(ROAD)) & ways.car & (ways.level != cs.TUNNEL)
    if not low.any():
        return None, {"left_out": "no street"}
    graph = igraph.Graph(n=len(ways.p), edges=np.column_stack([ways.a, ways.b])[low].tolist())
    edges = np.flatnonzero(low)
    used = np.unique(np.r_[ways.a[low], ways.b[low]])
    # on the longest piece of it
    part = np.array(graph.connected_components().membership)
    piece = np.argmax(np.bincount(part[ways.a[low]], weights=ways.len[low]))
    used = used[part[used] == piece]
    s, e = (int(used[np.argmin(np.hypot(*(ways.p[used] - q).T))]) for q in (a, b))
    route, n = [], s
    for k in graph.get_shortest_paths(s, e, weights=ways.len[low].tolist(), output="epath")[0]:
        i = int(edges[k])
        out = ways.a[i] == n
        route.append(i + 1 if out else -(i + 1))
        n = int(ways.b[i] if out else ways.a[i])
    if len(route) < 3:
        return None, {"left_out": "no way", "edges": int(low.sum())}
    xz, _, half = cs.points(ways, route, houses)
    # the water: which side, and how far the middle of the boat's lane is
    side, far = 0.0, []
    for q, t in zip(xz, np.gradient(xz, axis=0), strict=True):
        t = t / max(1e-6, np.hypot(*t))
        for sgn in (1, -1):
            for d in np.arange(4, 70, 2.0):
                o = shapely.Point(q[0] - t[1] * d * sgn, q[1] + t[0] * d * sgn)
                if len(g.t_water.query(o, predicate="intersects")):
                    far.append((sgn, d))
                    break
    if far:
        side = float(np.sign(sum(k for k, _ in far)))
        far = [d for k, d in far if k == side]
    lane = float(np.median(far)) + 9.0 if far else 0.0
    # (and past the boats that are moored there)
    line = shapely.LineString(xz)
    for h in g.berths:
        if far and line.distance(h) < 40:
            corners = shapely.points(shapely.get_coordinates(h))
            lane = max(lane, float(shapely.distance(line, corners).max()) + PASS_M)
    told = next(q for q in notes["scenes"] if _id(q["place"]) == "rasinovo-road")
    cards = cards_of(rec, notes)
    x, z = float(xz[0][0]), float(xz[0][1])
    out = {
        "id": f"{rec['id']}@rasinovo-road",
        "kind": "chase",
        "pool": "film",
        "theme": "stunt",
        "name": rec["name"],
        "place": told["place"]["name"],
        "year": rec["year"],
        "x": round(x, 1),
        "z": round(z, 1),
        "lines": [[round(float(v), 1) for v in xz.reshape(-1)]],
        "track": [round(float(v), 1) for p, h in zip(xz, half, strict=True) for v in (*p, h)],
        "open": 1,
        "river": round(side * lane, 1),
        "hours": 3.0,
        "people": 20,
        "cards": cards,
        "scene": {"key": "gto", "title": told["title"], "beats": told["beats"], "facts": []},
    }
    p = Place(g, x, z, set(), reach=110)
    taken: list = [shapely.LineString(xz).buffer(3.2)]
    things = []
    for kind, n in (("camera", 3), ("lamp", 1), ("tent", 1), ("table", 1)):
        for _ in range(n):
            facing = "to" if kind != "table" else None
            t = p.box(*SIZE[kind], (x, z), (3.0, 80.0), taken, facing) if len(p.grid) else None
            if t:
                things.append([kind, *t])
    first = next(k for k, c in enumerate(cards) if c.get("job", {}).get("en", "").startswith("director"))
    folk = [_person(p, t[1], t[2], (x, z), first if k == 0 else -1, taken) for k, t in enumerate(things)]
    out |= {"things": things, "folk": [f for f in folk if f]}
    note = {
        "km": round(len(xz) * cs.STEP_M / 1000, 2),
        "names": [n for n, _ in groupby(ways.names[abs(q) - 1] for q in route)],
        "levels": [round(float(v), 1) for v in g.level(xz[:, 0], xz[:, 1])[::4]],
        "narrowest_m": round(float(half.min()), 1),
        "water_m": [round(float(np.min(far)), 1), round(float(np.max(far)), 1)] if far else None,
        "river": out["river"],
        "bends": round(float(np.abs(np.diff(np.unwrap(np.arctan2(*np.diff(xz, axis=0).T[::-1])))).max()), 2),
        "things": len(things),
    }
    return out, note


def scenes_of(batches: list[dict]) -> dict[str, dict]:
    """The scenes of each film: where two batches tell of one place, the later batch is right."""
    out: dict[str, dict] = {}
    for q in batches:
        old = out.get(q["film"], {"scenes": []})
        here = {_id(s["place"]) for s in q["scenes"]}
        rest = [s for s in old["scenes"] if _id(s["place"]) not in here]
        out[q["film"]] = {**old, **q, "scenes": [*q["scenes"], *rest]}
    return out


def rows(g, fairs, names, geoms, ways, houses, heights, norm) -> tuple[list[dict], dict]:
    from .gatherings import _flat, _streets, clashes

    def lines_of(shut, near):
        return [_flat(q) for q in _streets(shut, names, geoms, norm, near)]

    out, counts = [], {}
    told = scenes_of(load_curated("film_scenes"))
    for rec in load_curated("film_sets"):
        theme, places = SETS[rec["id"]]
        notes = told[rec["id"]]
        # (places only the scenes know come with their own coordinates)
        spots = [*rec["places"], *(q["place"] for q in notes["scenes"] if isinstance(q["place"], dict))]
        for spot in spots:
            if spot["id"] not in places:
                continue
            row, note = one(g, rec, spot, theme, places[spot["id"]], notes, lines_of, ways)
            if row:
                ring = np.array(row["ground"]).reshape(-1, 2)
                row["clash"] = note["clash"] = clashes(fairs, shapely.polygons(ring))
                if row["deck"]:
                    lev = heights(
                        np.array([[q[1], q[2]] for q in row["things"]] or [[row["x"], row["z"]]]), cs.BRIDGE
                    )
                    row["y"] = round(float(np.nanmean(lev)), 2)
                out.append(row)
            counts[f"{rec['id']}@{spot['id']}"] = note
    rec = next(q for q in load_curated("film_sets") if q["id"] == "film-xxx-2002")
    row, note = river(ways, houses, norm, g, rec, told[rec["id"]])
    counts["film-xxx-2002@rasinovo-road"] = note
    if row:
        row["clash"] = clashes(
            fairs, shapely.LineString(np.array(row["lines"][0]).reshape(-1, 2)).buffer(6.0)
        )
        out.append(row)
    row, note = chase(ways, houses, norm, g, names, geoms)
    counts["film-agent-chase"] = note
    if row:
        row["clash"] = clashes(
            fairs, shapely.LineString(np.array(row["lines"][0]).reshape(-1, 2)).buffer(3.0)
        )
        out.append(row)
    return out, counts


__all__ = ["SETS", "chase", "gates", "one", "rows"]
