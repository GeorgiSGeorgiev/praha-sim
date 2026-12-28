"""The simulation's files by district (pack/squares.py): together they are the files of the whole area."""

import json

import numpy as np

from prague_pipeline.pack import sim_flows, sim_network, sim_peds, squares
from prague_pipeline.pack.binfmt import decode_container


def _made(rng: np.random.Generator):
    n, e = 60, 140

    def few(k: int, kind: type) -> np.ndarray:
        return rng.integers(0, 9, k).astype(kind)

    node = rng.integers(-180_000, 180_000, (n, 2))
    a, b = rng.integers(0, n - 3, e), rng.integers(0, n - 3, e)  # (three nodes no street meets)
    count = rng.integers(2, 6, e)
    vs = np.concatenate([[0], np.cumsum(count)])
    v = int(vs[-1])
    xz = np.concatenate([np.linspace(node[p], node[q], k) for p, q, k in zip(a, b, count, strict=True)])
    u8 = [rng.integers(0, 200, e) for _ in range(7)]
    side = np.sort(rng.choice(e, 20, replace=False)).astype(np.uint32)
    corner = np.sort(rng.choice(n, 12, replace=False)).astype(np.uint32)
    s20, s12 = np.arange(21, dtype=np.uint32) * 3, np.arange(13, dtype=np.uint32) * 2
    net = sim_network.encode(
        node, rng.integers(0, 4, n), rng.integers(0, 9_000, n), (a, b), rng.integers(0, 9_000, e),
        tuple(u8[:5]), rng.integers(100, 90_000, e), vs, np.rint(xz), rng.integers(0, 60_000, v),
        rng.integers(0, 9, v), access=u8[5], turns=(u8[5], u8[6]),
        walls=[rng.uniform(-1700, 1700, (3, 2)) for _ in range(9)],
        houses=(side, s20, few(60, np.int16), few(60, np.int16)),
        corners=(corner, s12, few(24, np.uint8), few(24, np.uint8)),
    )  # fmt: skip
    flows = sim_flows.encode(
        rng.integers(0, 900, (24, 2 * e)), rng.integers(0, 50, (24, 2 * e)), rng.integers(0, 90, 2 * e)
    )
    spots = (
        rng.integers(-180_000, 180_000, (50, 2)),
        u8[0][:50],
        u8[1][:50],
        rng.integers(0, e, 50),
        u8[2][:50],
    )
    walks = sim_peds.encode(
        node, rng.integers(0, 4, n), (a, b), tuple(u8[:4]), rng.integers(100, 90_000, e), vs, np.rint(xz),
        rng.integers(0, 60_000, v), spots, (u8[4], u8[5], u8[6][:50]),
    )  # fmt: skip
    solids = {
        "version": 1,
        "lines": [[20, 1, *rng.integers(-18_000, 18_000, 2).tolist(), 0, 5, 5, 0] for _ in range(30)],
    }
    kerbs = {
        "version": 1,
        "walls": [[*rng.integers(-18_000, 18_000, 2).tolist(), 7, 7] for _ in range(25)],
        "trees": rng.integers(-18_000, 18_000, 80).tolist(),
    }
    return net, flows, walks, json.dumps(solids).encode(), json.dumps(kerbs).encode()


def _nested(section) -> dict:
    return decode_container(section[0].tobytes())[1]


def test_the_squares_together_are_the_whole_area():
    files = _made(np.random.default_rng(4))
    net, flows, walks = (decode_container(f)[1] for f in files[:3])
    made = {q: decode_container(d)[1] for q, d in squares.build(*files).items()}
    assert len(made) > 6
    links = int(flows[0][0][1])
    for whole, own, numbers in ((net, 1, 2), (walks, 4, 5)):
        seen = np.concatenate([s[numbers][0] for s in made.values()])
        assert sorted(seen.tolist()) == list(range(len(whole[2][0])))  # every street once
        assert set(np.concatenate([s[numbers][1] for s in made.values()]).tolist()) == set(range(60))
        start = whole[2][9 if own == 1 else 7]
        for s in made.values():
            cut, e, n = _nested(s[own]), s[numbers][0], s[numbers][1]
            assert np.array_equal(n[cut[2][0]], whole[2][0][e])
            assert np.array_equal(cut[1][0].reshape(-1, 2), whole[1][0].reshape(-1, 2)[n])
            assert np.array_equal(cut[2][3], whole[2][3][e])
            vs = cut[2][9 if own == 1 else 7]
            for i, k in enumerate(e):
                want = whole[3][0].reshape(-1, 2)[start[k] : start[k + 1]]
                assert np.array_equal(cut[3][0].reshape(-1, 2)[vs[i] : vs[i + 1]], want)
    for s in made.values():
        e = s[2][0]
        flow = _nested(s[3])[1][0].reshape(24, -1)
        assert np.array_equal(flow[:, 1::2], flows[1][0].reshape(24, links)[:, 2 * e + 1])
        for k, key, numbers in ((7, net[7], s[2][0]), (8, net[8], s[2][1])):
            cut = _nested(s[1])[k]
            for i, at in enumerate(cut[0]):
                w = int(np.flatnonzero(key[0] == numbers[at])[0])
                assert np.array_equal(cut[2][cut[1][i] : cut[1][i + 1]], key[2][key[1][w] : key[1][w + 1]])
    # the walls, trees, spots and signal walls: all there, each once
    assert sum(len(s[6][0]) - 1 for s in made.values()) == 30
    assert sum(len(s[7][0]) - 1 for s in made.values()) == 25
    assert sum(len(s[7][2]) for s in made.values()) == 80
    assert sum(len(_nested(s[4])[4][1]) for s in made.values()) == 50
    assert sum(len(_nested(s[1])[6][0]) - 1 for s in made.values()) == 9
    assert squares.build(*files) == squares.build(*files)  # the same bytes again
