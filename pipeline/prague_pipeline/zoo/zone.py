"""The barriers of one enclosure as lines, its ditches as holes, and the ground left to its animals.

`front` and `back` list the barriers from the visitor inwards. The first stands on the outline; each further
one stands further in, and its ends turn back to the outline: the ring round the animals is always closed.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
import shapely
from shapely.geometry import LineString, Polygon

from .enclosures import Enclosure

DITCH_M = 2.6  # wide
MOAT_M = 3.6
BEHIND = {"wall": 0.12, "rail": 0.9, "wood": 0.8, "ropefence": 0.9, "logfence": 0.9, "glass": 0.9}
# half the thickness of a barrier as web barriers.ts draws it (zoo/sign-spot.ts has the same)
THICK_M = {"rocks": 1.15, "wall": 0.24, "logfence": 0.12}
BASALT_M = 0.45  # columns stand closer than boulders
HOLES = ("ditch", "water")
BANK_H = 0.5  # `water` lower than this is an island's bank, no moat of its own
INSTEAD = {"type": "mesh", "height_m": 2.0}  # where an island's outline has no water after all


@dataclass
class Zone:
    lines: list[tuple[str, float, str, np.ndarray]] = field(
        default_factory=list
    )  # type, height, side, points
    holes: list[tuple[object, float, int]] = field(default_factory=list)  # polygon, depth, 1 = water
    land: object = None  # the ground inside every barrier


def thick(kind: str, basalt: bool = False) -> float:
    return BASALT_M if basalt and kind == "rocks" else THICK_M.get(kind, 0.08)


def _strip(line: np.ndarray, d: float, ring: Polygon):
    closed = np.allclose(line[0], line[-1])
    if closed:
        return ring.difference(ring.buffer(-d, join_style="mitre"))
    return (
        LineString(line).buffer(d, cap_style="flat", join_style="mitre", mitre_limit=2.0).intersection(ring)
    )


def _biggest(g):
    return max(shapely.get_parts(g), key=lambda p: p.area, default=Polygon())


def _inner(ring: Polygon, rest: Polygon) -> list[np.ndarray]:
    """The part of `rest`'s outline that is not the ring's own."""
    cut = rest.exterior.difference(ring.exterior.buffer(0.03))
    if cut.is_empty:
        return []
    merged = shapely.line_merge(cut) if cut.geom_type != "LineString" else cut
    out = []
    for g in shapely.get_parts(merged):
        if g.length > 0.3:
            out.append(np.asarray(g.simplify(0.05).coords))
    return out


def _to_ring(line: np.ndarray, ring: Polygon) -> np.ndarray:
    """An inner line whose open ends are drawn on to the outline."""
    if np.allclose(line[0], line[-1]):
        return line
    ends = []
    for p in (line[0], line[-1]):
        q = ring.exterior.interpolate(ring.exterior.project(shapely.Point(p)))
        ends.append(np.array([q.x, q.y]))
    return np.vstack([ends[0], line, ends[1]])


def layers(rec: dict, kind: str) -> list[dict]:
    """The barriers on a side of this kind, from the visitor inwards."""
    if kind in ("house", "moat"):
        return []
    got = rec[kind]
    if got[0]["type"] == "water" and got[0]["height_m"] <= BANK_H:
        return [INSTEAD]
    return got


def zone(e: Enclosure, wet) -> Zone:
    z = Zone()
    ring = e.ring
    size = math.sqrt(ring.area)
    taken = []
    for kind, p in e.sides:
        off = 0.0
        prev = None
        for lay in layers(e.rec, kind):
            t, h = lay["type"], float(lay["height_m"])
            if t in HOLES:
                wide = min(DITCH_M if t == "ditch" else MOAT_M, 0.16 * size)
                a = off + (0.35 if prev else 0.0)
                outer, inner = _strip(p, max(a, 0.01), ring), _strip(p, a + wide, ring)
                band = _biggest(inner.difference(outer))
                off = a + wide
                # (a mapped moat is there already)
                if band.area > 1.0 and band.intersection(wet).area < 0.35 * band.area:
                    band = band.simplify(0.05)
                    z.holes.append((band, min(h, 0.8 * wide), int(t == "water")))
                    taken += [inner, band]
                if prev is None:
                    z.lines.append(("rail", 1.1, kind, p))
            elif prev is None:
                z.lines.append((t, h, kind, p))
            else:
                off += BEHIND.get(prev, 0.9) if off or prev != "wall" else BEHIND["wall"]
                strip = _strip(p, off, ring)
                rest = _biggest(ring.difference(strip))
                for q in _inner(ring, rest):
                    if shapely.LineString(q).distance(LineString(p)) < off + 0.3:
                        z.lines.append((t, h, kind, _to_ring(q, ring)))
                taken.append(strip)
            prev = t
    # nobody walks through the stones of a rock wall
    basalt = bool(e.rec.get("has", {}).get("basalt"))
    taken += [LineString(p).buffer(thick(t, basalt)) for t, _, _, p in z.lines if t in THICK_M]
    z.land = _biggest(ring.difference(shapely.union_all(taken))) if taken else ring
    return z


def closed(e: Enclosure, z: Zone) -> float:
    """Metres of the outline that no barrier, house or water holds (0 = no gap)."""
    held = [LineString(p) for k, p in e.sides if k in ("house", "moat")]
    held += [LineString(p) for _, _, _, p in z.lines]
    held += [h.exterior for h, _, _ in z.holes]
    return float(e.ring.exterior.difference(shapely.union_all(held).buffer(0.08)).length)
