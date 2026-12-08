"""Bridge decks over buildings: the deck height comes from its land ends (lines.BridgeHeights), so a
long viaduct can sag below a building standing under it (a restaurant under the Florenc flyover
showed its roof through the road). Where a car or rail deck passes over a building, the deck is
raised to clear the roof, with a smooth bump that fades out towards the land ends.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid

SAMPLE_M = 5.0  # deck sample spacing when looking for buildings below
CLEAR_M = 1.0  # deck stays this far above a roof below it
SPREAD_M = 120.0  # a lift fades out linearly over this distance along the deck
END_TAPER_M = 40.0  # ...and to nothing at the land ends, so the deck still meets the road
MAX_LIFT_M = 12.0  # a larger gap means a wrong match (a building the bridge enters), not a sag
MAX_ROAD_CLASS = 9  # roads up to service ways (footbridges into malls are left alone)


def lift_profile(xz: np.ndarray, ends: np.ndarray, at: np.ndarray, need: np.ndarray) -> np.ndarray:
    """Lift (m) at deck points `xz`: the largest needed lift, fading with distance from where it is
    needed and with nearness to the land ends."""
    d = np.sqrt(((xz[:, None, :] - at[None, :, :]) ** 2).sum(axis=2))
    lift = (need[None, :] * np.clip(1.0 - d / SPREAD_M, 0.0, 1.0)).max(axis=1)
    to_end = np.sqrt(((xz[:, None, :] - ends[None, :, :]) ** 2).sum(axis=2)).min(axis=1)
    return lift * np.clip(to_end / END_TAPER_M, 0.0, 1.0)


def _samples(geoms: np.ndarray) -> np.ndarray:
    out = []
    for g in geoms:
        n = max(int(np.ceil(g.length / SAMPLE_M)), 1)
        pts = shapely.line_interpolate_point(g, np.linspace(0.0, g.length, n + 1))
        out.append(np.column_stack([shapely.get_x(pts), shapely.get_y(pts)]))
    return np.vstack(out) if out else np.zeros((0, 2))


def building_lifts(lines: pd.DataFrame, bh, dem: Grid, foot: np.ndarray, top: np.ndarray) -> dict[str, int]:
    """Fill bh.lifts. `foot`: building footprints in the scene frame; `top`: their roof tops (m Bpv)."""
    tree = shapely.STRtree(foot)
    kind = lines["kind"].to_numpy()
    cls = lines["cls"].to_numpy()
    car = (kind == 1) | ((kind == 0) & (cls <= MAX_ROAD_CLASS))
    car &= ~np.isin(np.arange(len(lines)), list(getattr(bh, "hung", {})))  # hung decks follow their host
    counts = {"bridge_groups_lifted": 0, "bridge_max_lift_cm": 0}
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
        h = bh.heights(int(rows[0]), xz[hit_p], dem, lift=False)
        need = top[hit_b] + CLEAR_M - h
        ok = (need > 0) & (need <= MAX_LIFT_M)
        if not ok.any():
            continue
        bh.lifts[int(gid)] = (xz[hit_p][ok], need[ok])
        counts["bridge_groups_lifted"] += 1
        counts["bridge_max_lift_cm"] = max(counts["bridge_max_lift_cm"], int(need[ok].max() * 100))
    return counts


# Clearance over buildings that cannot be capped (the main-station hall under the Magistrála) ---------
DECK_DEPTH_M = 1.2  # slab thickness the renderer draws below the deck top (ribbon-mesh.ts DECK_DEPTH)
CLEARANCE_M = 0.6  # between the roof and the underside of the slab
CAP_BELOW_M = 0.6  # a roof within this of the deck top is a violation (deck_caps.py)
EASE_SLOPE = 0.025  # the deck eases back to its own profile at 2.5 %
MAX_NEED_M = 14.0  # a larger gap is a wrong match (a tower the deck enters), not a low deck
DECK_LIFT_M = 0.25
END_STEP_M = 0.5  # a clearance may lift a land end this much at most


def clearance_profile(
    xz: np.ndarray, at: np.ndarray, need: np.ndarray, slope: np.ndarray | None = None
) -> np.ndarray:
    """Extra deck height (m) at `xz`: the full `need` at each point `at`, easing by `slope` (default
    EASE_SLOPE) per metre of distance (never reduced inside the crossed span, which holds all the points)."""
    d = np.sqrt(((xz[:, None, :] - at[None, :, :]) ** 2).sum(axis=2))
    k = EASE_SLOPE if slope is None else slope[None, :]
    return np.clip(need[None, :] - k * d, 0.0, None).max(axis=1)


def merge_clear(bh, gid: int, at: np.ndarray, need: np.ndarray, slope: np.ndarray | None = None) -> None:
    """Add clearance points to a group; `need` is on top of the clearance the group already has."""
    slope = np.full(len(at), EASE_SLOPE) if slope is None else slope
    if gid in bh.clear:
        old = bh.clear[gid]
        old_slope = old[2] if len(old) > 2 else np.full(len(old[0]), EASE_SLOPE)
        need = need + clearance_profile(at, *old)
        at, need = np.vstack([old[0], at]), np.concatenate([old[1], need])
        slope = np.concatenate([old_slope, slope])
    bh.clear[gid] = (at, need, slope)


def building_clearance(lines: pd.DataFrame, bh, dem: Grid, foot: np.ndarray, top: np.ndarray) -> dict:
    """Fill bh.clear for decks that still pass within CAP_BELOW_M of a roof (or through it) after capping
    and the sag lift; the deck rises to roof + CLEARANCE_M + slab depth over the whole footprint."""
    tree = shapely.STRtree(foot)
    kind = lines["kind"].to_numpy()
    cls = lines["cls"].to_numpy()
    car = (kind == 1) | ((kind == 0) & (cls <= MAX_ROAD_CLASS))
    car &= ~np.isin(np.arange(len(lines)), list(getattr(bh, "hung", {})))  # hung decks follow their host
    out = {"clearance_groups": 0, "clearance_buildings": [], "clearance_skipped_wrong_match": 0}
    touched: dict[int, float] = {}
    before: dict[int, float] = {}  # lowest deck top (m Bpv) over each touched footprint, before
    spans: dict[int, list[tuple[int, np.ndarray, np.ndarray]]] = {}
    for gid in np.unique(bh.group[bh.group >= 0]):
        rows = np.flatnonzero((bh.group == gid) & car)
        if not len(rows):
            continue
        xz = _samples(lines["geometry"].to_numpy()[rows])
        hit_p, hit_b = tree.query(shapely.points(xz), predicate="within") if len(xz) else ([], [])
        if not len(hit_p):
            continue
        pts = xz[hit_p]
        deck_top = bh.heights(int(rows[0]), pts, dem) + DECK_LIFT_M
        viol = top[hit_b] + CAP_BELOW_M > deck_top
        need = top[hit_b] + CLEARANCE_M + DECK_DEPTH_M - deck_top
        wrong = viol & (need > MAX_NEED_M)
        out["clearance_skipped_wrong_match"] += len(np.unique(hit_b[wrong]))
        # a rise the deck cannot reach from its land end at the easing grade would leave the end standing
        # over the line going on: the viaduct by Bubny ended 8 m over its track, a building mapped across
        # the tracks at its end (user 2026-12-07). Such a building is not under the deck.
        to_end = np.sqrt(((pts[:, None, :] - bh.ends[gid][0][None, :, :]) ** 2).sum(axis=2)).min(axis=1)
        near_end = viol & ~wrong & (need > EASE_SLOPE * to_end + END_STEP_M)
        out["clearance_skipped_near_land_end"] = out.get("clearance_skipped_near_land_end", 0) + len(
            np.unique(hit_b[near_end])
        )
        ok = viol & ~wrong & ~near_end
        if not ok.any():
            continue
        # the crossed span runs to the footprint edge: put the need there too, so it is not eased inside it
        edge_pts, edge_need = [], []
        deck = shapely.union_all(lines["geometry"].to_numpy()[rows])
        for b in np.unique(hit_b[ok]).tolist():
            c = shapely.get_coordinates(shapely.intersection(deck, shapely.boundary(foot[b])))
            edge_pts.append(c)
            edge_need.append(np.full(len(c), float(need[ok][hit_b[ok] == b].max())))
        at = np.vstack([pts[ok], *edge_pts])
        nd = np.concatenate([need[ok], *edge_need])
        merge_clear(bh, int(gid), at, nd)
        out["clearance_groups"] += 1
        for b, n, dt in zip(hit_b[ok].tolist(), need[ok].tolist(), deck_top[ok].tolist(), strict=True):
            touched[b] = max(touched.get(b, 0.0), n)
            before[b] = min(before.get(b, np.inf), dt)
        spans.setdefault(int(gid), []).append((int(rows[0]), pts[ok], hit_b[ok]))
    after: dict[int, float] = {}
    step = 0.0
    for gid, items in spans.items():
        step = max(step, float(clearance_profile(bh.ends[gid][0], *bh.clear[gid]).max()))
        for row, p, bid in items:
            h = bh.heights(row, p, dem) + DECK_LIFT_M
            for b in np.unique(bid).tolist():
                after[b] = min(after.get(b, np.inf), float(h[bid == b].min()))
    out["clearance_buildings"] = len(touched)
    out["clearance_max_step_at_land_end_m"] = round(step, 2)
    big = sorted(touched, key=lambda b: -float(shapely.area(foot[b])))[:5]
    out["clearance_largest_area"] = [  # id row, footprint m2, roof (m Bpv), deck top before, after, x, z
        [
            int(b),
            round(float(shapely.area(foot[b]))),
            round(float(top[b]), 1),
            round(before[b], 1),
            round(after.get(b, float("nan")), 1),
            round(float(shapely.centroid(foot[b]).x)),
            round(float(shapely.centroid(foot[b]).y)),
        ]
        for b in big
    ]
    out["clearance_max_m"] = round(max(touched.values()), 1) if touched else 0.0
    return out
