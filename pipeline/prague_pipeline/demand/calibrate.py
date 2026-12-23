"""Calibration to the TSK 2025 counts. The entries carry their counted volumes (zones.cordon); the prior
trip table is then fitted to the counted sections inside the area (matrix.py) on the routes the model
finds, a few rounds in turn. One section in HOLDOUT_FOLDS never takes part: they measure how good the model is
on a street nobody counted."""

from __future__ import annotations

import logging
import zlib
from dataclasses import dataclass

import numpy as np

from . import constants as K
from . import matrix, model
from .assign import Sections, Use
from .sections import Matcher, Section, _weights, group_values
from .tsk import CountNetwork

LOG = logging.getLogger("pp")


@dataclass
class Counts:
    """Counted sections matched to the graph."""

    matched: list[tuple[dict, Section]]  # record: id, street, between, vehicles_per_day, slow_...
    held: np.ndarray  # bool: left out of the fit
    unmatched: list[dict]

    @property
    def values(self) -> np.ndarray:
        return np.array([float(r["vehicles_per_day"]) for r, _ in self.matched])


def edge_daily(run: model.Run) -> np.ndarray:
    """(G, E) two-way daily flow per edge by demand group."""
    d = run.daily
    return d[:, 0::2] + d[:, 1::2]


def match_records(matcher: Matcher, records: list[dict]) -> tuple[list[tuple[dict, Section]], list[dict]]:
    ok, bad = [], []
    for rec in records:
        sec, note = matcher.match(rec)
        if sec is None:
            bad.append({"id": rec["id"], "street": rec["street"], "between": rec["between"], "reason": note})
        else:
            ok.append((rec, sec))
    return ok, bad


def held_out(record_id: str) -> bool:
    """A fixed share of the sections, chosen by their id alone."""
    return zlib.crc32(record_id.encode()) % K.HOLDOUT_FOLDS == K.HOLDOUT_FOLD


def network_counts(network: CountNetwork) -> Counts:
    ok, bad = network.match()

    def rec(r) -> dict:
        return {
            "id": r.id,
            "street": r.street,
            "between": [r.start, r.end],
            "vehicles_per_day": r.vehicles,
            "slow_vehicles_per_day": r.slow,
        }

    matched = [(rec(r), sec) for r, sec in ok]
    held = np.array([held_out(r["id"]) for r, _ in matched], dtype=bool)
    miss = [{k: v for k, v in rec(r).items() if k in ("id", "street", "between")} for r, _ in bad]
    return Counts(matched, held, [m | {"reason": why} for m, (_, why) in zip(miss, bad, strict=True)])


def section_table(prep: model.Prepared, matched: list[tuple[dict, Section]]) -> Sections:
    """What part of each section's value a vehicle on each graph link adds."""
    compact = np.full(prep.net.n_links, -1)
    compact[prep.link_ids] = np.arange(len(prep.link_ids))
    edge, sect, part = [], [], []
    for r, (_, sec) in enumerate(matched):
        c = _weights(sec) @ sec.overlap.astype(float)
        for d in (0, 1):
            link = compact[2 * sec.edges + d]
            ok = (link >= 0) & (c > 0)
            edge.append(link[ok])
            sect.append(np.full(int(ok.sum()), r))
            part.append(c[ok])
    n_edges = prep.problem.n_links + len(prep.graph[1])
    cat = [np.concatenate(v) if v else np.empty(0) for v in (edge, sect, part)]
    return Sections.of(len(matched), n_edges, cat[0].astype(np.int64), cat[1].astype(np.int64), cat[2])


def both_ways(use: Use, z: int, n: int) -> Use:
    """The mean use of a pair and its return, so that a fitted table stays symmetric."""
    back = Use(use.pair % z * z + use.pair // z, use.sect, use.part)
    u = Use.total([use, back], n)
    return Use(u.pair, u.sect, u.part / 2.0)


def evaluate(run: model.Run, matched: list[tuple[dict, Section]]) -> np.ndarray:
    """Model value per matched record."""
    eg = edge_daily(run)
    return np.array([group_values(sec, eg)[0] for _, sec in matched])


def share_within(tot: np.ndarray, counts: np.ndarray) -> float | None:
    return round(float(np.mean(np.abs(tot / counts - 1) <= K.TOLERANCE)), 3) if len(tot) else None


def report_rows(
    matched: list[tuple[dict, Section]], tot: np.ndarray, held: np.ndarray | None = None
) -> tuple[list[dict], dict]:
    rows = []
    held = np.zeros(len(matched), dtype=bool) if held is None else held
    for (rec, sec), m, h in zip(matched, tot, held, strict=True):
        y = float(rec["vehicles_per_day"])
        ratio = float(m) / y
        rows.append(
            {
                "id": rec["id"],
                "street": rec["street"],
                "between": rec["between"],
                "edges": len(sec.edges),
                "match": sec.note,
                "model": round(float(m)),
                "count": int(y),
                "ratio": round(ratio, 3),
                "within": bool(abs(ratio - 1) <= K.TOLERANCE),
                "held_out": bool(h),
            }
        )
    y = np.array([r["count"] for r in rows], dtype=float)
    within = sum(r["within"] for r in rows)
    summary = {
        "matched": len(rows),
        "within_25pct": within,
        "share_within_25pct": round(within / len(rows), 3) if rows else None,
        "target": K.TARGET_SHARE,
        "median_ratio": round(float(np.median([r["ratio"] for r in rows])), 3) if rows else None,
    }
    if held.any():
        summary |= {
            "fitted": int((~held).sum()),
            "share_fitted": share_within(tot[~held], y[~held]),
            "held_out": int(held.sum()),
            "share_held_out": share_within(tot[held], y[held]),
            "median_ratio_held_out": round(float(np.median(tot[held] / y[held])), 3),
        }
    return rows, summary


def calibrate(prep: model.Prepared, counts: Counts) -> tuple[np.ndarray, model.Run, list[dict]]:
    """The fitted trip table, its link flows and the history. Each round assigns the table and fits the
    prior again on the routes found; the last fit drives on the routes of the round it was fitted on."""
    prior, info = model.trip_matrix(prep)
    n, y, fit = len(counts.matched), counts.values, ~counts.held
    if not fit.any():
        return prior, model.run(prep, prior, info=info), []
    table = section_table(prep, counts.matched)
    trips, before, history = prior, prior, []
    for rnd in range(K.CALIBRATION_ROUNDS):
        a = model.assign_total(prep, trips, table)
        use = both_ways(a.use, prep.zones.n, n)
        own = matrix.section_flow(trips, use, n)
        before, (trips, _) = trips, matrix.estimate(prior, use, y, fit)
        fitted = matrix.section_flow(trips, use, n)
        history.append(
            {
                "round": rnd,
                "trips_per_day": round(float(before.sum())),
                "assigned_fitted": share_within(own[fit], y[fit]),
                "assigned_held_out": share_within(own[~fit], y[~fit]),
                "refit_fitted": share_within(fitted[fit], y[fit]),
                "refit_held_out": share_within(fitted[~fit], y[~fit]),
                "msa_gap": round(a.gap, 4),
            }
        )
        LOG.info("calibration round %s", history[-1])
    z = prep.zones.n_int
    info["through_trips_per_day"] = round(float(trips[z:, z:].sum()), 1)
    return trips, model.run(prep, trips, routes_of=before, info=info), history
