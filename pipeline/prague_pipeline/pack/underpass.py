"""Roads under bridge decks: the road runs straight under the deck, and the deck clears a van.

The DTM under a bridge is interpolated from its surroundings (DMR 5G removes the deck but cannot see
the ground below it), so a street through a railway embankment reads as a hump: Seifertova under the
main station throat climbs from 202.4 m to 206.7 m under the tracks and back to 204.2 m. The graded
road followed the hump, the deck sat 2 m above it, and vans drove through the slab (user 2026-12-03).

- `lower_roads_under_decks`: where a graded road passes under a deck (inside its pad, a crossing that
  does not touch the road's own ends), its profile is at most the straight line between the heights
  EXTEND_M before and after the pad. The terrain grading (grading.grade) then cuts the ground to it.
- `road_clearance`: where a road crosses under a deck, the deck top is at least VEHICLE_CLEARANCE_M
  plus the drawn slab depth above the road; a slab plane rises as a whole, any other deck by a bump
  (bridge_lift.merge_clear) that eases at the deck's grade (steeper on a footbridge, which has steps).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from . import bridge_lift, grading
from . import lines as ln

PAD_MARGIN_M = 2.0  # beyond the deck's edge the DTM still shows the embankment
EXTEND_M = 25.0  # the straight line runs from this far outside the pad (past the 2 x 20 m smoothing)
UNDER_MIN_M = 0.3  # a crossing deck less than this above the road (on the DTM hump) is level with it
CLEAR_MIN_M = 1.5  # after straightening, a deck less than this above a road is no bridge over it
VEHICLE_CLEARANCE_M = 4.5  # design headroom under a deck over a road (estimate: a van or a lorry fits)
FOOT_EASE_SLOPE = 0.15  # a footbridge raised over a road climbs this steeply (it has steps)
MAX_NEED_M = 5.0  # more is a wrong match (a deck that is the road's own level), not a low bridge
END_CLEAR_M = 3.0  # a crossing this close to a land end is a road joining the deck
# near a land end the deck is pinned to the ground it lands on: a bigger lift there is a junction road
# under a deck piece at its own level or a lower road whose DTM level is off, not a low bridge (the
# Štefánikův most bridgehead rose 4.1 m and lifted the whole junction, user 2026-12-07). A smaller
# need there lowers the road under the deck instead: even 1.2 m of lift eased from a crossing 10 m off
# the end left the Čechův most deck 1 m above its junction and the trams humped onto it (2026-12-07).
LAND_NEAR_M = 25.0
NEAR_END_MAX_M = 1.5
DIP_FLAT_M = 6.0  # the lowered road is level this far either side of the crossing
DIP_EASE_M = 25.0  # ...and eases back to its own profile over this (shorter near its own ends)
DIP_MIN_EASE_M = 8.0  # a road too short for this ease keeps its profile
STREET_MAX_CLASS = 8  # streets up to living streets get the headroom; a service way under a deck is a
# car park ramp or a station drive (the decks around the main station hall), with its own low headroom


def _decks(lines: pd.DataFrame, bh: ln.BridgeHeights) -> np.ndarray:
    kind = lines["kind"].to_numpy()
    rows = np.flatnonzero(
        lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0) & np.isin(kind, (ln.KIND_ROAD, ln.KIND_RAIL))
    )
    return rows[~np.isin(rows, list(bh.hung))]


def _roads(P: grading.Profiles) -> np.ndarray:
    rail = P.rail if P.rail is not None else np.zeros(len(P), dtype=bool)
    return np.flatnonzero(~rail)


def lower_roads_under_decks(
    P: grading.Profiles | None, lines: pd.DataFrame, bh: ln.BridgeHeights, dem
) -> dict:
    """Straighten graded road profiles through the DTM hump under decks (in place on P.h)."""
    out = {"underpass_roads": 0, "underpass_lower_max_m": 0.0, "underpass_x_z_m": []}
    if P is None or not len(P):
        return out
    rows = _decks(lines, bh)
    if not len(rows):
        return out
    geoms = lines["geometry"].to_numpy()[rows]
    pads = shapely.buffer(geoms, lines["width_m"].to_numpy(dtype=float)[rows] / 2 + PAD_MARGIN_M)
    tree = shapely.STRtree(pads)
    deck_ends = shapely.STRtree(np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)]))
    for i in _roads(P):
        g = P.geoms[i]
        hit = tree.query(g, predicate="intersects")
        if not len(hit):
            continue
        length = float(P.length[i])
        inside = shapely.intersection(g, shapely.union_all(pads[hit]))
        parts = shapely.get_parts(shapely.line_merge(inside)) if not inside.is_empty else []
        seg = P.h[P.start[i] : P.start[i] + P.count[i]]
        s = np.minimum(np.arange(len(seg)) * grading.STEP_M, length)
        lowered = 0.0
        for part in parts:
            if part.geom_type != "LineString" or part.length < 1.0:
                continue
            a, b = sorted(shapely.line_locate_point(g, shapely.get_point(part, [0, -1])).tolist())
            # a road ending under a deck joins it where a deck ends there; otherwise it ends at a junction
            # in the underpass (a footbridge's pad over the next street) and keeps its own end height
            near = grading.DECK_JOIN_M
            joins = [
                len(deck_ends.query(shapely.get_point(g, k), predicate="dwithin", distance=near))
                for k, end in ((0, a < 0.5), (-1, b > length - 0.5))
                if end
            ]
            if any(joins):
                continue
            over = hit[shapely.crosses(geoms[hit], part)]
            if not len(over):
                continue  # the road runs beside the deck, not under it
            mid = g.interpolate((a + b) / 2)
            k = int(over[int(np.argmin(shapely.distance(geoms[over], mid)))])
            deck = float(bh.heights(int(rows[k]), np.array([[mid.x, mid.y]]), dem)[0])
            here = float(np.interp((a + b) / 2, s, seg))
            if not np.isfinite(deck) or deck - here < UNDER_MIN_M:
                continue
            a0, b0 = max(a - EXTEND_M, 0.0), min(b + EXTEND_M, length)
            h0, h1 = np.interp([a0, b0], s, seg)
            span = (s >= a0) & (s <= b0)
            line = h0 + (h1 - h0) * (s[span] - a0) / max(b0 - a0, 1e-6)
            drop = seg[span] - np.minimum(seg[span], line)
            if drop.max() > 0.05:
                seg[span] -= drop
                lowered = max(lowered, float(drop.max()))
                if len(out["underpass_x_z_m"]) < 20:
                    out["underpass_x_z_m"].append([round(mid.x), round(mid.y), round(float(drop.max()), 1)])
        if lowered > 0:
            out["underpass_roads"] += 1
            out["underpass_lower_max_m"] = max(out["underpass_lower_max_m"], round(lowered, 2))
    return out


def _dip(P: grading.Profiles, i: int, at: float, need: float) -> bool:
    """Lower graded road `i` by `need` around `along` = `at`, level over +-DIP_FLAT_M and easing back
    (smoothstep) over DIP_EASE_M, shortened to stay inside the road; False when the road is too short."""
    length = float(P.length[i])
    ease = min(DIP_EASE_M, at - DIP_FLAT_M, length - at - DIP_FLAT_M)
    if ease < DIP_MIN_EASE_M:
        return False
    seg = P.h[P.start[i] : P.start[i] + P.count[i]]
    s = np.minimum(np.arange(len(seg)) * grading.STEP_M, length)
    t = np.clip((DIP_FLAT_M + ease - np.abs(s - at)) / ease, 0.0, 1.0)
    seg -= need * t * t * (3.0 - 2.0 * t)
    return True


def road_clearance(P: grading.Profiles | None, lines: pd.DataFrame, bh: ln.BridgeHeights, dem) -> dict:
    """Raise decks that pass less than VEHICLE_CLEARANCE_M + slab depth over a graded road."""
    out = {"road_clearance_groups": 0, "road_clearance_max_m": 0.0, "road_clearance_x_z_m": []}
    if P is None or not len(P):
        return out
    rows = _decks(lines, bh)
    if not len(rows):
        return out
    all_geoms = lines["geometry"].to_numpy()
    geoms = all_geoms[rows]
    tree = shapely.STRtree(geoms)
    kind = lines["kind"].to_numpy()
    cls = lines["cls"].to_numpy()
    need_at: dict[int, list[tuple[float, float, float]]] = {}
    for i in _roads(P):
        if P.row is not None and int(cls[P.row[i]]) > STREET_MAX_CLASS:
            continue
        g = P.geoms[i]
        for k in tree.query(g, predicate="crosses").tolist():
            row = int(rows[k])
            gid = int(bh.group[row])
            pts = shapely.get_coordinates(shapely.intersection(g, geoms[k]))
            if (
                not len(pts)
                or np.sqrt(((bh.ends[gid][0][None] - pts[:, None]) ** 2).sum(axis=2)).min() < END_CLEAR_M
            ):
                continue
            along = shapely.line_locate_point(g, shapely.points(pts))
            road = grading.profile_height(P, np.full(len(pts), i), along)
            top = bh.heights(row, pts, dem) + ln.DECK_LIFT_M
            need = road + VEHICLE_CLEARANCE_M + bridge_lift.DECK_DEPTH_M - top
            ok = (top - road >= CLEAR_MIN_M) & (need > 0.05) & (need <= MAX_NEED_M)
            to_end = np.sqrt(((bh.ends[gid][0][None] - pts[:, None]) ** 2).sum(axis=2)).min(axis=1)
            ok &= (to_end > LAND_NEAR_M) | (need <= NEAR_END_MAX_M)
            near = ok & (to_end <= LAND_NEAR_M)
            for a, n in zip(along[near], need[near], strict=True):
                lowered = _dip(P, i, float(a), float(n))
                out["road_clearance_lowered"] = out.get("road_clearance_lowered", 0) + int(lowered)
            for (x, z), n in zip(pts[ok & ~near], need[ok & ~near], strict=True):
                need_at.setdefault(gid, []).append((float(x), float(z), float(n)))
    for gid, items in need_at.items():
        arr = np.array(items)
        if gid in bh.planes:
            a, b, c = bh.planes[gid]
            bh.planes[gid] = (a + float(arr[:, 2].max()), b, c)
        else:
            members = np.flatnonzero(bh.group == gid)
            foot = bool(((kind[members] == ln.KIND_ROAD) & (cls[members] > bridge_lift.MAX_ROAD_CLASS)).all())
            slope = np.full(len(arr), FOOT_EASE_SLOPE if foot else bridge_lift.EASE_SLOPE)
            bridge_lift.merge_clear(bh, gid, arr[:, :2], arr[:, 2], slope)
        out["road_clearance_groups"] += 1
        out["road_clearance_max_m"] = max(out["road_clearance_max_m"], round(float(arr[:, 2].max()), 2))
        if len(out["road_clearance_x_z_m"]) < 20:
            j = int(np.argmax(arr[:, 2]))
            out["road_clearance_x_z_m"].append(
                [round(arr[j, 0]), round(arr[j, 1]), round(float(arr[j, 2]), 1)]
            )
    return out
