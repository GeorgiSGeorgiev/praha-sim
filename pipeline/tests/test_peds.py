"""peds.bin.gz: graph splitting, sidewalk rule, spot snapping and the encoder against the shared fixture."""

from __future__ import annotations

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pytest
import shapely

from prague_pipeline.pack import binfmt
from prague_pipeline.pack.peds_rules import sidewalk_needed
from prague_pipeline.pack.peds_spots import SNAP_M, Spots, park_points, snap
from prague_pipeline.pack.sim_peds import split_at_shared

FIX = Path(__file__).parent / "fixtures"
sys.path.insert(0, str(FIX))
import make_sim_fixture as fx  # noqa: E402


def test_peds_fixture_is_current_and_matches_schema():
    blob = (FIX / "peds_fixture.bin.gz").read_bytes()
    assert gzip.decompress(blob) == gzip.decompress(fx.peds())
    assert json.loads((FIX / "peds_fixture.json").read_text(encoding="utf-8"))["peds"] == fx.expected(
        fx.peds()
    )
    kind, s = binfmt.decode_container(blob)
    assert kind == binfmt.KIND_PEDS == 5
    assert s[0][0].tolist() == [1, 4, 3, 9, 3] and s[0][0].dtype == np.int32
    xz, flags = s[1]
    assert xz.dtype == np.int32 and flags.dtype == np.uint8 and flags.tolist() == [0, 0, 1, 0]
    efrom, eto, etype, side, width, eflags, length, vstart = s[2]
    assert [a.dtype for a in s[2]] == [np.uint32] * 2 + [np.uint8] * 4 + [np.uint32] * 2
    assert etype.tolist() == [3, 2, 1] and side.tolist() == [0, 0, 52] and eflags.tolist() == [0, 1, 0]
    assert vstart.tolist() == [0, 2, 6, 9] and length[1] == 3000 and (eto < len(flags)).all()
    gxz, y = s[3]
    assert len(gxz) == 18 and len(y) == 9 and y.dtype == np.uint16 and y[0] == 0xFFFF
    sxz, kind_, weight, edge, scm = s[4]
    assert len(sxz) == 6 and kind_.tolist() == [1, 5, 2] and weight.tolist() == [20, 200, 35]
    assert edge.tolist() == [0, 1, 2] and scm.dtype == np.uint32 and (scm <= length[edge]).all()


def test_split_at_shared_vertices_and_ends():
    a = np.array([[0.0, 0], [10, 0], [20, 0], [30, 0]])  # crossed by b at (10, 0)
    b = np.array([[10.0, -5], [10, 0], [10, 5]])
    nodes, pieces = split_at_shared([a, b])
    assert len(nodes) == 5  # 4 ends + the crossing
    got = sorted((src, len(seg)) for src, seg, _, _ in pieces)
    assert got == [(0, 2), (0, 3), (1, 2), (1, 2)]
    ends = {(int(f), int(t)) for _, _, f, t in pieces}
    assert all(f != t for f, t in ends)
    for _, seg, f, t in pieces:  # pieces start and end at their nodes
        assert np.allclose(nodes[f], seg[0]) and np.allclose(nodes[t], seg[-1])


def test_split_is_deterministic():
    rng = np.random.default_rng(0)
    polys = [np.cumsum(rng.integers(1, 5, (6, 2)), axis=0).astype(float) for _ in range(30)]
    a = split_at_shared(polys)
    b = split_at_shared(polys)
    assert np.array_equal(a[0], b[0]) and [(p[0], p[2], p[3]) for p in a[1]] == [
        (p[0], p[2], p[3]) for p in b[1]
    ]


def test_sidewalk_dropped_where_a_footway_runs_alongside():
    roads = np.array([shapely.linestrings([[0, 0], [100, 0]]), shapely.linestrings([[0, 100], [100, 100]])])
    foot = np.array([shapely.linestrings([[0, 6], [100, 6]])])
    assert sidewalk_needed(roads, foot).tolist() == [False, True]
    assert sidewalk_needed(roads, foot[:0]).tolist() == [True, True]


def test_spots_snap_to_the_nearest_edge_within_range():
    lines = np.array([shapely.linestrings([[0, 0], [100, 0]]), shapely.linestrings([[0, 50], [100, 50]])])
    xz = np.array([[30.0, 10.0], [70.0, 45.0], [30.0, 200.0]])  # the last is out of range
    sp = snap(Spots(xz, np.array([1, 2, 3], np.uint8), np.array([5, 6, 7], np.uint8)), lines)
    assert sp.kind.tolist() == [1, 2] and sp.edge.tolist() == [0, 1]
    assert sp.s.tolist() == pytest.approx([30.0, 70.0]) and SNAP_M == 60.0


def test_park_points_are_inside_and_deterministic():
    polys = np.array([shapely.box(0, 0, 200, 200), shapely.box(1000, 0, 1100, 100)])
    pts, area = park_points(polys)
    assert len(pts) == len(area) and len(pts) >= 2
    assert all(shapely.contains_xy(polys[0], *p) or shapely.contains_xy(polys[1], *p) for p in pts)
    assert np.array_equal(pts, park_points(polys)[0])
