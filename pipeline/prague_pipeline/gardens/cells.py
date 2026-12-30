"""gardens/<i>_<j>.json.gz: what stands and lies in the gardens of one square of CELL_M, for the renderer.

Whole centimetres from the square's north-west corner; every point after the first as a step from the one
before. A run or an area belongs to the square of its middle, so it may reach over the edge.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import numpy as np
import shapely

from ..pack.binfmt import gzip_bytes

VERSION = 1
CELL_M = 500


def key_of(x: float, z: float) -> tuple[int, int]:
    return int(np.floor(x / CELL_M)), int(np.floor(z / CELL_M))


def steps(xy: np.ndarray, x0: float, z0: float) -> list[int]:
    c = np.round((xy - (x0, z0)) * 100).astype(np.int64)
    return np.diff(c, axis=0, prepend=0).ravel().tolist()


class Cells:
    def __init__(self, keep_out: np.ndarray = ()) -> None:
        """`keep_out`: ground on which nothing of the gardens lies or stands (the zoo's enclosures)."""
        self.no = shapely.union_all(keep_out) if len(keep_out) else None
        if self.no is not None:
            shapely.prepare(self.no)
        self.barred = 0
        self.at: dict[tuple[int, int], dict[str, list]] = {}

    def _put(self, what: str, mid, row) -> None:
        if what != "runs" and self.no is not None and shapely.contains_xy(self.no, *mid):
            self.barred += 1
            return
        k = key_of(*mid)
        c = self.at.setdefault(k, {"runs": [], "areas": [], "things": []})
        c[what].append(row(k[0] * CELL_M, k[1] * CELL_M))

    def run(self, line, style: int, height: float, tone: int, real: bool) -> None:
        xy = shapely.get_coordinates(line)
        self._put(
            "runs",
            xy[len(xy) // 2],
            lambda x0, z0: [style, round(height * 100), tone, int(real), *steps(xy, x0, z0)],
        )

    def area(self, poly, kind: int, tone: int, real: bool, height: float = 0.0) -> None:
        rings = [poly.exterior, *poly.interiors]
        xy = [shapely.get_coordinates(r)[:-1] for r in rings]
        mid = (xy[0].min(axis=0) + xy[0].max(axis=0)) / 2
        self._put(
            "areas",
            mid,
            lambda x0, z0: [kind, round(height * 100), tone, int(real), [steps(r, x0, z0) for r in xy]],
        )

    def thing(self, x: float, z: float, kind: int, angle: float, var: int, real: bool) -> None:
        def row(x0, z0):
            return [
                kind,
                round((x - x0) * 100),
                round((z - z0) * 100),
                round(np.degrees(angle)) % 360,
                var,
                int(real),
            ]

        self._put("things", (x, z), row)

    def files(self) -> dict[str, bytes]:
        out = {}
        for (i, j), c in sorted(self.at.items()):
            doc = {"version": VERSION, "x": i * CELL_M, "z": j * CELL_M} | c
            out[f"{i}_{j}.json.gz"] = gzip_bytes(json.dumps(doc, separators=(",", ":")).encode())
        return out


def publish(src: Path, web: Path) -> dict:
    """Copies the squares into the published data; returns their entry in index.json."""
    to = web / "gardens"
    if to.exists():
        shutil.rmtree(to)
    shutil.copytree(src, to)
    has = sorted(f.name.removesuffix(".json.gz") for f in to.glob("*.json.gz"))
    return {"cell": CELL_M, "path": "gardens/{key}.json.gz", "has": has}
