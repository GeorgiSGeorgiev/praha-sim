"""New houses over railway tracks (Masaryk station, Smíchov): they stand on a deck on columns, clear of the
trains, and the columns stand clear of tracks, roads and paths."""

from __future__ import annotations

import numpy as np
import shapely

from ..io import read_layer
from ..pack.fairs import Ground
from ..pack.frame import to_scene
from ..pack.grading_base import sample_dem

GRID_M = 9.0
RAIL_M, ROAD_M, PATH_M, HOUSE_M = 2.4, 0.8, 0.5, 0.6


class Rails:
    CLEAR_M = 6.6  # over the ground between the tracks: trains and their wires (estimate)
    SLAB_M = 0.9

    def __init__(self, ctx):
        r = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "rail")
        r = r[~r["tunnel"].to_numpy(dtype=bool)]
        lines = to_scene(r.geometry.to_numpy())
        self.tree = shapely.STRtree(lines)

    def under(self, shape) -> float:
        """Metres of track under an outline."""
        i = self.tree.query(shape, predicate="intersects")
        return float(sum(shapely.intersection(self.tree.geometries[k], shape).length for k in i))

    def level(self, shape, g: Ground) -> float:
        """The deck's top (m Bpv)."""
        p = shapely.get_coordinates(shapely.segmentize(shape.exterior, 3.0))
        ground = sample_dem(g.dem, p[:, 0].copy(), p[:, 1].copy())
        return float(np.nanpercentile(ground, 90)) + self.CLEAR_M + self.SLAB_M

    def clear(self, shape, g: Ground) -> tuple[shapely.Polygon, set[int]]:
        """(the deck without the houses that reach over it, no houses to remove: low roofs stay below)."""
        top = self.level(shape, g) - self.SLAB_M
        tall = [int(i) for i in g.t_house.query(shape, predicate="intersects") if not g.top[int(i)] < top]
        if not tall:
            return shape, set()
        left = shapely.difference(shape, shapely.union_all(shapely.buffer(g.houses[tall], HOUSE_M)))
        left = shapely.buffer(shapely.buffer(left, -1.0, join_style="mitre"), 1.0, join_style="mitre")
        parts = [p for p in shapely.get_parts(left) if p.geom_type == "Polygon"]
        best = max(parts, key=shapely.area) if parts else shapely.Polygon()
        return shapely.simplify(shapely.Polygon(best.exterior), 0.25), set()

    def columns(self, shape, g: Ground) -> list[list[float]]:
        """[x, ground y, z] of the columns."""
        x0, z0, x1, z1 = shape.bounds
        xs, zs = np.meshgrid(np.arange(x0 + 1.5, x1, GRID_M), np.arange(z0 + 1.5, z1, GRID_M))
        edge = shapely.get_coordinates(shapely.segmentize(shapely.buffer(shape, -1.0).exterior, GRID_M))
        xz = np.concatenate([np.column_stack([xs.ravel(), zs.ravel()]), edge])
        p = shapely.points(xz)
        ok = shapely.contains(shapely.buffer(shape, -0.6), p)
        for tree, by in (
            (self.tree, RAIL_M),
            (g.t_road, g.road_half + ROAD_M),
            (g.t_path, g.path_half + PATH_M),
            (g.t_house, HOUSE_M),
            (g.t_tram, RAIL_M),
        ):
            pi, ti = tree.query(p, predicate="dwithin", distance=float(np.max(by)))
            d = shapely.distance(p[pi], tree.geometries[ti])
            ok[pi[d < (by[ti] if np.ndim(by) else by)]] = False
        xz = xz[ok]
        keep: list[int] = []
        for i in range(len(xz)):
            if all(np.hypot(*(xz[i] - xz[k])) > 4.0 for k in keep):
                keep.append(i)
        xz = xz[keep]
        y = sample_dem(g.dem, xz[:, 0].copy(), xz[:, 1].copy())
        return [
            [round(float(a), 1), round(float(h), 2), round(float(b), 1)]
            for (a, b), h in zip(xz, y, strict=True)
        ]
