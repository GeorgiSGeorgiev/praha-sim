"""What each construction project (M8) changes in the traffic of the streets, once finished.

New houses bring trips of their residents and jobs, spread as the trips of the zone they stand in. The D0
ring changes who drives through the area: lorries passing through fall until those on the street named by
the source fall as published, deliveries stay; cars that drive the north-south highway and the Strahov
tunnel grow by the published numbers. All changes drive on the link times of the finished model, so the
changes of several projects simply add up (`check` compares that with a full calculation).
Constants are estimates unless a source is named."""

from __future__ import annotations

from dataclasses import dataclass, replace

import numpy as np
import shapely

from . import constants as K
from . import heavy, model
from .assign import Sections, bpr_time, msa
from .zones import building_jobs

FLOOR_M2_PER_RESIDENT = 43.0  # gross floor of a block of flats per resident (estimate)
PERSONS_PER_FLAT = 1.95  # Census 2021, Prague
USE_CLASS = {
    "residential": 1,
    "office": 2,
    "retail": 2,
    "hotel": 2,
    "culture": 3,
    "school": 3,
    "transport": 5,
}
USE_CLASS["mixed"] = 6
RING = "con-d0-518-519"
# Lorries a day on Strakonicka: count 2015 and model 2040 with the whole ring (CTU 2016, constructions.C3)
RING_LORRIES = ("STRAKONICKA", 2730.0, 1560.0)
# More vehicles a day once 518 and 519 are open (environmental assessment, constructions.C3)
RING_CARS = (("WILSONOVA", 2600.0), ("STRAHOVSKY TUNEL", 2700.0))
THROUGH_MOST = 0.95  # of the lorries passing through may leave
MIN_CHANGE = 10.0  # vehicles a day


@dataclass
class Changes:
    ids: list[str]
    cars: np.ndarray  # (P, 2E) more vehicles a day, lorries included
    heavy: np.ndarray  # (P, 2E) more lorries a day
    info: dict


def new_people(rec: dict) -> list[tuple[shapely.Polygon, float, float]]:
    """(outline in degrees lon/lat, residents, jobs) of each new house."""
    out = []
    flats = sum(f["value"] for f in rec["effects"].get("figures") or [] if f.get("unit") == "flats")
    homes = [b for b in rec.get("buildings") or [] if b["use"] == "residential"]
    for b in rec.get("buildings") or []:
        ring = shapely.Polygon([(p[1], p[0]) for p in b["outline"]])
        m2 = ring.area * 111_320 * 111_320 * np.cos(np.radians(ring.centroid.y))
        floors = (b.get("floors") or {}).get("value") or 1
        fa = m2 * floors * K.NET_FLOOR_FACTOR
        jobs = float(building_jobs(np.array([USE_CLASS[b["use"]]]), np.array([fa]))[0])
        res = 0.0
        if b["use"] == "residential":
            res = flats * PERSONS_PER_FLAT / len(homes) if flats else fa / FLOOR_M2_PER_RESIDENT
        elif b["use"] == "mixed":
            res = fa * (1 - K.MIXED_NONRESIDENTIAL_SHARE) / FLOOR_M2_PER_RESIDENT
        if b["use"] == "transport":
            jobs = 0.0  # a deck or a bus station: its passengers are not car trips
        out.append((ring, res, jobs))
    return out


def house_trips(prep: model.Prepared, trips: np.ndarray, rec: dict, to_xy) -> np.ndarray:
    """(Z, Z) more trips a day by the new houses of a project."""
    z = prep.zones
    out = np.zeros_like(trips)
    for ring, res, jobs in new_people(rec):
        legs = res * K.CAR_TRIPS_PER_RESIDENT + jobs * K.CAR_TRIPS_PER_JOB  # out; as many come back
        if legs <= 0:
            continue
        xy = np.array(to_xy(ring.centroid.x, ring.centroid.y))
        near = np.argsort(np.hypot(*(z.xy - xy).T))
        i = next(int(k) for k in near if trips[k].sum() > 0 and trips[:, k].sum() > 0)
        out[i] += legs * trips[i] / trips[i].sum()
        out[:, i] += legs * trips[:, i] / trips[:, i].sum()
    return out


def left_out(prep: model.Prepared) -> list[str]:
    """The streets of the ring's numbers that this area does not reach (the small `fixture`)."""
    have = {norm(n) for n in prep.net.edge_name}
    return [n for n in (*(n for n, _ in RING_CARS), RING_LORRIES[0]) if n not in have]


def _street(prep: model.Prepared, name: str) -> tuple[np.ndarray, np.ndarray]:
    """(compact links of a street, what part of its length each is: a trip along all of it counts 1)."""
    net = prep.net
    on = np.repeat([norm(n) == name for n in net.edge_name], 2)[prep.link_ids]
    link = np.flatnonzero(on)
    if not len(link):
        raise RuntimeError(f"projects: no street '{name}' in the road graph")
    length = net.link_len()[prep.link_ids][link]
    return link, length / (length.sum() / 2)


def norm(name: str) -> str:
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFD", str(name)) if not unicodedata.combining(c)).upper()


def _fixed(prep: model.Prepared, final: model.Run):
    """The road graph with the link times of the finished model, whatever drives on it."""
    pr = prep.problem
    times = bpr_time(pr.t0, final.peak.sum(axis=0)[prep.link_ids], pr.cap)
    return replace(pr, t0=times, cap=np.full(len(times), np.inf))


