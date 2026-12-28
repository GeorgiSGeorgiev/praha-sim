"""Pedestrian density and tourist share from the curated footfall records (data/curated/footfall.yaml).

Every record with a location and a count becomes a hot spot with an intensity in "busy-hour pedestrians":
`peak_hour_pedestrians` as is (TSK survey), `daily_pedestrians` (Targomo, modelled) x HOUR_SHARE and
`annual_visitors` of a sight / 365 x HOUR_SHARE. HOUR_SHARE (busy hour / day) is the median ratio over records
that give both for the same place (Wenceslas Square: 0.06-0.07), else FALLBACK_HOUR_SHARE. The multiplier of a
record is its intensity over the median intensity of all records, clipped to 1..MAX_MULT; it fades with
distance as exp(-(d / R)^2), R by record kind. Away from every record the multiplier is 1 (no thinning).

Sights and shopping malls (user item 8, 2026-12-03): a sight's annual ticket count spread over the day falls
below the median street count, so every sight came out at 1 (no more people at Prague Castle than in a back
street). A sight's multiplier is now at least SIGHT_MIN_MULT (the crowd at a sight includes the people who
look without a ticket, and it gathers in the opening hours), and every shopping mall or department store
(OSM shop=mall / shop=department_store in 08_pois) is a hot spot of MALL_MULT (estimates).

People counted (user 2026-12-28): the multipliers only compare the records with each other, so Charles
Bridge with 2,748 people in a busy hour had some twenty on it. Near a record of people counted in a street,
on a square or a bridge the walkways now hold as many as such a stream needs: count / (3600 s x WALK_M_S)
people a metre (people_per_m), in the packed file as a multiplier of what its type has (WALKWAY_PER_M).

The tourist share near a place averages the records' `tourist_share`, weighted by multiplier and fade, with
a baseline of weight 1 and share `baseline` (estimates: BASELINE_TOURIST and TOURIST_BY_SPOT_KIND). All
multipliers, radii and the baselines are estimates (docs/schemas.md, peds.bin).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from ..era.build import load_curated
from .frame import wgs84_to_scene

MAX_MULT = 4.0
SIGHT_MIN_MULT = 2.0  # estimate
MALL_MULT = 2.0  # estimate
MALL_RADIUS_M = 70.0
FALLBACK_HOUR_SHARE = 0.07
PAIR_M = 150.0
RADIUS_M = {"sight": 80.0, "square": 100.0, "street": 120.0, "bridge": 100.0}
BASELINE_TOURIST = 0.10  # share of pedestrians on an edge far from every record (estimate)
# tourist share of the people at a spot of this peds.bin kind where no record is near (estimates)
TOURIST_BY_SPOT_KIND = {1: 0.30, 2: 0.20, 3: 0.02, 4: 0.02, 5: 0.50, 6: 0.10, 7: 0.15, 8: 0.15, 9: 0.40}
DEFAULT_SPOT_TOURIST = 0.10
SAMPLE_M = 20.0
# edge density u8 = 1 + STEPS_PER_DOUBLING x log2(multiplier): 1 = 1.0, 2.5 % a step, 255 = 500
# (web: sim/data/peds.ts)
STEPS_PER_DOUBLING = 28.0
# people a metre of a walkway by its type in the busiest hour (web: sim/peds/spots.ts DENSITY)
WALKWAY_PER_M = np.array([0, 0.02, 0.012, 0.08, 0.01, 0.006, 0.02, 0.003])
WALK_M_S = 1.0  # strolling, with stops to look (estimate)
COUNT_RADIUS_M = {"square": 90.0, "street": 110.0, "bridge": 330.0}
SQUARE_WAYS = 2.0  # ... a square's stream is spread over so many walkways side by side (estimate)
COUNTED_TYPES = (1, 3)  # sidewalks and pedestrian streets; on a bridge all its walkways


def density_code(mult: np.ndarray) -> np.ndarray:
    return np.clip(np.rint(1 + STEPS_PER_DOUBLING * np.log2(np.maximum(mult, 1.0))), 1, 255)


@dataclass
class Hotspots:
    xz: np.ndarray  # (R, 2) scene metres
    mult: np.ndarray  # (R,)
    radius: np.ndarray
    share: np.ndarray  # tourist share, nan where the record has none
    ids: list[str]
    hour_share: float
    reference: float  # median intensity (busy-hour pedestrians)
    flow: np.ndarray  # people counted in a busy hour, nan where none were (sights, malls)
    kinds: list[str]

    def people_per_m(self, xz: np.ndarray, bridge: np.ndarray) -> np.ndarray:
        """People on a metre of walkway at points near a count; `bridge`: which points are on one."""
        out = np.zeros(len(xz))
        for (x, z), f, kind in zip(self.xz, self.flow, self.kinds, strict=True):
            if not np.isfinite(f):
                continue
            d = np.hypot(xz[:, 0] - x, xz[:, 1] - z)
            per_m = f / (3600.0 * WALK_M_S) / (SQUARE_WAYS if kind == "square" else 1.0)
            here = bridge if kind == "bridge" else ~bridge
            out = np.maximum(out, per_m * np.exp(-((d / COUNT_RADIUS_M[kind]) ** 4)) * here)
        return out

    def _fade(self, xz: np.ndarray) -> np.ndarray:
        if not len(self.mult) or not len(xz):
            return np.zeros((len(xz), len(self.mult)))
        d = np.hypot(xz[:, None, 0] - self.xz[None, :, 0], xz[:, None, 1] - self.xz[None, :, 1])
        return np.exp(-((d / self.radius[None, :]) ** 2))

    def multiplier(self, xz: np.ndarray) -> np.ndarray:
        """Density multiplier (>= 1) at points: the strongest nearby record, blended by its fade."""
        f = self._fade(xz)
        if not f.shape[1]:
            return np.ones(len(xz))
        return (1.0 + (self.mult[None, :] - 1.0) * f).max(axis=1)

    def tourist(self, xz: np.ndarray, baseline: np.ndarray | float) -> np.ndarray:
        """Tourist share (0-1) at points, from the records that give one."""
        base = np.broadcast_to(np.asarray(baseline, dtype=float), (len(xz),))
        has = np.isfinite(self.share)
        if not has.any() or not len(xz):
            return base.copy()
        w = self._fade(xz)[:, has] * self.mult[None, has]
        return (base + (w * self.share[None, has]).sum(axis=1)) / (1.0 + w.sum(axis=1))


def intensity(rec: dict, hour_share: float) -> float:
    vals = []
    ph = (rec.get("peak_hour_pedestrians") or {}).get("value")
    if ph:
        vals.append(float(ph))
    dp = (rec.get("daily_pedestrians") or {}).get("value")
    if dp:
        vals.append(float(dp) * hour_share)
    av = (rec.get("annual_visitors") or {}).get("value")
    if av and rec.get("kind") == "sight":
        vals.append(float(av) / 365.0 * hour_share)
    return max(vals) if vals else 0.0


def hour_share_of(records: list[dict], xz: np.ndarray) -> float:
    """Median (busy-hour count / daily count) over records within PAIR_M of a record giving the other."""
    ratios = []
    for i, a in enumerate(records):
        ph = (a.get("peak_hour_pedestrians") or {}).get("value")
        if not ph:
            continue
        for j, b in enumerate(records):
            dp = (b.get("daily_pedestrians") or {}).get("value")
            if dp and np.hypot(*(xz[i] - xz[j])) <= PAIR_M:
                ratios.append(float(ph) / float(dp))
    return float(np.median(ratios)) if ratios else FALLBACK_HOUR_SHARE


def build(records: list[dict]) -> Hotspots:
    recs = [
        r
        for r in records
        if isinstance(r.get("location"), dict)
        and r["location"].get("lat") is not None
        and r.get("kind") in RADIUS_M
    ]
    xz = np.array([wgs84_to_scene(float(r["location"]["lon"]), float(r["location"]["lat"])) for r in recs])
    xz = xz.reshape(-1, 2)
    hs = hour_share_of(recs, xz)
    inten = np.array([intensity(r, hs) for r in recs])
    keep = inten > 0
    recs, xz, inten = [r for r, k in zip(recs, keep, strict=True) if k], xz[keep], inten[keep]
    ref = float(np.median(inten)) if len(inten) else 1.0
    mult = np.clip(inten / ref, 1.0, MAX_MULT)
    sight = np.array([r.get("kind") == "sight" for r in recs], dtype=bool)
    mult[sight] = np.maximum(mult[sight], SIGHT_MIN_MULT)
    return Hotspots(
        xz,
        mult,
        np.array([RADIUS_M[r["kind"]] for r in recs]),
        np.array([float(r["tourist_share"]) if r.get("tourist_share") is not None else np.nan for r in recs]),
        [str(r["id"]) for r in recs],
        hs,
        ref,
        np.where(sight, np.nan, inten),
        [str(r["kind"]) for r in recs],
    )


def load() -> Hotspots:
    return build(load_curated("footfall"))


def with_malls(hot: Hotspots, xz: np.ndarray) -> Hotspots:
    """The hot spots plus one of MALL_MULT at each shopping mall (scene points), tourist share unknown."""
    xz = np.asarray(xz, dtype=float).reshape(-1, 2)
    n = len(xz)
    return Hotspots(
        np.vstack([hot.xz.reshape(-1, 2), xz]),
        np.concatenate([hot.mult, np.full(n, MALL_MULT)]),
        np.concatenate([hot.radius, np.full(n, MALL_RADIUS_M)]),
        np.concatenate([hot.share, np.full(n, np.nan)]),
        [*hot.ids, *(f"mall-{k}" for k in range(n))],
        hot.hour_share,
        hot.reference,
        np.concatenate([hot.flow, np.full(n, np.nan)]),
        [*hot.kinds, *["mall"] * n],
    )


def edge_values(
    hot: Hotspots, polys: list[np.ndarray], types: np.ndarray | None = None, bridge: np.ndarray | None = None
) -> tuple[np.ndarray, np.ndarray]:
    """Per edge (scene polylines): density multiplier and tourist share, length-averaged along the edge.
    With the walkway types (and which are bridges) also the people counted."""
    dens, tour = np.ones(len(polys)), np.full(len(polys), BASELINE_TOURIST)
    if not len(hot.mult):
        return dens, tour
    pts, owner = [], []
    for k, p in enumerate(polys):
        seg = np.hypot(*np.diff(p, axis=0).T)
        s = np.concatenate([[0.0], np.cumsum(seg)])
        n = max(int(np.ceil(s[-1] / SAMPLE_M)), 1) + 1
        t = np.linspace(0.0, s[-1], n)
        pts.append(np.column_stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]))
        owner.append(np.full(n, k))
    pts, owner = np.vstack(pts), np.concatenate(owner)
    m, ts = hot.multiplier(pts), hot.tourist(pts, BASELINE_TOURIST)
    if types is not None:
        on = np.zeros(len(polys), dtype=bool) if bridge is None else np.asarray(bridge, dtype=bool)
        usual = WALKWAY_PER_M[types]
        fits = np.where(on, usual > 0, np.isin(types, COUNTED_TYPES))
        per_m = hot.people_per_m(pts, on[owner]) * fits[owner]
        m = np.maximum(m, per_m / np.where(usual > 0, usual, 1.0)[owner])
    cnt = np.bincount(owner, minlength=len(polys))
    return np.bincount(owner, m, len(polys)) / cnt, np.bincount(owner, ts, len(polys)) / cnt
