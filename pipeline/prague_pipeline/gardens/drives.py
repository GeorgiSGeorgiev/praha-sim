"""Drives from the car gates, cars standing on them, and what hangs at the gates: letterbox, meter box."""

from __future__ import annotations

import numpy as np
import shapely

from . import fences as fe
from . import plots as pl
from . import things as th

GARAGE_M2 = 70.0  # a smaller building near the gate is where the drive leads
GARAGE_NEAR_M = 28.0
DRIVE_W = 2.9
BAY_M = 6.0  # a drive that leads to no garage: room for one car
CAR = (4.6, 1.9)
MET_M = 0.7
CAR_SHARE = {pl.VILLA: 0.5, pl.FAMILY: 0.5, pl.TERRACED: 0.45, pl.FLATS: 0.5, pl.VILLAGE: 0.35}
METER_SHARE = 0.65


def inward(gate, ground) -> tuple[np.ndarray, np.ndarray]:
    """Middle of a gate and the direction into the property."""
    c = shapely.get_coordinates(gate)
    d = c[-1] - c[0]
    n = np.array([-d[1], d[0]]) / max(float(np.hypot(*d)), 1e-6)
    m = shapely.get_coordinates(shapely.line_interpolate_point(gate, 0.5, normalized=True))[0]
    into = ground.distance(shapely.Point(m + 1.5 * n)) <= ground.distance(shapely.Point(m - 1.5 * n))
    return m, n if into else -n


def drives(
    entries: np.ndarray, who: np.ndarray, p: pl.Properties, houses: np.ndarray, paving: np.ndarray
) -> tuple[list, list, dict]:
    """For each car gate: paving that starts at it is its drive already; else one to the garage, or a bay
    behind the gate. Returns (drives as (polygon, property)), cars as (x, z, angle, property), counts."""
    tree = shapely.STRtree(houses)
    laid = shapely.STRtree(paving) if len(paving) else None
    small = shapely.area(houses) <= GARAGE_M2
    out, cars = [], []
    count = {"drives_real": 0, "drives_generated": 0, "cars": 0}
    for gate, k in zip(entries, who.tolist(), strict=True):
        if p.kind[k] not in CAR_SHARE:
            continue
        ground = p.ground[k]
        m, n = inward(gate, ground)
        start = shapely.Point(m + 0.6 * n)
        real = laid is not None and len(laid.query(start, predicate="dwithin", distance=MET_M)) > 0
        near = tree.query(start, predicate="dwithin", distance=GARAGE_NEAR_M)
        near = near[shapely.distance(ground, houses[near]) < 0.5]
        ahead = shapely.LineString([m, m + 30 * n])
        hit = shapely.distance(shapely.intersection(ahead, shapely.union_all(houses[near])), start)
        room = float(hit) if np.isfinite(hit) else 30.0
        if real:
            count["drives_real"] += 1
        else:
            garage = near[small[near]]
            line = None
            if len(garage):
                g = garage[int(np.argmin(shapely.distance(houses[garage], start)))]
                end = shapely.get_coordinates(shapely.shortest_line(start, houses[g]))[-1]
                line = shapely.LineString([m, m + 0.6 * n, end])
            if line is None or line.length < 1.0:
                line = shapely.LineString([m, m + min(room + 0.6, BAY_M) * n])
            strip = shapely.buffer(
                line, min(DRIVE_W, gate.length + 0.2) / 2, cap_style="flat", join_style="mitre"
            )
            strip = shapely.intersection(strip, shapely.buffer(ground, 0.2))
            if strip.area > 2:
                out.append((strip, k))
                count["drives_generated"] += 1
        r = float(fe.rnd(np.array([int(p.ident[k])]), 71)[0])
        if r < CAR_SHARE[int(p.kind[k])] and room > CAR[0] + 1.2:
            q = m + (1.0 + CAR[0] / 2) * n
            a = float(np.arctan2(n[1], n[0])) + (np.pi if r * 100 % 1 < 0.7 else 0.0)
            box = th.rect(q[0], q[1], a, (CAR[1] / 2, CAR[0] / 2))
            free = shapely.distance(shapely.union_all(houses[near]), box) if len(near) else 9.0
            if ground.buffer(0.1).contains(box) and not free < 0.3:
                cars.append((q[0], q[1], a, k))
                count["cars"] += 1
    return out, cars, count


def at_gates(runs: fe.Runs, p: pl.Properties) -> list[tuple]:
    """Letterbox and meter box beside each wicket, looking at the street: (x, z, kind, angle, own number)."""
    out = []
    for line, style, f in zip(runs.line, runs.style, runs.front, strict=True):
        if f < 0 or not style & fe.WICKET or p.kind[f] not in CAR_SHARE:
            continue
        m, n = inward(line, p.ground[f])
        c = shapely.get_coordinates(line)
        side = (c[-1] - c[0]) / max(line.length, 1e-6)
        r = fe.rnd(np.array([int(p.ident[f])] * 3) + np.arange(3), 72)
        a = float(np.arctan2(-n[1], -n[0]))
        half = line.length / 2
        q = m + (half + 0.45) * side - 0.16 * n
        out.append((q[0], q[1], th.LETTERBOX, a, int(r[0] * 1000)))
        if r[1] < METER_SHARE:
            q = m - (half + 0.75) * side - 0.05 * n
            out.append((q[0], q[1], th.METER, a, int(r[2] * 1000)))
    return out
