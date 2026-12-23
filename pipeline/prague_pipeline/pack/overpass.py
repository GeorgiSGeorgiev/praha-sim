"""Short decks where a ground line crosses a cutting that holds another line well below it.

At the Čechův most bridgehead (user report 2026-12-07) the tram curve onto the bridge passes over
the lower embankment road where it leaves its tunnel; OSM maps neither a bridge nor a longer tunnel
there, and the 2 m DMR 5G shows the road's 4.5 m cutting right under the tracks. A height field
cannot hold both levels, so the trams dipped into the cutting. Rule: where two ground lines cross,
the DEM at the crossing lies at least RISE_M below the upper line on both sides of the lower line's
corridor (at `half width + PROBE_M` along the upper line), and the lower line runs level through the
crossing (within LEVEL_M over PROBE_M each way), the upper line becomes a bridge deck over the lower
corridor plus SPAN_PAD_M each side (OSM layer + 1). Its height then comes from the deck's land ends
(lines.BridgeHeights), and the cutting stays open beneath it.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
import shapely.ops

from ..terrain import Grid
from .terrain_tiles import sample_dem

RISE_M = 3.0
LEVEL_M = 1.5
PROBE_M = 6.0
SPAN_PAD_M = 2.0
MIN_PART_M = 1.0
LOW_REACH_M = 10.0  # the lower line's level: its lowest ground this far either side of the land end
# a lower line ending this close to the land end at less than RISE_M below it starts at grade at the
# bridgehead and ramps down from it (the Letná tunnel road at Štefánikův most): it passes under nothing
AT_GRADE_M = 15.0


def _split(g, s0: float, s1: float) -> list:
    """Parts of line g before s0, between s0 and s1, after s1 (arc length; empty parts are None)."""
    L = g.length
    cuts = [0.0, max(s0, 0.0), min(s1, L), L]
    out = []
    for a, b in zip(cuts[:-1], cuts[1:], strict=True):
        out.append(shapely.ops.substring(g, a, b) if b - a >= MIN_PART_M else None)
    return out


def span_cuttings(lines: pd.DataFrame, dem: Grid) -> tuple[pd.DataFrame, dict]:
    """Lines with the spans over cuttings split off as bridge decks; counters."""
    kind = lines["kind"].to_numpy()
    ground = np.isin(kind, (0, 1)) & ~lines["bridge"].to_numpy(dtype=bool)
    if "underpass" in lines:
        ground &= ~lines["underpass"].to_numpy(dtype=bool)
    rows = np.flatnonzero(ground)
    geoms = lines["geometry"].to_numpy()
    half = lines["width_m"].to_numpy(dtype=float) / 2
    tree = shapely.STRtree(geoms[rows])
    a_i, b_i = tree.query(geoms[rows], predicate="crosses")
    spans: dict[int, list[tuple[float, float]]] = {}
    sample = []
    for ia, ib in zip(a_i, b_i, strict=True):
        up, lo = rows[ia], rows[ib]
        if up == lo:
            continue
        gu, gl = geoms[up], geoms[lo]
        for p in shapely.get_parts(shapely.intersection(gu, gl)):
            if p.geom_type != "Point":
                continue
            su, sl = gu.project(p), gl.project(p)
            reach = half[lo] + PROBE_M
            if su - reach < 0 or su + reach > gu.length:
                continue
            pu = [gu.interpolate(su - reach), gu.interpolate(su + reach)]
            pl = [gl.interpolate(max(sl - PROBE_M, 0.0)), gl.interpolate(min(sl + PROBE_M, gl.length))]
            pts = [p, *pu, *pl]
            h = sample_dem(dem, np.array([q.x for q in pts]), np.array([q.y for q in pts]))
            hx, hu, hl = h[0], h[1:3], h[3:5]
            if np.min(hu) - hx >= RISE_M and np.max(np.abs(hl - hx)) <= LEVEL_M:
                pad = half[lo] + SPAN_PAD_M
                spans.setdefault(int(up), []).append((su - pad, su + pad))
                if len(sample) < 10:
                    sample.append([round(p.x), round(p.y), round(float(np.min(hu) - hx), 1)])
    if not spans:
        return lines, {"overpasses": 0}
    return _apply(lines, spans), {"overpasses": len(spans), "overpass_sample": sample}


def extend_decks(lines: pd.DataFrame, dem: Grid) -> tuple[pd.DataFrame, dict]:
    """Bridge decks whose land end lies over a lower line (a road leaving its tunnel under the
    bridgehead) continue along the ground lines leaving that end until they clear its corridor."""
    kind = lines["kind"].to_numpy()
    geoms = lines["geometry"].to_numpy()
    half = lines["width_m"].to_numpy(dtype=float) / 2
    bridge = lines["bridge"].to_numpy(dtype=bool)
    low_rows = np.flatnonzero(np.isin(kind, (0, 1)) & ~bridge)
    deck_rows = np.flatnonzero(np.isin(kind, (0, 1)) & bridge)
    if not len(low_rows) or not len(deck_rows):
        return lines, {"decks_extended": 0}
    low_tree = shapely.STRtree(geoms[low_rows])
    starts = shapely.get_point(geoms[low_rows], 0)
    ends = shapely.get_point(geoms[low_rows], -1)
    end_tree = shapely.STRtree(np.concatenate([starts, ends]))
    deck_pts = np.concatenate(
        [shapely.get_point(geoms[deck_rows], 0), shapely.get_point(geoms[deck_rows], -1)]
    )
    spans: dict[int, list[tuple[float, float]]] = {}
    for p in deck_pts:
        # the lower lines passing close under this land end
        near = low_rows[low_tree.query(p, predicate="dwithin", distance=float(half.max()) + SPAN_PAD_M)]
        hd = float(sample_dem(dem, np.array([p.x]), np.array([p.y]))[0])
        under = []
        for lo in near:
            d = shapely.distance(p, geoms[lo])
            if d > half[lo] + SPAN_PAD_M:
                continue
            e0, e1 = shapely.get_point(geoms[lo], 0), shapely.get_point(geoms[lo], -1)
            d0, d1 = shapely.distance(e0, p), shapely.distance(e1, p)
            if min(d0, d1) < 0.5:
                continue
            near_end = [e for e, d in ((e0, d0), (e1, d1)) if d < AT_GRADE_M]
            if near_end:
                he = sample_dem(dem, shapely.get_x(near_end), shapely.get_y(near_end))
                if float(np.max(he)) > hd - RISE_M:  # it starts at the bridgehead's own level
                    continue
            q = geoms[lo].interpolate(geoms[lo].project(p))
            under.append((lo, q))
        if not under:
            continue
        # ground lines leaving this land end
        n_start = len(low_rows)
        for k in end_tree.query(p, predicate="dwithin", distance=0.5):
            r = low_rows[k % n_start]
            at_start = k < n_start
            g = geoms[r]
            if any(r == lo for lo, _ in under):
                continue
            # walk along until clear of every lower corridor under the land end
            s_clear = None
            for s in np.arange(1.0, min(g.length, 40.0), 1.0):
                q = g.interpolate(s if at_start else g.length - s)
                if all(shapely.distance(q, geoms[lo]) > half[lo] + half[r] + SPAN_PAD_M for lo, _ in under):
                    s_clear = s
                    break
            if s_clear is None:
                continue
            # the lower line's own level: the lowest ground along it near the land end (over a
            # tunnel the DEM shows the hill above it, at the mouth the road)
            low = np.inf
            for lo, q in under:
                s0 = geoms[lo].project(q)
                ss = np.clip(np.arange(s0 - LOW_REACH_M, s0 + LOW_REACH_M + 0.1, 2.0), 0.0, geoms[lo].length)
                pts = shapely.line_interpolate_point(geoms[lo], ss)
                low = min(low, float(np.min(sample_dem(dem, shapely.get_x(pts), shapely.get_y(pts)))))
            if hd - low < RISE_M:
                continue
            iv = (0.0, s_clear) if at_start else (g.length - s_clear, g.length)
            spans.setdefault(int(r), []).append(iv)
    if not spans:
        return lines, {"decks_extended": 0}
    sample = [
        [round(c[0]), round(c[1])] for c in (shapely.get_coordinates(geoms[r])[0] for r in list(spans)[:30])
    ]
    return _apply(lines, spans), {"decks_extended": len(spans), "decks_extended_sample": sample}


HANG_REACH_M = 8.0  # a deck's land end over ground RISE_M lower that rises to its top within this ...
HANG_LAND_M = 1.0  # ... (to this under the top) continues as a deck to where it does, plus SPAN_PAD_M,
LINK_M = 8.0  # a ground line at most this long from deck to deck is deck too
HANG_SHEER_M = 4.0  # ... when the rise is sheer (a quay wall): all of it within this (a ramp is not)


def land_hanging_ends(lines: pd.DataFrame, dem: Grid) -> tuple[pd.DataFrame, dict]:
    """Bridge decks ending over a lower quay continue to the wall top they land on. OSM ended the
    Palackého most deck 4 m out over Náplavka: the ground tram lines went on from there at the deck's
    height, and their graded band stood as a mound on the quay under the bridge (user 2026-12-08)."""
    kind = lines["kind"].to_numpy()
    geoms = lines["geometry"].to_numpy()
    bridge = lines["bridge"].to_numpy(dtype=bool)
    low_rows = np.flatnonzero(np.isin(kind, (0, 1)) & ~bridge)
    deck_rows = np.flatnonzero(np.isin(kind, (0, 1)) & bridge)
    if not len(low_rows) or not len(deck_rows):
        return lines, {"decks_landed": 0}
    n = len(low_rows)
    end_tree = shapely.STRtree(
        np.concatenate([shapely.get_point(geoms[low_rows], 0), shapely.get_point(geoms[low_rows], -1)])
    )
    deck_pts = np.concatenate(
        [shapely.get_point(geoms[deck_rows], 0), shapely.get_point(geoms[deck_rows], -1)]
    )
    spans: dict[int, list[tuple[float, float]]] = {}
    sample = []
    ss = np.arange(0.0, HANG_REACH_M + 0.1, 1.0)
    for p in deck_pts:
        for k in end_tree.query(p, predicate="dwithin", distance=0.5):
            r = low_rows[k % n]
            at_start = k < n
            g = geoms[r]
            s_on = ss[ss <= g.length]
            q = shapely.line_interpolate_point(g, s_on if at_start else g.length - s_on)
            h = sample_dem(dem, shapely.get_x(q), shapely.get_y(q))
            if len(h) < 3 or not np.isfinite(h).all():
                continue
            top = float(h.max())
            if top - h[0] < RISE_M:
                continue
            land = float(s_on[np.argmax(h >= top - HANG_LAND_M)])
            foot = float(s_on[len(h) - 1 - np.argmax((h <= h[0] + 0.5)[::-1])])  # last sample at the foot
            if land - foot > HANG_SHEER_M or land + SPAN_PAD_M > g.length - 0.5:
                continue
            s_land = land + SPAN_PAD_M
            spans.setdefault(int(r), []).append((0.0, s_land) if at_start else (g.length - s_land, g.length))
            if len(sample) < 20:
                sample.append([round(p.x), round(p.y), round(top - float(h[0]), 1), round(s_land, 1)])
    # a short ground piece between two decks is deck too: the 3 m road stub joining two decks at the
    # Palackého most east end, out over Náplavka, was graded at deck height and banked a mound there
    deck_tree = shapely.STRtree(geoms[deck_rows])
    links = 0
    for r in low_rows:
        g = geoms[r]
        if g.length > LINK_M or int(r) in spans:
            continue
        ends = (shapely.get_point(g, 0), shapely.get_point(g, -1))
        if all(len(deck_tree.query(e, predicate="dwithin", distance=0.5)) for e in ends):
            spans[int(r)] = [(0.0, g.length)]
            links += 1
    if not spans:
        return lines, {"decks_landed": 0, "deck_links": 0}
    return _apply(lines, spans), {
        "decks_landed": len(spans) - links,
        "decks_landed_sample": sample,
        "deck_links": links,
    }


FULL_FALL_M = 1.5  # ground this far under a deck's landing, somewhere across its width, does not carry it
FULL_LAND_M = 0.6  # ... carried again where the ground is within this of the top over the whole width
FULL_MAX_CLASS = 9  # streets and service ways; a footway lands on stairs
FULL_REACH_M = 10  # ... at most this far on (whole metres); a line along an embankment never is
FULL_EDGE_M = 0.8  # the width is looked at this far beyond the edge


def land_full_width(lines: pd.DataFrame, dem: Grid) -> tuple[pd.DataFrame, dict]:
    """A deck goes on until the ground carries the line's whole width. OSM ends a bridge where its axis
    meets the abutment, often at an angle: the ramp onto Hlávkův most ended with the DEM 2.9 m lower
    under its outer edge, so the road broke off and dipped (user 2026-12-22)."""
    kind, cls = lines["kind"].to_numpy(), lines["cls"].to_numpy()
    geoms = lines["geometry"].to_numpy()
    half = lines["width_m"].to_numpy(dtype=float) / 2
    bridge = lines["bridge"].to_numpy(dtype=bool)
    ground = np.flatnonzero(~bridge & ((kind == 1) | ((kind == 0) & (cls <= FULL_MAX_CLASS))))
    decks = np.flatnonzero(np.isin(kind, (0, 1)) & bridge)
    out: dict = {"decks_landed_full_width": 0}
    if not len(ground) or not len(decks):
        return lines, out
    tree = shapely.STRtree(
        np.concatenate([shapely.get_point(geoms[decks], 0), shapely.get_point(geoms[decks], -1)])
    )
    spans: dict[int, list[tuple[float, float]]] = {}
    found = []
    for at_start in (True, False):
        ends = shapely.get_point(geoms[ground], 0 if at_start else -1)
        for k in np.unique(tree.query(ends, predicate="dwithin", distance=0.3)[0]).tolist():
            r = int(ground[k])
            g = geoms[r]
            s = np.arange(0.0, min(g.length - 1.0, FULL_REACH_M + 2) + 0.1, 1.0)
            if len(s) < 3:
                continue
            at = s if at_start else g.length - s
            a = shapely.get_coordinates(shapely.line_interpolate_point(g, np.clip(at - 0.5, 0, g.length)))
            b = shapely.get_coordinates(shapely.line_interpolate_point(g, np.clip(at + 0.5, 0, g.length)))
            u = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]
            n = np.column_stack([-u[:, 1], u[:, 0]]) * (half[r] + FULL_EDGE_M)
            mid = (a + b) / 2
            h = np.array([sample_dem(dem, q[:, 0], q[:, 1]) for q in (mid, mid + n, mid - n)])
            if not np.isfinite(h).all():
                continue
            fall = h[0, : FULL_REACH_M - 1].max() - h.min(axis=0)
            lands = np.flatnonzero((fall[:-1] < FULL_LAND_M) & (fall[1:] < FULL_LAND_M))
            if fall[0] < FULL_FALL_M or not len(lands) or lands[0] > FULL_REACH_M:
                continue
            e = float(max(s[lands[0]], 1.0))
            spans.setdefault(r, []).append((0.0, e) if at_start else (g.length - e, g.length))
            found.append([round(float(fall[0]), 1), round(ends[k].x), round(ends[k].y), e])
    if not spans:
        return lines, out
    out["decks_landed_full_width"] = len(found)
    out["decks_landed_full_width_fall_x_z_m"] = sorted(found, reverse=True)[:30]
    return _apply(lines, spans), out


def _apply(lines: pd.DataFrame, spans: dict[int, list[tuple[float, float]]]) -> pd.DataFrame:
    geoms = lines["geometry"].to_numpy()
    keep = np.ones(len(lines), dtype=bool)
    new_rows = []
    for r, ivs in spans.items():
        s0, s1 = min(a for a, _ in ivs), max(b for _, b in ivs)
        parts = _split(geoms[r], s0, s1)
        if parts[1] is None:
            continue
        keep[r] = False
        row = lines.iloc[r]
        for k, part in enumerate(parts):
            if part is None:
                continue
            nr = row.copy()
            nr["geometry"] = part
            if k == 1:
                nr["bridge"] = True
                nr["layer"] = int(row.get("layer", 0)) + 1
            if "portal_start" in nr and k > 0:
                nr["portal_start"] = False
            if "portal_end" in nr and k < 2:
                nr["portal_end"] = False
            new_rows.append(nr)
    return pd.concat([lines[keep], pd.DataFrame(new_rows)], ignore_index=True)
