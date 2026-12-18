"""Regenerate the synthetic simulation fixtures shared with the web decoder tests (web/src/sim/data/).

Writes network_fixture.bin.gz, transit_fixture.bin.gz and peds_fixture.bin.gz (+ peds_fixture.json),
built with the real encoders (pack/sim_network.py, sim_transit.py, sim_peds.py) out of a few synthetic
edges, stops, trips and spots: a road with a bridge deck and a tunnel, a tram and a metro line, a
pedestrian street with a footbridge. sim_fixture.json and peds_fixture.json hold every decoded array, as
the web decoder must return them. No third-party data.

Run: uv run python tests/fixtures/make_sim_fixture.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from prague_pipeline.pack.binfmt import decode_container
from prague_pipeline.pack.sim_flood import encode as encode_flood
from prague_pipeline.pack.sim_heights import DRAPE, V_DECK, V_UNDER, to_u16
from prague_pipeline.pack.sim_network import encode as encode_network
from prague_pipeline.pack.sim_peds import encode as encode_peds
from prague_pipeline.pack.sim_transit import encode as encode_transit

HERE = Path(__file__).parent


def network() -> bytes:
    # nodes (scene metres): 0 origin, 1 east, 2 further east over a bridge, 3 north of 1 through a tunnel
    node_m = np.array([[-120.5, 40.0], [0.0, 0.0], [60.0, 0.0], [0.0, -50.0]])
    flags = np.array([1, 0, 2, 2], np.uint8)  # node 0 signalled, nodes 2 and 3 boundary
    ids = np.array([101, 102, 103, 2**31 - 5], np.uint32)
    # edge 0: ground, 2 vertices; edge 1: bridge deck densified to 4 vertices; edge 2: tunnel, 3 vertices
    polys = [
        np.array([[-120.5, 40.0], [0.0, 0.0]]),
        np.array([[0.0, 0.0], [20.0, 0.0], [40.0, 0.0], [60.0, 0.0]]),
        np.array([[0.0, 0.0], [0.0, -25.0], [0.0, -50.0]]),
    ]
    y = np.concatenate(
        [
            np.full(2, DRAPE, np.uint16),
            to_u16(np.array([190.25, 191.0, 191.0, 190.25])),
            to_u16(np.array([185.0, 183.5, 184.0])),
        ]
    )
    vf = np.array([0, 0, V_DECK, V_DECK, V_DECK, V_DECK, V_UNDER, V_UNDER, V_UNDER], np.uint8)
    xz_cm = np.rint(np.vstack(polys) * 100).astype(np.int32)
    n_v = np.array([len(p) for p in polys])
    start = np.concatenate([[0], np.cumsum(n_v)])
    lengths = [np.hypot(*np.diff(p, axis=0).T).sum() for p in polys]
    return encode_network(
        np.rint(node_m * 100).astype(np.int32),
        flags,
        ids,
        (np.array([0, 1, 1]), np.array([1, 2, 3])),
        np.array([7001, 7002, 7003], np.uint32),
        (
            np.array([7, 4, 5]),  # cls
            np.array([1, 2, 1]),  # lanes fwd
            np.array([1, 0, 0]),  # lanes bwd (0 = one-way)
            np.array([50, 70, 50]),  # km/h
            np.array([0, 1 | 2, 1 | 4 | 8 | 32]),  # one-way, bridge, tunnel, tram, hgv banned
        ),
        np.rint(np.array(lengths) * 100).astype(np.uint32),
        start.astype(np.uint32),
        xz_cm,
        y,
        vf,
    )


def transit() -> bytes:
    stops_m = np.array([[-300.0, 10.0], [0.0, 0.0], [250.0, -5.0], [-50.0, 600.0]])
    shape0 = np.array([[-300.0, 10.0], [-150.0, 5.0], [0.0, 0.0], [125.0, -2.5], [250.0, -5.0]])  # tram
    shape1 = np.array([[-50.0, 600.0], [-25.0, 300.0], [0.0, 0.0]])  # metro, underground
    shapes = [
        (
            np.rint(shape0 * 100).astype(np.int32),
            np.array(
                [DRAPE, DRAPE, to_u16(np.array([190.0]))[0], to_u16(np.array([190.5]))[0], DRAPE], np.uint16
            ),
            np.array([0, 0, V_DECK, V_DECK, 0], np.uint8),
        ),
        (
            np.rint(shape1 * 100).astype(np.int32),
            to_u16(np.array([160.0, 158.0, 157.5])),
            np.full(3, V_UNDER, np.uint8),
        ),
    ]
    patterns = [
        (0, np.array([0, 1, 2]), np.array([0, 30500, 55600])),
        (1, np.array([3, 1]), np.array([0, 60400])),
    ]
    profiles = [
        (0, np.array([0, 60, 130]), np.array([20, 80, 130])),
        (0, np.array([0, 65, 140]), np.array([0, 70, 140])),
        (1, np.array([0, 90]), np.array([30, 90])),
    ]
    trips = pd.DataFrame(
        {
            "route": [0, 0, 1, 0],
            "profile": [0, 1, 2, 0],
            "start": [18000, 18600, 18600, 90000],  # the last one runs past midnight
            "days": [7, 1, 7, 2],
        }
    )
    return encode_transit(
        np.array([0, 1], np.uint8),
        np.array([0x7A0603, 0x00A562], np.uint32),
        np.rint(stops_m * 100).astype(np.int32),
        np.array([0, 1, 0, 1], np.uint8),
        shapes,
        patterns,
        profiles,
        trips,
        (20261202, 20261212, 20261206),
    )


def peds() -> bytes:
    # nodes (scene metres): 0 and 1 on a pedestrian street, 2 beyond a footbridge, 3 at the end of steps
    node_m = np.array([[-40.0, 10.0], [0.0, 0.0], [30.0, 0.0], [0.0, 20.0]])
    polys = [
        np.array([[-40.0, 10.0], [0.0, 0.0]]),  # pedestrian street
        np.array([[0.0, 0.0], [10.0, 0.0], [20.0, 0.0], [30.0, 0.0]]),  # footbridge, densified
        np.array([[0.0, 0.0], [0.0, 10.0], [0.0, 20.0]]),  # sidewalk of a road, 5.2 m off its axis
    ]
    y = np.concatenate(
        [
            np.full(2, DRAPE, np.uint16),
            to_u16(np.array([190.0, 190.4, 190.4, 190.0])),
            np.full(3, DRAPE, np.uint16),
        ]
    )
    start = np.concatenate([[0], np.cumsum([len(p) for p in polys])])
    lengths = [np.hypot(*np.diff(p, axis=0).T).sum() for p in polys]
    spots = (
        np.rint(np.array([[-20.0, 8.0], [15.0, 1.0], [2.0, 12.0]]) * 100),
        np.array([1, 5, 2]),  # food, sight, shop
        np.array([20, 200, 35]),
        np.array([0, 1, 2]),
        np.rint(np.array([21.5, 15.0, 12.0]) * 100),
    )
    return encode_peds(
        np.rint(node_m * 100).astype(np.int32),
        np.array([0, 0, 1, 0], np.uint8),  # node 2 on the boundary
        (np.array([0, 1, 1]), np.array([1, 2, 3])),
        (
            np.array([3, 2, 1]),  # pedestrian street, footway, sidewalk
            np.array([0, 0, 52]),  # side (dm)
            np.array([80, 25, 20]),  # width (dm)
            np.array([0, 1, 0]),  # flags: bridge
        ),
        np.rint(np.array(lengths) * 100).astype(np.uint32),
        start.astype(np.uint32),
        np.rint(np.vstack(polys) * 100).astype(np.int32),
        y,
        spots,
    )


def flood() -> bytes:
    """3 steps, 2 stations, 3 wet cells in a 4 x 5 grid, 2 road and 1 walk edge, one mobile barrier."""
    wse = to_u16(np.array([[190.0, 191.0, 192.0], [189.5, 190.5, 191.5]]))  # station-major
    cells = (
        np.array([4, 5, 11]),
        to_u16(np.array([190.0, 190.5, 191.0])),
        np.array([0, 1, 1]),
        np.array([0, 1500, 3000]),
        np.array([0, 65535, 6000]),
    )
    return encode_flood(
        [1, 3, 2, 3, 500, -1000, 2000, 4, 5, 2, 1, 1],
        np.array([1500, 3000, 6000]),
        np.array([[100, -200], [300, -500]]),
        wse,
        cells,
        (np.array([2000, 65535]), np.array([65535, 65535])),
        (np.array([1000]), np.array([4000])),
        (np.array([0, 3]), np.array([[0, 0], [100, 0], [200, 50]]), to_u16(np.array([194.5])), np.array([1])),
    )


def expected(blob: bytes) -> dict:
    kind, sections = decode_container(blob)
    return {
        "kind": kind,
        "sections": {
            str(sid): [{"dtype": a.dtype.str, "values": a.tolist()} for a in arrs]
            for sid, arrs in sections.items()
        },
    }


if __name__ == "__main__":
    net, tr, pd_ = network(), transit(), peds()
    (HERE / "network_fixture.bin.gz").write_bytes(net)
    (HERE / "transit_fixture.bin.gz").write_bytes(tr)
    text = json.dumps({"network": expected(net), "transit": expected(tr)}) + "\n"
    (HERE / "sim_fixture.json").write_text(text, encoding="utf-8", newline="\n")
    (HERE / "peds_fixture.bin.gz").write_bytes(pd_)
    text = json.dumps({"peds": expected(pd_)}) + "\n"
    (HERE / "peds_fixture.json").write_text(text, encoding="utf-8", newline="\n")
    fl = flood()
    (HERE / "flood_fixture.bin.gz").write_bytes(fl)
    text = json.dumps({"flood": expected(fl)}) + "\n"
    (HERE / "flood_fixture.json").write_text(text, encoding="utf-8", newline="\n")
    sizes = f"{len(net)} and {len(tr)} bytes"
    print(f"wrote network_fixture.bin.gz and transit_fixture.bin.gz ({sizes}), sim_fixture.json")
