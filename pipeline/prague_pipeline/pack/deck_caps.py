"""Buildings under road decks (user item 3): a building whose footprint a road or rail deck passes over
may not rise above the deck. The Praha hl.n. terminal hall stands under the Magistrála and was drawn
taller than the deck, so it blocked the road. Its top (eave, ridge, every roof-face vertex) is capped at
deck height - CAP_BELOW_M. Where capping would leave less than MIN_BODY_M of building above its
ground (a ramp touching a house, a deck that is nearly on the ground) the building is left alone and
`bridge_lift` raises the deck instead."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from .lines import DECK_LIFT_M
from .terrain_tiles import sample_dem

CAP_BELOW_M = 0.6
MIN_BODY_M = 2.5
MIN_DECK_ABOVE_GROUND_M = 3.0  # the deck must really be raised at that point
SAMPLE_M = 3.0
MAX_ROAD_CLASS = 9


def _samples(geoms: np.ndarray) -> np.ndarray:
    out = []
    for g in geoms:
        n = max(int(np.ceil(g.length / SAMPLE_M)), 1)
        pts = shapely.line_interpolate_point(g, np.linspace(0.0, g.length, n + 1))
        out.append(np.column_stack([shapely.get_x(pts), shapely.get_y(pts)]))
    return np.vstack(out) if out else np.zeros((0, 2))


def deck_caps(
    lines: pd.DataFrame,
    bh,
    dem: Grid,
    foot: np.ndarray,
    top: np.ndarray,
    ground: np.ndarray,
    lifted: bool = False,
):
    """Per building the cap (m Bpv, nan = none) from the decks over its footprint, the count of
    buildings left alone (too little would be left), and the lowest deck over each footprint."""
    tree = shapely.STRtree(foot)
    kind, cls = lines["kind"].to_numpy(), lines["cls"].to_numpy()
    car = (kind == 1) | ((kind == 0) & (cls <= MAX_ROAD_CLASS))
    car &= ~np.isin(np.arange(len(lines)), list(getattr(bh, "hung", {})))  # hung decks follow their host
    cap = np.full(len(foot), np.inf)
    dmin = np.full(len(foot), np.inf)  # lowest deck over each footprint, raised or not (diagnostics)
    for gid in np.unique(bh.group[bh.group >= 0]):
        rows = np.flatnonzero((bh.group == gid) & car)
        if not len(rows):
            continue
        xz = _samples(lines["geometry"].to_numpy()[rows])
        if not len(xz):
            continue
        hit_p, hit_b = tree.query(shapely.points(xz), predicate="within")
        if not len(hit_p):
            continue
        pts = xz[hit_p]
        h = bh.heights(int(rows[0]), pts, dem, lift=lifted) + DECK_LIFT_M
        np.minimum.at(dmin, hit_b, h)
        raised = lifted | (h - sample_dem(dem, pts[:, 0], pts[:, 1]) >= MIN_DECK_ABOVE_GROUND_M)
        np.minimum.at(cap, hit_b[raised], h[raised] - CAP_BELOW_M)
    over = np.isfinite(cap) & (top > cap)
    thin = over & (cap - ground < MIN_BODY_M)
    cap[~over | thin] = np.nan
    return cap, int(thin.sum()), dmin


def clip_faces(faces: np.ndarray, face_start: np.ndarray, rows: np.ndarray, cap: np.ndarray) -> None:
    """Clamp the z of every roof-face vertex of buildings `rows` to `cap` (in place)."""
    for r in rows:
        lim = float(cap[r])
        for k in range(face_start[r], face_start[r + 1]):
            faces[k] = shapely.transform(
                faces[k], lambda c, lim=lim: np.column_stack([c[:, 0], c[:, 1], np.minimum(c[:, 2], lim)]),
                include_z=True,
            )  # fmt: skip


def apply(lines: pd.DataFrame, bh, dem: Grid, prep, lifted: bool = False) -> dict:
    """Cap the buildings of `prep` (pack.buildings_pack.Prepared) under decks; returns the counters."""
    b = prep.b
    foot = b["fp"].to_numpy()
    ridge = b["ridge_abs"].to_numpy(dtype=float)
    ground = np.fmax(b["base_abs"].to_numpy(dtype=float), b["wall_bottom"].to_numpy(dtype=float))
    cap, thin, dmin = deck_caps(lines, bh, dem, foot, ridge, ground, lifted)
    rows = np.flatnonzero(np.isfinite(cap))
    if len(rows):
        b["ridge_abs"] = np.fmin(ridge, cap)
        b["eave_abs"] = np.fmin(b["eave_abs"].to_numpy(dtype=float), cap)
        clip_faces(prep.faces, prep.face_start, rows, cap)
    under = np.flatnonzero(np.isfinite(dmin))
    big = under[np.argsort(-b["area"].to_numpy()[under])][:6]
    cut = ridge[rows] - cap[rows]
    order = np.argsort(-cut)[:10]
    return {
        "capped_under_decks": len(rows),
        "deck_cap_skipped_too_low": thin,
        "buildings_under_decks": len(under),
        "deck_over_largest_area": [  # id, footprint m2, top above ground m, lowest deck above ground m
            [
                int(b["building_id"].iat[i]),
                round(float(b["area"].iat[i])),
                round(float(ridge[i] - ground[i]), 1),
                round(float(dmin[i] - ground[i]), 1),
            ]
            for i in big
        ],
        "deck_cap_largest": [
            [
                int(b["building_id"].iat[rows[i]]),
                round(float(cut[i]), 1),
                round(float(b["area"].iat[rows[i]])),
            ]
            for i in order
        ],
    }