def ring_cars(prep: model.Prepared, final: model.Run, trips: np.ndarray) -> tuple[np.ndarray, dict]:
    """(Z, Z) more trips a day through the area, so that the streets of RING_CARS get their numbers."""
    zi, z = prep.zones.n_int, prep.zones.n
    through = np.zeros_like(trips)
    through[zi:, zi:] = trips[zi:, zi:]
    parts = [_street(prep, n) for n, _ in RING_CARS]
    n_edges = prep.problem.n_links + len(prep.graph[1])
    sec = Sections.of(
        len(parts),
        n_edges,
        np.concatenate([p[0] for p in parts]),
        np.repeat(np.arange(len(parts)), [len(p[0]) for p in parts]),
        np.concatenate([p[1] for p in parts]),
    )
    a = msa(_fixed(prep, final), through[None], graph=prep.graph, sections=sec, perceive=True)
    use = np.zeros((len(parts), z * z))
    use[a.use.sect, a.use.pair] = a.use.part
    w = use * through.ravel()  # trips of each pair that drive the street
    rows = use @ w.T
    want = np.array([v for _, v in RING_CARS])
    k = np.zeros(len(parts))
    for _ in range(200):  # each street in turn, never fewer trips than none
        for i in range(len(parts)):
            k[i] = max(0.0, k[i] + (want[i] - rows[i] @ k) / rows[i, i])
    more = (k @ w).reshape(z, z)
    got = use @ more.ravel()
    return more, {n: {"wanted": v, "got": round(float(g))} for (n, v), g in zip(RING_CARS, got, strict=True)}


def ring_lorries(
    prep: model.Prepared, final: model.Run, hv: heavy.Heavy, sites_xy: np.ndarray, barred: np.ndarray
) -> tuple[np.ndarray, dict]:
    """(2E,) change of the lorries a day: only those passing through leave."""
    total = K.HEAVY_TRIP_SHARE * float(final.info.get("trips_per_day", 0.0))
    _, through = heavy.trip_matrices(prep, total, heavy.entry_weights(prep, sites_xy))
    passing = heavy.assign(prep, final, np.zeros_like(through), through, barred) * hv.factor
    name, before, after = RING_LORRIES
    link, part = _street(prep, name)
    ids = prep.link_ids[link]
    there, of = float(hv.daily[ids] @ part), float(passing[ids] @ part)
    share = min(THROUGH_MOST, (1 - after / before) * there / of) if of > 0 else 0.0
    return -share * passing, {
        "street": name,
        "published": round(after / before - 1, 3),
        "modelled": round(-share * of / there, 3) if there > 0 else None,
        "passing_lorries_gone": round(share, 3),
    }


def run(
    prep: model.Prepared,
    trips: np.ndarray,
    final: model.Run,
    hv: heavy.Heavy,
    recs: list[dict],
    to_xy,
    sites_xy: np.ndarray,
    barred: np.ndarray,
) -> tuple[Changes, np.ndarray]:
    """The changes of every project that has any, and their trip tables (P, Z, Z)."""
    ids, od, info = [], [], {}
    for rec in sorted(recs, key=lambda r: r["id"]):
        if rec["id"] == RING:
            if missing := left_out(prep):
                info[rec["id"]] = {"left_out": missing}
                continue
            t, info[rec["id"]] = ring_cars(prep, final, trips)
        elif rec["area"] == "pilot" and rec.get("buildings"):
            t = house_trips(prep, trips, rec, to_xy)
            people = new_people(rec)
            info[rec["id"]] = {
                "residents": round(sum(p[1] for p in people)),
                "jobs": round(sum(p[2] for p in people)),
                "car_trips": round(float(t.sum())),
            }
        else:
            continue
        if t.sum() > 0:
            ids.append(rec["id"])
            od.append(t)
    if not ids:
        none = np.zeros((0, prep.net.n_links))
        return Changes([], none, none.copy(), info), np.zeros((0, *trips.shape))
    table = np.stack(od)
    a = msa(_fixed(prep, final), table, graph=prep.graph, perceive=True)
    cars = np.zeros((len(ids), prep.net.n_links))
    cars[:, prep.link_ids] = a.flow
    lorries = cars * K.HEAVY_TRIP_SHARE
    if RING in ids:
        i = ids.index(RING)
        lorries[i], info[RING]["lorries"] = ring_lorries(prep, final, hv, sites_xy, barred)
        cars[i] += lorries[i]
    return Changes(ids, cars, lorries, info), table


def check(prep: model.Prepared, trips: np.ndarray, ch: Changes, table: np.ndarray) -> dict:
    """All projects at once, calculated in full against the sum of their changes, on the main roads."""
    before = model.run(prep, trips).daily.sum(axis=0)
    after = model.run(prep, trips + table.sum(axis=0)).daily.sum(axis=0)
    added = before + (ch.cars - ch.heavy * np.array([i == RING for i in ch.ids])[:, None]).sum(axis=0)
    main = (prep.net.link_cls() <= 4) & (before > 5000)
    off = np.abs(added[main] / after[main] - 1)
    length = prep.net.link_len()[main]
    return {
        "links": int(main.sum()),
        "mean_off": round(float(np.average(off, weights=length)), 4),
        "length_within_10pct": round(float(length[off <= 0.1].sum() / length.sum()), 4),
    }
