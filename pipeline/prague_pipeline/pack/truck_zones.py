"""Heavy-vehicle access flags per network edge (network.bin.gz section 4), from truck_rules.yaml.

No open polygon of Prague's truck zones exists (truck_rules.yaml geodata_note), so each rule carries a
`proxy`, an estimate: whole cadastral areas (RÚIAN KÚ, 01_boundaries), optionally a part of one north
of a cut line through named streets, and the streets that form the boundary (they stay outside: the
magistrála carries through traffic). The 12 t transit ban is a list of signed streets.

An edge is inside a zone when its middle lies INSET_M inside the polygon and its name is not one of the
boundary streets. The bits (docs/schemas.md, web/src/sim/data/network.ts ACC_*):
"""

from __future__ import annotations

import numpy as np
import shapely

ACC_TRUCK6 = 1  # inside the over-6 t zone (all days, permit holders only)
ACC_TRUCK35_DAY = 2  # inside the over-3.5 t historic-centre zone (Mon-Fri 08-18, permit holders only)
ACC_NO_TRANSIT12 = 4  # over-12 t transit ban (destination traffic only)
ACC_BUS_NO = 8  # non-PID buses banned (the 3.5 t zone, at all times)
ACC_BITS = (ACC_TRUCK6, ACC_TRUCK35_DAY, ACC_NO_TRANSIT12, ACC_BUS_NO)

RULE_BITS = {
    "truck-zone-6t-wider-centre": ACC_TRUCK6,
    "truck-zone-3-5t-historic-centre": ACC_TRUCK35_DAY | ACC_BUS_NO,
    "truck-transit-12t-d0-approaches": ACC_NO_TRANSIT12,
}
INSET_M = 15.0  # an edge's middle this far inside the polygon is in the zone
CUT_REACH_M = 3000.0  # the cut line runs on this far past its streets' ends (east and west)
CUT_NEAR_M = 50.0  # the cut streets' edges within this of the area being cut


def _check_bits() -> None:
    seen = 0
    for b in ACC_BITS:
        if b & seen or b & (b - 1):
            raise ValueError(f"access bit {b} collides or is not a single bit")
        seen |= b


_check_bits()


def north_of(area, cut: list[np.ndarray]):
    """The part of `area` north of the line through the cut streets' vertices (west to east), the line
    run on CUT_REACH_M past both ends (EPSG:5514: x east, y north)."""
    if not cut:
        return area
    pts = np.vstack(cut)
    pts = pts[np.argsort(pts[:, 0], kind="stable")]
    top = max(area.bounds[3], pts[:, 1].max()) + CUT_REACH_M
    x0, x1 = pts[0, 0] - CUT_REACH_M, pts[-1, 0] + CUT_REACH_M
    ring = np.vstack([[x0, pts[0, 1]], pts, [x1, pts[-1, 1]], [x1, top], [x0, top]])
    half = shapely.make_valid(shapely.Polygon(ring))
    return shapely.intersection(area, half)


def zone_polygon(
    proxy: dict, ku_names: np.ndarray, ku_geoms: np.ndarray, names: np.ndarray, geoms: np.ndarray
):
    """The proxy's polygon (EPSG:5514), or None when it names no area. `names` / `geoms`: road edges."""
    parts = [ku_geoms[ku_names == n] for n in proxy.get("cadastral_areas") or []]
    polys = [shapely.union_all(p) for p in parts if len(p)]
    part = proxy.get("part_of")
    if isinstance(part, dict):
        area = ku_geoms[ku_names == part.get("area")]
        if len(area):
            area = shapely.union_all(area)
            near = shapely.intersects(geoms, area.buffer(CUT_NEAR_M))
            on = near & np.isin(names, part.get("north_of_streets") or [])
            cut = [shapely.get_coordinates(g) for g in geoms[on]]
            polys.append(north_of(area, cut))
    return shapely.union_all(polys) if polys else None


def access_flags(
    rules: list[dict], ku_names: np.ndarray, ku_geoms: np.ndarray, names: np.ndarray, geoms: np.ndarray
) -> tuple[np.ndarray, dict]:
    """Per edge (EPSG:5514 line `geoms`, street `names`): the ACC_* bits; counts per rule."""
    names = np.asarray(names, dtype=object)
    out = np.zeros(len(geoms), dtype=np.uint8)
    counts: dict[str, int] = {}
    mid = shapely.line_interpolate_point(geoms, 0.5, normalized=True)
    for r in rules:
        bit = RULE_BITS.get(r.get("id", ""))
        proxy = r.get("proxy")
        if not bit or not isinstance(proxy, dict):
            continue
        inside = np.zeros(len(geoms), dtype=bool)
        poly = zone_polygon(proxy, ku_names, ku_geoms, names, geoms)
        if poly is not None and not poly.is_empty:
            inside = shapely.contains(poly.buffer(-INSET_M), mid)
        if proxy.get("streets"):
            inside |= np.isin(names, proxy["streets"])
        inside &= ~np.isin(names, proxy.get("boundary_streets") or [])
        out[inside] |= np.uint8(bit)
        counts[r["id"]] = int(inside.sum())
    return out, counts
