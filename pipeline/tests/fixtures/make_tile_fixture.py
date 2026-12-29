"""Regenerate the synthetic tile fixture shared with web/tests/unit/decode.test.ts.

Writes tile_fixture.bin.gz (a PRGS tile built with the real 14_pack encoders from synthetic
geometry: a courtyard building with roof faces, a faceless building, a road, a bridge, water,
terrain and a land-use raster) and tile_fixture.json (every decoded array). No third-party data.

Run: uv run python tests/fixtures/make_tile_fixture.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import Polygon

from prague_pipeline.pack import buildings_pack as bp
from prague_pipeline.pack.binfmt import Arr, decode_container, encode_container, gzip_bytes
from prague_pipeline.pack.frame import QSCALE, box_origin, quantize_h
from prague_pipeline.pack.lines import (
    FLAG_BRIDGE,
    FLAG_DRIVABLE,
    FLAG_HEIGHTS,
    KIND_RAIL,
    KIND_ROAD,
    TileLine,
)
from prague_pipeline.pack.tiles import (
    SEC_BUILDINGS,
    SEC_LANDUSE,
    SEC_LINES,
    SEC_META,
    SEC_TERRAIN,
    SEC_TREES,
    SEC_WATER,
    _lines_section,
    _trees_section,
    _water_section,
)

TX, TZ, LOD, BASE = 0, -1, 0, 180
HERE = Path(__file__).parent


def _prepared() -> bp.Prepared:
    # courtyard building (outer 40 x 30 m, yard 20 x 10 m) with a gabled ring of roof faces
    outer = [(100, -900), (140, -900), (140, -870), (100, -870)]
    yard = [(110, -890), (130, -890), (130, -880), (110, -880)]
    court = Polygon(outer, [yard])
    faces = [
        Polygon([(100, -900, 195), (140, -900, 195), (130, -890, 199), (110, -890, 199)]),
        Polygon([(140, -900, 195), (140, -870, 195), (130, -880, 199), (130, -890, 199)]),
        Polygon([(140, -870, 195), (100, -870, 195), (110, -880, 199), (130, -880, 199)]),
        Polygon([(100, -870, 195), (100, -900, 195), (110, -890, 199), (110, -880, 199)]),
    ]
    hut = shapely.box(160, -860, 172, -850)  # faceless, estimated height, crosses no tile edge
    b = pd.DataFrame(
        {
            "building_id": np.array([1001, 2147483900], dtype=np.int64),
            "tx": [TX, TX],
            "tz": [TZ, TZ],
            "fp": np.array([court, hut], dtype=object),
            "area": [court.area, hut.area],
            "wall_bottom": [182.5, 183.0],
            "eave_abs": [195.0, 189.4],
            "ridge_abs": [199.0, 192.9],
            "roof_shape": [3, 0],
            "use_class": [1, 5],
            "floors": [4, 2],
            "flats": [12, 0],
            "population": [21, 0],
            "has_faces": [True, False],
            "cap": [False, True],
            "flags": [bp.FLAG_RESIDENTIAL | bp.FLAG_NAMED, bp.FLAG_HEIGHT_EST],
        }
    )
    fz = np.array(faces, dtype=object)
    return bp.Prepared(b, fz, shapely.area(shapely.force_2d(fz)), np.array([0, 4, 4]))


def build() -> bytes:
    prep = _prepared()
    lines = [
        TileLine(
            KIND_ROAD, 7, FLAG_DRIVABLE, 7.5, np.array([[0.0, -500.0], [10.0, -500.0], [20.0, -495.0]]), None
        ),
        TileLine(
            KIND_ROAD,
            11,
            FLAG_BRIDGE | FLAG_HEIGHTS,
            3.0,
            np.array([[300.0, -300.0], [310.0, -300.0], [320.0, -300.0]]),
            np.array([190.0, 191.5, 190.0]),
        ),
        TileLine(KIND_RAIL, 2, 0, 2.6, np.array([[999.0, -10.0], [1005.0, -10.0]]), None),
    ]
    water = [(shapely.box(400, -700, 500, -600), 186.25)]
    n = 3
    terrain = 185.0 + np.arange((n + 2) ** 2, dtype=float) * 0.37
    raster = (np.arange(64, dtype=np.uint8) % 30).reshape(8, 8)
    raster[0, 0] = 255
    ox, oz = box_origin(TX, TZ)
    sections = {
        SEC_META: [
            Arr(np.array([TX, TZ, LOD, BASE], np.int32)),
            Arr(np.array([ox, oz, 1.0 / QSCALE, 1000], np.float32)),
        ],
        SEC_TERRAIN: [Arr(np.array([n, 50000], np.uint32)), Arr(quantize_h(terrain, BASE), delta=1)],
        SEC_LANDUSE: [Arr(np.array([8], np.uint32)), Arr(raster.reshape(-1))],
        SEC_WATER: _water_section(water, TX, TZ, BASE),
        SEC_TREES: _trees_section(
            np.array([[50.0, -950.0, 12.5, 32, 7.5], [60.0, -940.0, 18.0, 12, 6.0]]), TX, TZ, LOD
        ),
        SEC_LINES: _lines_section(lines, TX, TZ, BASE),
        SEC_BUILDINGS: bp.encode(prep, np.array([0, 1]), LOD, TX, TZ, BASE),
    }
    return gzip_bytes(encode_container(sections))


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
    blob = build()
    (HERE / "tile_fixture.bin.gz").write_bytes(blob)
    (HERE / "tile_fixture.json").write_text(json.dumps(expected(blob)) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote tile_fixture.bin.gz ({len(blob)} bytes) and tile_fixture.json")
