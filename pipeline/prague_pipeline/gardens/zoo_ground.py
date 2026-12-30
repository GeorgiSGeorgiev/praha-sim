"""Prague Zoo draws its enclosures itself (15_content zoo.json): there the gardens hold back, or every yard
would have the technical map's fence beside the zoo's own, and shrubs in its pools."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import shapely

from . import fences as fe

NEAR_M = 3.5  # a fence this close to an enclosure is that enclosure's
LEFT_M = 1.5  # shorter pieces left over go


def rings(zoo: Path) -> np.ndarray:
    """The enclosures' outlines (scene metres); none without a zoo."""
    if not zoo.exists():
        return np.empty(0, dtype=object)
    rows = json.loads(zoo.read_text(encoding="utf-8"))["enclosures"]
    out = [shapely.Polygon(np.reshape(e["ring"], (-1, 2))) for e in rows if len(e.get("ring") or []) >= 6]
    return shapely.make_valid(np.array(out, dtype=object)) if out else np.empty(0, dtype=object)


def hold_back(runs: fe.Runs, ground: np.ndarray) -> float:
    """Takes the runs out of the enclosures and from their edges; returns the metres gone.
    A gate goes whole."""
    if not len(ground):
        return 0.0
    near = shapely.union_all(shapely.buffer(ground, NEAR_M, quad_segs=2))
    shapely.prepare(near)
    out, gone = fe.Runs(), 0.0
    for row in zip(runs.line, runs.style, runs.height, runs.tone, runs.real, runs.front, strict=True):
        line, style = row[0], row[1]
        if not near.intersects(line):
            out.add(*row)
            continue
        left = [] if style >= fe.GATE else shapely.get_parts(shapely.difference(line, near))
        kept = [g for g in left if g.geom_type == "LineString" and g.length >= LEFT_M]
        gone += line.length - sum(g.length for g in kept)
        for g in kept:
            out.add(g, *row[1:])
    for name in ("line", "style", "height", "tone", "real", "front"):
        setattr(runs, name, getattr(out, name))
    return gone
