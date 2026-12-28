"""The simulation's files by district (M9 round 2): one file per square of 1 km with the streets, their
traffic, the footways and the walls in it, cut from the files of the whole area. A visitor loads the squares
round the camera only.

A square's file (docs/schemas.md, "squares/") is a container of containers: the same formats as network.bin,
macro_flows.bin and peds.bin, each with the streets of the square alone, and beside them the numbers these
streets and their nodes have in the whole area. A street belongs to the square of its middle vertex.
"""

from __future__ import annotations

import json

import numpy as np

from .binfmt import KIND_MACRO, KIND_NETWORK, KIND_PEDS, Arr, decode_container, encode_container, gzip_bytes

KIND_SQUARE = 8
SQUARE_M = 1000

Sections = dict[int, list]


def square_of(x_cm: np.ndarray, z_cm: np.ndarray) -> np.ndarray:
    """The square's number, as web/src/sim/region/cut.ts squareAt has it."""
    c = SQUARE_M * 100
    return (np.floor_divide(x_cm, c) + 512).astype(np.int64) * 1024 + np.floor_divide(z_cm, c) + 512


def take_rows(start: np.ndarray, of: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Rows `of` of a table with starts: their new starts, and which of its values they hold."""
    n = (start[of + 1].astype(np.int64) - start[of]) if len(of) else np.empty(0, np.int64)
    out = np.concatenate([[0], np.cumsum(n)]).astype(np.int64)
    take = np.repeat(start[of].astype(np.int64) - out[:-1], n) + np.arange(out[-1])
    return out.astype(np.uint32), take


class Net:
    """The sections 1 to 3 that network.bin and peds.bin share, cut by square."""

    def __init__(self, s: Sections, vert_start: int):
        self.s = s
        self.vs = s[2][vert_start].astype(np.int64)
        self.a, self.b = s[2][0].astype(np.int64), s[2][1].astype(np.int64)
        self.node = s[1][0].reshape(-1, 2)
        self.xz = s[3][0].reshape(-1, 2)
        mid = (self.vs[:-1] + self.vs[1:]) >> 1
        self.square = square_of(self.xz[mid, 0], self.xz[mid, 1])
        self.degree = np.bincount(np.concatenate([self.a, self.b]), minlength=len(self.node))
        # (a node no street meets, as the whole file has them, goes with its square)
        self.lone = np.flatnonzero(self.degree == 0)
        self.lone_square = square_of(self.node[self.lone, 0], self.node[self.lone, 1])

    def cut(self, q: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """Streets and nodes of square q (their numbers), and its vertices: starts and which."""
        e = np.flatnonzero(self.square == q)
        n = np.unique(np.concatenate([self.a[e], self.b[e], self.lone[self.lone_square == q]]))
        vs, take = take_rows(self.vs, e)
        return e, n, vs, take

    def numbers(self, e: np.ndarray, n: np.ndarray) -> list:
        """The numbers in the whole area, and how many street ends meet at each node there."""
        return [
            Arr(e.astype(np.uint32), delta=1),
            Arr(n.astype(np.uint32), delta=1),
            np.minimum(self.degree[n], 255).astype(np.uint8),
        ]


def _keyed(table: list, of: np.ndarray, local: np.ndarray) -> list:
    """A side table (key, start, values …) whose keys are in `of`; `local`: the key's number in the square."""
    key, start = table[0].astype(np.int64), table[1].astype(np.int64)
    k = np.flatnonzero(np.isin(key, of))
    s, take = take_rows(start, k)
    return [local[key[k]].astype(np.uint32), s, *(v[take] for v in table[2:])]


def _local(size: int, of: np.ndarray) -> np.ndarray:
    out = np.zeros(size, np.int64)
    out[of] = np.arange(len(of))
    return out


def cut_network(net: Net, e, n, vs, take, walls: np.ndarray | None) -> bytes:
    s = net.s
    at_n, at_e = _local(len(net.node), n), _local(len(net.a), e)
    out: Sections = {
        0: [np.array([1, len(n), len(e), len(take)], np.int32)],
        1: [Arr(net.node[n].reshape(-1), delta=2), s[1][1][n], Arr(s[1][2][n], delta=1)],
        2: [
            at_n[net.a[e]].astype(np.uint32),
            at_n[net.b[e]].astype(np.uint32),
            *(a[e] for a in s[2][2:9]),
            Arr(vs, delta=1),
        ],
        3: [Arr(net.xz[take].reshape(-1), delta=2), *(a[take] for a in s[3][1:])],
    }
    for k in (4, 5):
        if k in s:
            out[k] = [a[e] for a in s[k]]
    if walls is not None:
        start, which = take_rows(s[6][0], walls)
        out[6] = [start, Arr(s[6][1].reshape(-1, 2)[which].reshape(-1), delta=2)]
    if 7 in s:
        out[7] = _keyed(s[7], e, at_e)
    if 8 in s:
        out[8] = _keyed(s[8], n, at_n)
    return encode_container(out, KIND_NETWORK)


def cut_macro(s: Sections, e: np.ndarray) -> bytes:
    links = int(s[0][0][1])
    of = np.stack([2 * e, 2 * e + 1], axis=1).reshape(-1)
    out: Sections = {
        0: [np.array([1, len(of), 24], np.int32)],
        1: [a.reshape(24, links)[:, of].reshape(-1) for a in s[1]],
    }
    if 2 in s:
        out[2] = [s[2][0][of]]
    return encode_container(out, KIND_MACRO)


def cut_peds(net: Net, e, n, vs, take) -> bytes:
    s = net.s
    at_n, at_e = _local(len(net.node), n), _local(len(net.a), e)
    spot = np.flatnonzero(np.isin(s[4][3], e))
    out: Sections = {
        0: [np.array([1, len(n), len(e), len(take), len(spot)], np.int32)],
        1: [Arr(net.node[n].reshape(-1), delta=2), s[1][1][n]],
        2: [
            at_n[net.a[e]].astype(np.uint32),
            at_n[net.b[e]].astype(np.uint32),
            *(a[e] for a in s[2][2:7]),
            Arr(vs, delta=1),
            *(a[e] for a in s[2][8:]),
        ],
        3: [Arr(net.xz[take].reshape(-1), delta=2), s[3][1][take]],
        4: [
            Arr(s[4][0].reshape(-1, 2)[spot].reshape(-1), delta=2),
            s[4][1][spot],
            s[4][2][spot],
            at_e[s[4][3][spot]].astype(np.uint32),
            s[4][4][spot],
            *(a[spot] for a in s[4][5:]),
        ],
    }
    return encode_container(out, KIND_PEDS)


CROSSING = 7
"""Class of a zebra crossing in peds.bin."""
STUB_CM = 250
"""A dead end this short at a crossing is still on the carriageway (web zebra-lines.ts STUB_M)."""


def crossings(peds: bytes) -> bytes:
    """The zebra crossings alone (and the stubs that lengthen them), in the format of peds.bin."""
    net = Net(decode_container(peds)[1], 7)
    zebra = net.s[2][2] == CROSSING
    at = np.zeros(len(net.node), bool)
    at[net.a[zebra]] = at[net.b[zebra]] = True
    step = np.hypot(*np.diff(net.xz.astype(float), axis=0).T, dtype=float) if len(net.xz) > 1 else np.empty(0)
    run = np.concatenate([[0.0], np.cumsum(step)])
    short = run[net.vs[1:] - 1] - run[net.vs[:-1]] <= STUB_CM
    dead = net.degree == 1
    stub = ~zebra & short & ((dead[net.a] & at[net.b]) | (dead[net.b] & at[net.a]))
    e = np.flatnonzero(zebra | stub)
    n = np.unique(np.concatenate([net.a[e], net.b[e]]))
    return gzip_bytes(cut_peds(net, e, n, *take_rows(net.vs, e)))


def _bag(rows: list[list[int]]) -> list:
    """Rows of whole numbers of different length."""
    n = [len(r) for r in rows]
    flat = [v for r in rows for v in r]
    return [np.concatenate([[0], np.cumsum(n)]).astype(np.uint32), np.array(flat, np.int32)]


def _squares_of_rows(rows: list[list[int]], x: int, per_m: int) -> np.ndarray:
    """The square of each row's first point; its x stands at `x`, z beside it, `per_m` units a metre."""
    if not rows:
        return np.empty(0, np.int64)
    first = np.array([[r[x], r[x + 1]] for r in rows], np.int64) * (100 // per_m)
    return square_of(first[:, 0], first[:, 1])


def build(
    network: bytes, macro: bytes, peds: bytes, solids: bytes, kerbs: bytes, flood: bytes | None = None
) -> dict[int, bytes]:
    """The gzipped file of each square that holds anything, by its number."""
    streets = Net(decode_container(network)[1], 9)
    flows = decode_container(macro)[1]
    walks = Net(decode_container(peds)[1], 7)
    water = decode_container(flood)[1] if flood else None
    lines = json.loads(solids)["lines"]
    kerb = json.loads(kerbs)
    trees = np.array(kerb["trees"], np.int32).reshape(-1, 2)
    line_q = _squares_of_rows(lines, 2, 10)
    wall_q = _squares_of_rows(kerb["walls"], 0, 10)
    tree_q = square_of(trees[:, 0].astype(np.int64) * 10, trees[:, 1].astype(np.int64) * 10)
    signal = streets.s.get(6)
    post_q = None
    if signal is not None:
        first = signal[1].reshape(-1, 2)[signal[0][:-1].astype(np.int64)]
        post_q = square_of(first[:, 0], first[:, 1])
    all_q = [streets.square, walks.square, line_q, wall_q, tree_q, streets.lone_square, walks.lone_square]
    out = {}
    for q in np.unique(np.concatenate(all_q + ([post_q] if post_q is not None else []))).tolist():
        r, w = streets.cut(q), walks.cut(q)
        posts = np.flatnonzero(post_q == q) if post_q is not None else None
        beside = _bag([kerb["walls"][i] for i in np.flatnonzero(wall_q == q)])
        nets = (cut_network(streets, *r, posts), cut_macro(flows, r[0]), cut_peds(walks, *w))
        sections: Sections = {
            0: [np.array([1, q], np.int32)],
            1: [np.frombuffer(nets[0], np.uint8)],
            2: streets.numbers(r[0], r[1]),
            3: [np.frombuffer(nets[1], np.uint8)],
            4: [np.frombuffer(nets[2], np.uint8)],
            5: walks.numbers(w[0], w[1]),
            6: _bag([lines[i] for i in np.flatnonzero(line_q == q)]),
            7: [*beside, Arr(trees[tree_q == q].reshape(-1), delta=2)],
        }  # fmt: skip
        if water is not None:  # the discharges that close the streets and footways
            sections[8] = [*(a[r[0]] for a in water[3]), *(a[w[0]] for a in water[4])]
        out[q] = gzip_bytes(encode_container(sections, KIND_SQUARE))
    return out


def publish(web) -> dict:
    """Cuts the published files into squares/ beside them; the entry of index.json."""
    files = [
        web / f for f in ("network.bin.gz", "macro_flows.bin.gz", "peds.bin.gz", "solids.json", "kerbs.json")
    ]
    flood = web / "flood.bin.gz"
    made = build(*(f.read_bytes() for f in files), flood.read_bytes() if flood.exists() else None)
    (web / "crossings.bin.gz").write_bytes(crossings(files[2].read_bytes()))
    (web / "squares").mkdir(exist_ok=True)
    for q, data in made.items():
        (web / "squares" / f"{q}.bin.gz").write_bytes(data)
    return {
        "size": SQUARE_M,
        "path": "squares/{q}.bin.gz",
        "bytes": {str(q): len(d) for q, d in made.items()},
    }
