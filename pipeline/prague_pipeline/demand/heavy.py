"""Heavy vehicles (lorries over 3.5 t) as a class of their own in the macro model.

Lorries come from the distribution centres outside the area (curated logistics_sites): they enter at the
cordon entries on main roads that face the centre they come from, deliver to the internal zones by jobs
and drive back; a share crosses the area. They are assigned all-or-nothing on the congested car times
of the final run; through lorries avoid the streets they are barred from (the over-6 t zone and the
12 t transit ban, pack/truck_zones.py). One factor scales the class to the TSK slow-vehicle counts.
Every constant is an estimate (constants.py)."""

from __future__ import annotations

from dataclasses import dataclass, replace

import numpy as np

from . import constants as K
from .assign import bpr_time, msa
from .distribute import furness
from .model import Prepared, Run
from .sections import Section, group_values


@dataclass
class Heavy:
    daily: np.ndarray  # (2E,) lorries per day per link (both kinds of trip, after the factor)
    factor: float
    rows: list[dict]
    info: dict


def _bearing(xy: np.ndarray, centre: np.ndarray) -> np.ndarray:
    d = np.atleast_2d(xy) - centre
    return np.arctan2(d[:, 1], d[:, 0])


def entry_weights(prep: Prepared, sites_xy: np.ndarray) -> np.ndarray:
    """(Ze,) share of the lorries entering at each cordon zone: HEAVY_SITE_SHARE by the bearing to the
    distribution centres (cos^p of the angle between the entry and the centre, seen from the middle of
    the area), the rest by road capacity; only entries on roads of class <= HEAVY_MAX_CLASS."""
    net, z = prep.net, prep.zones
    best = np.full(net.n_nodes, 99)
    np.minimum.at(best, net.edge_u, net.edge_cls)
    np.minimum.at(best, net.edge_v, net.edge_cls)
    base = z.ext_base * (best[z.ext_node] <= K.HEAVY_MAX_CLASS)
    if base.sum() <= 0:
        base = z.ext_base.copy()
    base = base / base.sum()
    if not len(sites_xy):
        return base
    centre = (net.node_xy.min(axis=0) + net.node_xy.max(axis=0)) / 2
    a_entry = _bearing(net.node_xy[z.ext_node], centre)
    by_site = np.zeros_like(base)
    for a in _bearing(sites_xy, centre):
        w = base * np.maximum(0.0, np.cos(a_entry - a)) ** K.HEAVY_BEARING_POWER
        by_site += w / w.sum() if w.sum() > 0 else base
    return (1 - K.HEAVY_SITE_SHARE) * base + K.HEAVY_SITE_SHARE * by_site / len(sites_xy)


def trip_matrices(prep: Prepared, total: float, entry: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Daily lorry trips (Z, Z): deliveries (cordon <-> internal by jobs) and through (cordon <-> cordon)."""
    z = prep.zones
    zi, n = z.n_int, z.n
    jobs = z.jobs / z.jobs.sum() if z.jobs.sum() > 0 else np.full(zi, 1.0 / zi)
    deliver = np.zeros((n, n))
    deliver[zi:, :zi] = (1 - K.HEAVY_THROUGH_SHARE) * total / 2 * entry[:, None] * jobs[None, :]
    deliver += deliver.T
    through = np.zeros((n, n))
    pe = K.HEAVY_THROUGH_SHARE * total / 2 * entry
    if (pe > 0).sum() > 1:
        f = np.exp(-K.THROUGH_BETA * prep.t_min[zi:, zi:])
        np.fill_diagonal(f, 0.0)
        through[zi:, zi:] = furness(f, pe, pe)
        through += through.T
    return deliver, through


def assign(
    prep: Prepared, final: Run, deliver: np.ndarray, through: np.ndarray, barred: np.ndarray
) -> np.ndarray:
    """(2E,) daily lorries per link: all-or-nothing on the final congested times; through lorries pay
    HEAVY_BARRED_MIN on links in a zone they may not cross (`barred`, per 2E link)."""
    pr = prep.problem
    flow = final.peak.sum(axis=0)[prep.link_ids]
    times = bpr_time(pr.t0, flow, pr.cap)
    out = np.zeros(prep.net.n_links)
    for od, extra in ((deliver, 0.0), (through, K.HEAVY_BARRED_MIN)):
        if od.sum() <= 0:
            continue
        t = times + extra * barred[prep.link_ids]
        a = msa(replace(pr, t0=t, cap=np.full(len(t), np.inf)), od[None], 1, prep.graph)
        out[prep.link_ids] += a.flow[0]
    return out


def calibrate(daily: np.ndarray, matched: list[tuple[dict, Section]]) -> tuple[float, list[dict]]:
    """One factor: the median ratio of the TSK slow vehicles (lorries and non-PID buses) to the model."""
    edge = daily[0::2] + daily[1::2]
    vals = []
    for rec, sec in matched:
        y = float(rec.get("slow_vehicles_per_day") or 0)
        m, _ = group_values(sec, edge[None, :])
        vals.append((rec, y, m))
    ok = [(y, m) for _, y, m in vals if y > 0 and m > 0]
    factor = float(np.exp(np.median([np.log(y / m) for y, m in ok]))) if ok else 1.0
    factor = float(np.clip(factor, *K.HEAVY_FACTOR_BOUNDS))
    rows = []
    for rec, y, m in vals:
        if y <= 0:
            continue
        ratio = m * factor / y
        rows.append(
            {
                "id": rec["id"],
                "street": rec["street"],
                "model": round(m * factor),
                "count": int(y),
                "ratio": round(ratio, 3),
                "within": bool(abs(ratio - 1) <= K.TOLERANCE),
            }
        )
    return factor, rows


def run(
    prep: Prepared, final: Run, matched: list[tuple[dict, Section]], sites_xy: np.ndarray, barred: np.ndarray
) -> Heavy:
    total = K.HEAVY_TRIP_SHARE * float(final.info.get("trips_per_day", 0.0))
    entry = entry_weights(prep, sites_xy)
    deliver, through = trip_matrices(prep, total, entry)
    raw = assign(prep, final, deliver, through, barred)
    factor, rows = calibrate(raw, matched)
    within = sum(r["within"] for r in rows)
    info = {
        "sites": len(sites_xy),
        "trips_per_day": round(total * factor, 1),
        "factor": round(factor, 4),
        "matched": len(rows),
        "within_25pct": within,
        "share_within_25pct": round(within / len(rows), 3) if rows else None,
    }
    return Heavy(raw * factor, factor, rows, info)
