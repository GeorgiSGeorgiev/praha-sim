"""Lines with only the vertices that say something (pack/thin.py)."""

import numpy as np

from prague_pipeline.pack import thin
from prague_pipeline.pack.binfmt import KIND_TRANSIT, decode_container, encode_container


def _fill(k: np.ndarray, v: np.ndarray, n: int) -> np.ndarray:
    return np.interp(np.arange(n), k, v)


def test_even_vertices_go_and_come_back() -> None:
    rng = np.random.default_rng(1)
    shapes = []
    for n in (2, 3, 700, 90):
        turn = np.where(rng.random(n) < 0.06, rng.normal(0, 0.4, n), 0).cumsum()
        shapes.append(np.stack([np.cos(turn), np.sin(turn)], 1).cumsum(0) * 480)
    start = np.concatenate([[0], np.cumsum([len(s) for s in shapes])]).astype(np.uint32)
    xz = np.round(np.concatenate(shapes)).astype(np.int32)
    n = len(xz)
    y = np.full(n, 0xFFFF, np.uint16)
    y[100:180] = 5000 + 3 * np.arange(80)
    flags = np.zeros(n, np.uint8)
    flags[120:140] = 1
    k = thin.keep(start, xz.reshape(-1), y, flags)
    assert len(k) < 0.4 * n
    assert set(start[:-1]) | set(start[1:] - 1) <= set(k)
    for v in (xz[:, 0], xz[:, 1], y):
        assert np.abs(_fill(k, v[k], n) - v).max() <= thin.TOL_CM
    assert (flags[k][np.searchsorted(k, np.arange(n), side="right") - 1] == flags).all()
    meta = np.array([1, 0, 0, 4, 0, 0, 0, 0, 0, 0], np.int32)
    e32, e16, e8 = np.empty(0, np.uint32), np.empty(0, np.uint16), np.empty(0, np.uint8)
    old = {
        0: [meta],
        1: [e8, e32],
        2: [np.empty(0, np.int32), e8],
        3: [start, xz.reshape(-1), y, flags],
        4: [e16, np.zeros(1, np.uint32), e16, e32],
        5: [e16, np.zeros(1, np.uint32), e16, e16],
        6: [e16, e32, e32, e8],
    }
    _, s = decode_container(thin.thin(encode_container(old, KIND_TRANSIT)))
    assert s[0][0][0] == thin.VERSION
    assert (s[3][0] == start).all()
    _, places, _, _, fill, no = s[3]
    assert int((fill[no].astype(int) + 1).sum()) == n
    assert (places.reshape(-1, 2)[no] == xz[k]).all()
