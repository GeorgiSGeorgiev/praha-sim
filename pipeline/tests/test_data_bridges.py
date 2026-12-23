"""Bridges and walls in built 14_pack tiles, third round (run with -m data; user 2026-12-08):
- open ground inside a bridge: a gap between its lanes, inside the railing, with the water showing
  through (Jiráskův most bridgehead);
- hillside before a wall's foot: the ground in front of a wall rising towards its top (wall ends
  under Letná);
- ground over a deck: the drawn ground standing above a bridge deck (the quay wall's ends beside the
  Palackého most deck).
Each lists its worst spots with scene coordinates.
"""

from __future__ import annotations

import numpy as np
import pytest
import shapely
from helpers import area_params
from test_data_finish import _deck_h, _deck_pads, _tile_lines
from test_data_ground import _ground
from test_data_shape import _own, _report
from test_data_walls import WALL_MIN_M, _along, _planned

from prague_pipeline.pack.lines import FLAG_BRIDGE

pytestmark = pytest.mark.data
params = area_params("14_pack")

BARE_CLOSE_M = 1.5  # gaps up to twice this between decks at one level lie inside a bridge (deck_outline)
BARE_MIN_M2 = 2.0
BARE_THIN_M = 0.4  # thinner on average: the edge of a pad, not a hole
BARE_LEVEL_M = 1.5
ALLOWED_BARE = 4  # (ratchet; pilot 2026-12-08: 3, 5-9 m2: Palackého east end, -1110,-2556, 1546,2381)
FOOT_OFF_M = (2.0, 4.0, 6.0)  # in front of a wall's foot, on its lower side
FOOT_MAX_M = 1.0  # the ground there stands at most this over the foot ...
FOOT_SHARE = 0.25  # ... or this share of the wall's height
ALLOWED_FOOT = 0.03  # share of samples (ratchet)
OVER_DECK_M = 0.3  # drawn ground this far over a deck covers it
OVER_DECK_CLUSTER_M = 15.0
ALLOWED_OVER_DECK = 60  # clusters (ratchet)


@params
def test_no_open_ground_inside_a_bridge(area):
    """Every gap up to 2 x BARE_CLOSE_M between decks at one level is paved (slab kind 5): the outline
    railing goes round it, so water or ground showing there is a hole in the bridge."""
    g = _ground(area)
    pads = _deck_pads(g)
    if not pads:
        pytest.skip(f"no decks in {area}")
    polys = [p[3] for p in pads]
    for _key, _kind, _cls, flags, _w, xz, _h in _tile_lines(g, (5,)):
        if flags & FLAG_BRIDGE and len(xz) >= 3:
            polys.append(shapely.make_valid(shapely.Polygon(xz)))
    deck = shapely.union_all(polys)
    closed = shapely.buffer(
        shapely.buffer(deck, BARE_CLOSE_M, join_style="mitre"), -BARE_CLOSE_M, join_style="mitre"
    )
    tree = shapely.STRtree([p[3] for p in pads])
    holes = []
    for part in shapely.get_parts(shapely.difference(closed, deck)):
        if (
            part.geom_type != "Polygon"
            or part.area < BARE_MIN_M2
            or 2 * part.area / part.length < BARE_THIN_M
        ):
            continue
        c = shapely.point_on_surface(part)
        near = tree.query(c, predicate="dwithin", distance=2 * BARE_CLOSE_M + 0.5)
        hs = [float(_deck_h(pads[j], np.array([[c.x, c.y]]))[0]) for j in near]
        if len(hs) >= 2 and max(hs) - min(hs) < BARE_LEVEL_M:
            holes.append((part.area, c.x, c.y))
    assert len(holes) <= ALLOWED_BARE, _report(holes, f"{len(holes)} open holes inside bridges (m2)")


@params
def test_paving_inside_a_bridge_does_not_cross_itself(area):
    """A paved ring that folds over itself on the tile grid is drawn with a hole (35 of 245 did)."""
    rings = [xz for _k, _n, cls, _f, _w, xz, _h in _tile_lines(_ground(area), (5,)) if cls == 1]
    if not rings:
        pytest.skip(f"no paving in {area}")
    bad = [xz.mean(axis=0) for xz in rings if not shapely.Polygon(xz).is_valid]
    assert not bad, f"{len(bad)} of {len(rings)} paved rings cross themselves, e.g. at {np.round(bad[:5])}"


@params
def test_ground_before_a_wall_is_level_with_its_foot(area):
    """On a wall's lower side, 2-6 m out, the drawn ground stands at its foot: the hill does not go on
    in front of it (the ends of walls under Letná lifted triangles of hillside before the foot)."""
    g = _ground(area)
    bad, total = [], 0
    for a in _planned(area):
        ls = shapely.LineString(a[:, :2])
        cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(a[:, :2], axis=0).T))]
        p, d = _along(ls, 2.0, 6.0)
        if not len(p):
            continue
        at = shapely.line_locate_point(ls, shapely.points(p))
        top, bot = np.interp(at, cum, a[:, 2]), np.interp(at, cum, a[:, 3])
        ok = top - bot >= WALL_MIN_M
        left = np.column_stack([-d[:, 1], d[:, 0]])  # the upper side
        for off in FOOT_OFF_M:
            q = p - left * off
            over = g.at(q[:, 0], q[:, 1]) - bot
            hit = ok & (over > FOOT_MAX_M) & (over > FOOT_SHARE * (top - bot))
            total += int(ok.sum())
            bad += [(float(over[i]), q[i, 0], q[i, 1]) for i in np.flatnonzero(hit)]
    if not total:
        pytest.skip(f"no walls in {area}")
    assert len(bad) <= ALLOWED_FOOT * total, _report(
        bad, f"{len(bad)} of {total} samples before a wall's foot stand over it (m)"
    )


@params
def test_no_ground_over_a_deck(area):
    """The drawn ground stays under every bridge deck (centre and both sides every 2 m): ground over
    it hides the deck or stands as a wall beside it."""
    g = _ground(area)
    pads = _deck_pads(g)
    if not pads:
        pytest.skip(f"no decks in {area}")
    hits = []
    for item in pads:
        key, _flags, ln, _pad, _xz, _h, w = item
        s = np.arange(0.5, ln.length, 2.0)
        if not len(s):
            continue
        p = shapely.get_coordinates(shapely.line_interpolate_point(ln, s))
        d = shapely.get_coordinates(shapely.line_interpolate_point(ln, np.minimum(s + 0.5, ln.length))) - (
            shapely.get_coordinates(shapely.line_interpolate_point(ln, np.maximum(s - 0.5, 0.0)))
        )
        d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
        right = np.column_stack([-d[:, 1], d[:, 0]])
        dh = _deck_h(item, p)
        for o in (-0.4 * w, 0.0, 0.4 * w):
            q = p + right * o
            over = g.at(q[:, 0], q[:, 1]) - dh
            hit = _own(key, q) & (over > OVER_DECK_M)
            hits += [(float(over[i]), q[i, 0], q[i, 1]) for i in np.flatnonzero(hit)]
    hits.sort(key=lambda r: -r[0])
    clusters = []
    for r in hits:
        if all(np.hypot(c[1] - r[1], c[2] - r[2]) >= OVER_DECK_CLUSTER_M for c in clusters):
            clusters.append(r)
    assert len(clusters) <= ALLOWED_OVER_DECK, _report(
        clusters, f"{len(clusters)} places where the ground stands over a deck (m)"
    )
