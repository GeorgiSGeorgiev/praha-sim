"""network.bin.gz / transit.bin.gz encoders and height helpers (synthetic data; docs/schemas.md)."""

from __future__ import annotations

import gzip
import json
import sys
from pathlib import Path

import numpy as np

from prague_pipeline.pack import binfmt
from prague_pipeline.pack import sim_heights as sh

FIX = Path(__file__).parent / "fixtures"
sys.path.insert(0, str(FIX))
import make_sim_fixture as fx  # noqa: E402


def _decode(name: str):
    kind, sec = binfmt.decode_container((FIX / name).read_bytes())
    return kind, sec


def test_fixture_files_are_current():
    # compare the payload: the gzip header's OS byte differs between Windows and Linux
    assert gzip.decompress((FIX / "network_fixture.bin.gz").read_bytes()) == gzip.decompress(fx.network())
    assert gzip.decompress((FIX / "transit_fixture.bin.gz").read_bytes()) == gzip.decompress(fx.transit())
    expected = json.loads((FIX / "sim_fixture.json").read_text(encoding="utf-8"))
    assert expected["network"] == fx.expected(fx.network()) and expected["transit"] == fx.expected(
        fx.transit()
    )


def test_network_fixture_layout_matches_schema():
    kind, s = _decode("network_fixture.bin.gz")
    assert kind == binfmt.KIND_NETWORK == 2
    assert s[0][0].tolist() == [1, 4, 3, 9] and s[0][0].dtype == np.int32
    xz, flags, ids = s[1]
    assert xz.dtype == np.int32 and xz.tolist()[:2] == [-12050, 4000]  # negative centimetres survive Δ2
    assert flags.tolist() == [1, 0, 2, 2] and ids.dtype == np.uint32
    frm, to, eid, cls, lf, lb, speed, eflags, length, vstart = s[2]
    assert [a.dtype for a in s[2]] == [np.uint32] * 3 + [np.uint8] * 5 + [np.uint32] * 2
    assert vstart.tolist() == [0, 2, 6, 9] and length[1] == 6000 and (to < len(flags)).all()
    gx, y, vf = s[3]
    assert len(gx) == 18 and len(y) == len(vf) == 9
    assert y[0] == sh.DRAPE and y[2] == int((190.25 - 150) * 100) and vf.tolist()[1:3] == [0, sh.V_DECK]


def test_transit_fixture_layout_matches_schema():
    kind, s = _decode("transit_fixture.bin.gz")
    assert kind == binfmt.KIND_TRANSIT == 3
    meta = s[0][0].tolist()
    assert meta == [1, 2, 4, 2, 2, 3, 4, 20261202, 20261212, 20261206]
    _, n_route, n_stop, n_shape, n_pat, n_prof, n_trip = meta[:7]
    assert len(s[1][0]) == n_route and len(s[2][1]) == n_stop and len(s[3][0]) == n_shape + 1
    shape_v = s[3][0]
    assert len(s[3][1]) == 2 * shape_v[-1] and len(s[3][2]) == len(s[3][3]) == shape_v[-1]
    pat_shape, stop_start, pat_stop, pat_dist = s[4]
    assert len(pat_shape) == n_pat and stop_start[-1] == len(pat_stop) == len(pat_dist)
    for p in range(n_pat):
        d = pat_dist[stop_start[p] : stop_start[p + 1]]
        assert (np.diff(d.astype(np.int64)) >= 0).all()
    prof_pat, time_start, arr, dep = s[5]
    assert len(prof_pat) == n_prof and (dep >= arr).all()
    for f in range(n_prof):  # one time per stop of the pattern
        p = prof_pat[f]
        assert time_start[f + 1] - time_start[f] == stop_start[p + 1] - stop_start[p]
    route, profile, start, days = s[6]
    assert len(route) == n_trip and (np.diff(start.astype(np.int64)) >= 0).all() and start.dtype == np.uint32
    assert days.tolist() == [7, 1, 7, 2]


def test_signed_delta_in_a_real_container_round_trips():
    xz = np.array([[-5, 7], [-1_000_000, 2_000_000], [3, -3]], dtype=np.int32)
    blob = binfmt.encode_container({0: [binfmt.Arr(xz.reshape(-1), delta=2)]}, binfmt.KIND_NETWORK)
    kind, sec = binfmt.decode_container(blob)
    assert kind == 2 and np.array_equal(sec[0][0].reshape(-1, 2), xz)


# heights -------------------------------------------------------------------------------------------
def test_height_u16_encoding_and_drape_sentinel():
    assert sh.to_u16(np.array([150.0, 190.25, 215.0])).tolist() == [0, 4025, 6500]
    assert sh.to_u16(np.array([100.0, 1e6])).tolist() == [0, 65534]  # never collides with 0xFFFF
    assert sh.DRAPE == 0xFFFF


def test_densify_flagged_splits_only_flagged_segments():
    xz = np.array([[0.0, 0.0], [100.0, 0.0], [200.0, 0.0], [300.0, 0.0]])
    out = sh.densify_flagged(xz, np.array([False, True, True, False]))
    assert out[0].tolist() == [0.0, 0.0] and out[-1].tolist() == [300.0, 0.0]
    seg = out[(out[:, 0] >= 100) & (out[:, 0] <= 200)]
    assert np.diff(seg[:, 0]).max() <= sh.DENSIFY_M + 1e-9 and len(seg) == 11
    assert sh.densify_flagged(xz, np.zeros(4, bool)) is xz


def test_interpolate_missing_tunnel_heights_by_distance():
    from prague_pipeline.pack.sim_network import _interpolate_missing

    xz = np.array([[0.0, 0.0], [10.0, 0.0], [30.0, 0.0], [40.0, 0.0]])
    y = np.array([100, sh.DRAPE, sh.DRAPE, 200], np.uint16)
    assert _interpolate_missing(y, xz).tolist() == [100, 125, 175, 200]
    assert _interpolate_missing(np.full(3, sh.DRAPE, np.uint16), xz[:3]).tolist() == [sh.DRAPE] * 3
