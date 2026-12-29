"""Heights and flags for simulation polylines (network edges, transit shapes): `docs/schemas.md`
"Simulation globals". Ground vertices are left to the renderer's terrain (drape, 0xFFFF); only vertices on a
bridge deck (as 14_pack draws it) or in a tunnel carry a height."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from . import lines as ln
from .deck_gaps import fill_deck_dips, fill_deck_gaps  # noqa: F401 (also re-exported)
from .grading_base import profile_height
from .terrain_tiles import sample_dem

DRAPE = 0xFFFF
H_OFFSET_M = 150.0  # u16 = (y - 150 m) * 100
V_DECK, V_UNDER = 1, 2
# on a deck at least HIGH_M over the ground under it (bit 16: the network uses 4 and 8 for walls). Agents
# up there and agents on the ground below never meet in the sim (user 2026-12-17: cars on a bridge
# stopped for every train under it); a low deck (an abutment) still meets the street it lands on.
V_HIGH = 16
HIGH_M = 3.5
# a street's own height, given beside an edge (lane_level.py): no deck's end, its height does not reach on
V_LEVEL = 32
DECK_SLACK_M = 1.0  # a vertex is on a deck within half its width + this
TUNNEL_TOL_M = 3.0
SURFACE_WINS_M = 0.5  # a tunnel must be this much nearer than any open line of its kind to claim a vertex
ROAD_GATE_M = 8.0  # a transit vertex rides a road bridge when the edge it runs along within this is one
# ... chosen by distance plus this many metres times (1 - |cos|) of the angle between the line and the
# edge: a street crossed (under a bridge, or under a bus on one) loses to the street the line runs along
# (user 2026-12-16, Nuselský most: a line in the valley took the deck height at every crossing vertex)
ALIGN_M = 10.0
END_LAND_M = (
    4.0  # an off-deck end of a bridge walkway is on the land only if the ground is this near the deck
)
RAIL_GATE_M = 8.0
# a tram vertex whose nearest track within this is a ground one runs on it, whatever road bridge is
# over it: under Bubenská the timetable shape ran 3-15 m off the mapped rails of the loop (user 2026-12-17)
ON_TRACK_M = 15.0
DENSIFY_M = 10.0
ROAD_LEVEL_M = 2.0  # a point this near a graded road's line is on that road
METRO_FALLBACK_DEPTH_M = 15.0  # a metro vertex with no mapped tunnel near it: this far under the ground


def to_u16(y: np.ndarray) -> np.ndarray:
    return np.clip(np.rint((np.asarray(y, dtype=float) - H_OFFSET_M) * 100), 0, DRAPE - 1).astype(np.uint16)


MOUTH_M = 40.0  # a bus goes underground this near to where a tunnel meets the open road
STREET_ALONG_M = 12.0  # ... and is on a street over the tunnel when one runs along its way this near
STREET_AHEAD_M = 15.0  # (as near this far ahead and behind too: a street that only crosses is not)
# a bus in a tunnel with no height of its own there: this far under the ground, going down at this grade
UNDER_COVER_M, UNDER_GRADE = 4.0, 0.09
SHORT_TUNNEL_M = 200.0
DRIVE_ON_M = 400.0  # a tunnel lost on the way goes on this far at most to its mouth
STRETCH_GAP_M = 150.0  # stretches underground this near to each other are one


def _tree(geoms: np.ndarray):
    return shapely.STRtree(geoms) if len(geoms) else None


# rail classes (lines.RAIL_CLASS) of the tunnels each transit mode may run in
RAIL_TUNNEL_CLASSES = {"tram": [2, 4], "rail": [1, 6]}


class HeightModel:
    """Deck and tunnel lookups built from the 14_pack `lines` table (scene frame)."""

    def __init__(self, lines: pd.DataFrame, bh: ln.BridgeHeights, th: ln.TunnelHeights, dem: Grid):
        if not lines.index.equals(pd.RangeIndex(len(lines))):
            raise ValueError("lines must have a positional index")
        self.bh, self.th, self.dem = bh, th, dem
        self.profiles = None  # the graded roads (grading.Profiles), for road_level
        kind = lines["kind"].to_numpy()
        geoms = lines["geometry"].to_numpy()
        width = lines["width_m"].to_numpy(dtype=float)
        bridge = lines["bridge"].to_numpy(dtype=bool)
        drop = lines["deck_drop"].to_numpy(dtype=bool) if "deck_drop" in lines else np.zeros(len(lines), bool)
        drawn = bridge & (bh.group >= 0) & ~drop
        self.deck: dict[int, tuple] = {}
        self.tunnel: dict[int | str, tuple] = {}
        for k in (ln.KIND_ROAD, ln.KIND_RAIL):
            rows = np.flatnonzero((kind == k) & drawn)
            self.deck[k] = (rows, width[rows] / 2 + DECK_SLACK_M, _tree(geoms[rows]))
        for k, tk in ((ln.KIND_ROAD, ln.KIND_ROAD_TUNNEL), (ln.KIND_RAIL, ln.KIND_RAIL_TUNNEL)):
            rows = np.flatnonzero(kind == tk)
            self.tunnel[k] = (rows, _tree(geoms[rows]))
        # where a road tunnel meets the open road
        ends = {}
        for k in (ln.KIND_ROAD_TUNNEL, ln.KIND_ROAD):
            g = geoms[np.flatnonzero(kind == k)]
            ends[k] = shapely.get_coordinates(
                [*shapely.get_point(g, 0), *shapely.get_point(g, -1)] if len(g) else []
            )
        inner, outer = ends[ln.KIND_ROAD_TUNNEL], ends[ln.KIND_ROAD]
        met = self._nearest(_tree(shapely.points(outer)) if len(outer) else None, inner, 3.0)[0]
        self.mouths = shapely.multipoints(inner[np.unique(met)]) if len(met) else None
        # stretches not at mouths: [x, z, metres, share with a street along, kept on it]
        self.stretches: list = []
        self.driven_on = 0  # vertices of buses underground beside or beyond the mapped tube
        self.kept_on_street = 0  # vertices of buses on a street over a tunnel they never drove into
        # rail tunnels by the mode that runs in them: a tram crossing over the metro tube under
        # Malostranská took the tube's height and vanished for a moment (user 2026-12-09)
        cls = lines["cls"].to_numpy()
        for mode, classes in RAIL_TUNNEL_CLASSES.items():
            rows = np.flatnonzero((kind == ln.KIND_RAIL_TUNNEL) & np.isin(cls, classes))
            self.tunnel[mode] = (rows, _tree(geoms[rows]))
        # open (not tunnel) lines per kind: a vertex nearer one of them than the tunnel is on the surface
        self.open: dict[int, object] = {
            k: _tree(geoms[np.flatnonzero(kind == k)]) for k in (ln.KIND_ROAD, ln.KIND_RAIL)
        }
        rail_rows = np.flatnonzero(kind == ln.KIND_RAIL)
        self.rail_bridge = bridge[rail_rows]
        self.rail_tree = _tree(geoms[rail_rows])
        # trams look only at tram tracks: under the main station's yard over Seifertova and under the
        # Negrelli viaduct the nearest track was the railway's, and the trams rode its deck (2026-12-17)
        tram_rows = np.flatnonzero((kind == ln.KIND_RAIL) & np.isin(cls, RAIL_TUNNEL_CLASSES["tram"]))
        self.tram_bridge = bridge[tram_rows]
        self.tram_tree = _tree(geoms[tram_rows])
        self.tram_kept_off_road_decks = 0  # tram vertices on their own track under a road bridge
        self.tram_kept_at: set[tuple[int, int]] = set()  # ... where (50 m cells)
        self.dips_filled = 0  # vertices set by deck_gaps.fill_deck_dips (dips, end jumps, spikes)

    # lookups ----------------------------------------------------------------------------------
    @staticmethod
    def _nearest(tree, xz: np.ndarray, maxd: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """(point index, tree index, distance) of the nearest geometry within maxd, one per point."""
        if tree is None or not len(xz):
            e = np.empty(0, dtype=np.int64)
            return e, e, np.empty(0)
        res, dist = tree.query_nearest(
            shapely.points(xz), max_distance=maxd, return_distance=True, all_matches=False
        )
        return res[0], res[1], dist

    def rail_on_bridge(self, xz: np.ndarray, tram: bool = False) -> np.ndarray:
        """Per vertex: the nearest track (within RAIL_GATE_M; a tram track with `tram`) is a bridge track."""
        out = np.zeros(len(xz), dtype=bool)
        tree, flag = (self.tram_tree, self.tram_bridge) if tram else (self.rail_tree, self.rail_bridge)
        i, j, _ = self._nearest(tree, xz, RAIL_GATE_M)
        out[i] = flag[j]
        return out

    def on_ground_track(self, xz: np.ndarray) -> np.ndarray:
        """Per vertex: the nearest tram track within ON_TRACK_M is no bridge."""
        out = np.zeros(len(xz), dtype=bool)
        i, j, _ = self._nearest(self.tram_tree, xz, ON_TRACK_M)
        out[i] = ~self.tram_bridge[j]
        return out

    def deck_width(self, xz: np.ndarray, kind: int = ln.KIND_ROAD) -> np.ndarray:
        """Full width (m) of the nearest drawn deck of `kind` the vertex lies on; nan where none."""
        rows, reach, tree = self.deck[kind]
        out = np.full(len(xz), np.nan)
        i, j, dist = self._nearest(tree, xz, float(reach.max()) if len(reach) else 0.0)
        ok = dist <= reach[j] if len(j) else np.zeros(0, bool)
        out[i[ok]] = (reach[j[ok]] - DECK_SLACK_M) * 2
        return out

    def on_hung_deck(self, xz: np.ndarray, kind: int = ln.KIND_RAIL) -> np.ndarray:
        """Per vertex: it lies on a deck hung inside a higher one (Metro C in the Nusle bridge girder)."""
        rows, reach, tree = self.deck[kind]
        out = np.zeros(len(xz), dtype=bool)
        hung = getattr(self.bh, "hung", {})
        if not hung:
            return out
        i, j, dist = self._nearest(tree, xz, float(reach.max()) if len(reach) else 0.0)
        ok = dist <= reach[j] if len(j) else np.zeros(0, bool)
        out[i[ok]] = np.isin(rows[j[ok]], list(hung))
        return out

    def deck_heights(self, xz: np.ndarray, kind: int, gate: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """(y metres, on a deck) for the vertices where `gate` is true and a deck of `kind` is under them."""
        rows, reach, tree = self.deck[kind]
        y = np.full(len(xz), np.nan)
        if tree is None or not gate.any():
            return y, np.isfinite(y)
        # the deck the line runs along, not the nearest: a line along the Nuselský most took the height
        # of a small Botič bridge straight below it (user 2026-12-16)
        jj, _ = along_edge(tree, tree.geometries, xz, float(reach.max()), reach)
        i = np.flatnonzero(gate & (jj >= 0))
        j = jj[i]
        for r in np.unique(j):
            sel = i[j == r]
            y[sel] = self.bh.heights(int(rows[r]), xz[sel], self.dem) + ln.DECK_LIFT_M
        return y, np.isfinite(y)

    def deck_near(self, xz: np.ndarray, kind: int, maxd: float) -> tuple[np.ndarray, np.ndarray]:
        """(y metres, distance) of the nearest drawn deck of `kind` within maxd, whatever its width;
        nan and inf where none."""
        rows, _reach, tree = self.deck[kind]
        y = np.full(len(xz), np.nan)
        # a crossing deck right under the point loses to a parallel one up to maxd away
        geoms = tree.geometries if tree is not None else None
        jj, dist = along_edge(tree, geoms, xz, maxd, align_m=2.0 * maxd)
        i = np.flatnonzero(jj >= 0)
        j = jj[i]
        for r in np.unique(j):
            sel = i[j == r]
            y[sel] = self.bh.heights(int(rows[r]), xz[sel], self.dem) + ln.DECK_LIFT_M
        return y, dist

    def tunnel_heights(
        self, xz: np.ndarray, kind: int | str, tol: float = TUNNEL_TOL_M, surface_wins: bool = True
    ) -> tuple[np.ndarray, np.ndarray]:
        """(y metres, inside a mapped tunnel of `kind`) per vertex; `kind` a line kind, or a transit
        mode ("tram", "rail") for the rail tunnels that mode runs in. `surface_wins` False for the metro,
        which is underground everywhere (only its depth is looked up)."""
        rows, tree = self.tunnel[kind]
        y = np.full(len(xz), np.nan)
        i, j, d = self._nearest(tree, xz, tol)
        # a surface line of the same kind as near (within SURFACE_WINS_M) wins: a bus on Milady
        # Horákové ran "underground" over the Blanka tunnel under the street (user 2026-12-09)
        base = kind if isinstance(kind, int) else ln.KIND_RAIL
        oi, _, od = self._nearest(self.open.get(base), xz[i], tol + SURFACE_WINS_M)
        near_open = np.full(len(i), np.inf)
        near_open[oi] = od
        if surface_wins:
            keep = d + SURFACE_WINS_M < near_open
            i, j = i[keep], j[keep]
        for r in np.unique(j):
            sel = i[j == r]
            y[sel] = self.th.heights(int(rows[r]), xz[sel])
        return y, np.isfinite(y)

    def _street_along(self, xz: np.ndarray) -> np.ndarray:
        """Per vertex: an open road runs along the line here, not only across it."""
        along = np.zeros(len(xz), dtype=bool)
        tree = self.open.get(ln.KIND_ROAD)
        i, j, _ = self._nearest(tree, xz, STREET_ALONG_M)
        if not len(i):
            return along
        way = np.gradient(xz, axis=0)
        way *= STREET_AHEAD_M / np.maximum(np.hypot(*way.T), 1e-9)[:, None]
        road = tree.geometries[j]
        near = [shapely.distance(shapely.points(xz[i] + k * way[i]), road) <= STREET_ALONG_M for k in (-1, 1)]
        # (a road is mapped in pieces: at the end of one, one of the two is enough)
        ends = shapely.distance(shapely.points(xz[i]), shapely.boundary(road)) <= STREET_AHEAD_M
        along[i] = (near[0] & near[1]) | (ends & (near[0] | near[1]))
        return along

    def driven_in(self, xz: np.ndarray, under: np.ndarray) -> np.ndarray:
        """`under` without the stretches a bus spends on a street over the tunnel: the timetable's shapes lie
        some metres off the street, and over the Blanka tunnel (Milady Horákové, Patočkova) buses went
        underground in its middle. A stretch is in the tunnel if it begins and ends at a mouth (or with the
        polyline), or if no street runs along most of it (the lines through Blanka under Stromovka). Pieces a
        short way apart are one stretch."""
        out = under.copy()
        d = np.flatnonzero(np.diff(np.r_[False, under, False].astype(int)))
        if not len(d):
            return out
        s = np.r_[0.0, np.cumsum(np.hypot(*np.diff(xz, axis=0).T))]
        on_street = self._street_along(xz)
        first, last = d[::2], d[1::2] - 1  # under[first:last + 1]
        apart = s[first[1:]] - s[last[:-1]] > STRETCH_GAP_M
        # ... and however far apart, where no mouth and no street along the way let it come up between them:
        # the shapes run between the two tubes of Blanka, and buses drove through Stromovka and the Vltava
        for k in np.flatnonzero(apart):
            a, b = int(last[k]), int(first[k + 1])
            apart[k] = self._near_mouth(xz[a : b + 1]) or on_street[a + 1 : b].mean() >= 0.5
        new = np.flatnonzero(np.r_[True, apart])
        for a, b in zip(first[new], last[np.r_[new[1:] - 1, len(last) - 1]], strict=True):
            run = under[a : b + 1]
            lost = [
                0 <= i and j < len(xz) and not self._near_mouth(xz[[i, j]])
                for i, j in ((a - 1, a), (b, b + 1))
            ]
            if any(lost):
                share = float(on_street[a : b + 1][run].mean())
                # (a short one with no mouth at either end: it came from the street and goes on along it)
                keep = share >= 0.5 or (all(lost) and s[b] - s[a] < SHORT_TUNNEL_M)
                at = xz[(a + b) // 2]
                self.stretches.append([int(at[0]), int(at[1]), int(s[b] - s[a]), round(share, 2), keep])
                if keep:
                    out[a : b + 1] = False
                    self.kept_on_street += int(run.sum())
                    continue
            # it is in the tunnel all the way between, and on from a lost end to the mouth or a street
            out[a : b + 1] = True
            if lost[0]:
                self._drive_on(out, xz, s, on_street, a, -1)
            if lost[1]:
                self._drive_on(out, xz, s, on_street, b, 1)
        self.driven_on += int((out & ~under).sum())
        return out

    def _near_mouth(self, line: np.ndarray) -> bool:
        if self.mouths is None:
            return False
        return bool(shapely.distance(shapely.LineString(line), self.mouths) <= MOUTH_M)

    def _drive_on(self, out: np.ndarray, xz: np.ndarray, s: np.ndarray, street, at: int, step: int) -> None:
        """On underground from vertex `at` until a mouth, a street along the way or DRIVE_ON_M; without
        one of the first two in reach the end stays where it is."""
        k = at + step
        while 0 <= k < len(xz) and abs(s[k] - s[at]) <= DRIVE_ON_M:
            if street[k] or self._near_mouth(xz[sorted((k - step, k))]):
                out[min(at, k) : max(at, k) + 1] = True
                out[k] = False
                return
            k += step

    def ground(self, xz: np.ndarray) -> np.ndarray:
        return sample_dem(self.dem, xz[:, 0], xz[:, 1])

    def road_level(self, xz: np.ndarray) -> np.ndarray:
        """The ground as drawn under a road: the graded profile of the road the point is on, else the DEM.
        In front of a tunnel the DEM is the hill the road is cut into, metres over it: a car took that
        height at the mouth and jumped onto the hill (user 2026-12-22)."""
        out = self.ground(xz)
        P = self.profiles
        if P is None or not len(P) or not len(xz):
            return out
        rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
        pts = shapely.points(xz)
        i, j = P.tree.query(pts, predicate="dwithin", distance=ROAD_LEVEL_M)
        keep = ~rail[j]
        i, j = i[keep], j[keep]
        if not len(i):
            return out
        d = shapely.distance(pts[i], P.geoms[j])
        order = np.lexsort((d, i))
        first = np.r_[True, i[order][1:] != i[order][:-1]]
        v, line = i[order][first], j[order][first]
        h = profile_height(P, line, shapely.line_locate_point(P.geoms[line], pts[v]))
        ok = np.isfinite(h)
        out[v[ok]] = h[ok]
        return out


def along_edge(
    tree,
    geoms: np.ndarray,
    xz: np.ndarray,
    maxd: float,
    reach: np.ndarray | None = None,
    align_m: float = ALIGN_M,
) -> tuple[np.ndarray, np.ndarray]:
    """Per vertex of the polyline `xz`: (the edge within maxd it runs along, -1 none; its distance, inf
    none), chosen by distance plus ALIGN_M x (1 - |cos|) of the angle between the polyline and the edge
    there. With `reach`, an edge counts only within its own reach (a deck's half width + slack)."""
    out = np.full(len(xz), -1, dtype=np.int64)
    dist = np.full(len(xz), np.inf)
    if tree is None or not len(xz):
        return out, dist
    pts = shapely.points(xz)
    i, j = tree.query(pts, predicate="dwithin", distance=maxd)
    if reach is not None and len(i):
        keep = shapely.distance(geoms[j], pts[i]) <= reach[j]
        i, j = i[keep], j[keep]
    if not len(i):
        return out, dist
    # the polyline's direction per vertex (central differences; ends one-sided)
    t = np.gradient(xz, axis=0) if len(xz) > 1 else np.array([[1.0, 0.0]])
    t /= np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-9)[:, None]
    g = geoms[j]
    s = shapely.line_locate_point(g, pts[i])
    a = shapely.line_interpolate_point(g, s - 1.0)
    b = shapely.line_interpolate_point(g, s + 1.0)
    d = np.column_stack([shapely.get_x(b) - shapely.get_x(a), shapely.get_y(b) - shapely.get_y(a)])
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    cos = np.abs((d * t[i]).sum(axis=1))
    dd = shapely.distance(g, pts[i])
    score = dd + align_m * (1.0 - cos)
    order = np.lexsort((score, i))  # by vertex, best score first
    first = np.ones(len(order), dtype=bool)
    first[1:] = i[order][1:] != i[order][:-1]
    out[i[order][first]] = j[order][first]
    dist[i[order][first]] = dd[order][first]
    return out, dist


def road_bridge_gate(edge_geoms: np.ndarray, edge_bridge: np.ndarray, edge_tunnel: np.ndarray | None = None):
    """Gate for transit vertices on roads: the nearest network edge within ROAD_GATE_M is a bridge.
    `gate.tunnel(xz)`: ... is a tunnel (after pack/under.py), so a bus on the street over a road tunnel
    is not flagged underground by the tunnel line under it (Letná, Klárov; user 2026-12-09)."""
    tree = _tree(edge_geoms)

    def nearest(xz: np.ndarray, flag: np.ndarray) -> np.ndarray:
        out = np.zeros(len(xz), dtype=bool)
        j, _ = along_edge(tree, edge_geoms, xz, ROAD_GATE_M)
        ok = j >= 0
        out[ok] = flag[j[ok]]
        return out

    def gate(xz: np.ndarray) -> np.ndarray:
        return nearest(xz, edge_bridge)

    gate.tunnel = (lambda xz: nearest(xz, edge_tunnel)) if edge_tunnel is not None else None
    return gate


def annotate(
    hm: HeightModel, xz: np.ndarray, mode: str, road_gate=None, road_edge_bridge: bool | None = None
) -> tuple[np.ndarray, np.ndarray]:
    """(u16 heights, u8 vflags) of one polyline's vertices. `mode`: road (buses, trolleybuses, network edges),
    rail (rail, funicular), tram (rails first, then roads), metro (underground everywhere), none (ferries).
    For roads, `road_edge_bridge` gates a whole network edge; else `road_gate(xz)` decides per vertex."""
    n = len(xz)
    y = np.full(n, np.nan)
    flags = np.zeros(n, dtype=np.uint8)
    if mode == "metro":
        y_t, hit = hm.tunnel_heights(xz, ln.KIND_RAIL, tol=6.0, surface_wins=False)
        y = np.where(hit, y_t, hm.ground(xz) - METRO_FALLBACK_DEPTH_M)
        return to_u16(y), np.full(n, V_UNDER, dtype=np.uint8)
    if mode == "none":
        return np.full(n, DRAPE, dtype=np.uint16), flags
    kinds = {"road": [ln.KIND_ROAD], "rail": [ln.KIND_RAIL], "tram": [ln.KIND_RAIL, ln.KIND_ROAD]}[mode]
    for k in kinds:
        if k == ln.KIND_RAIL:
            gate = hm.rail_on_bridge(xz, tram=mode == "tram")
        elif road_edge_bridge is not None:
            gate = np.full(n, road_edge_bridge)
        else:
            gate = road_gate(xz) if road_gate is not None else np.zeros(n, bool)
        if mode == "tram" and k == ln.KIND_ROAD and gate.any():
            # a tram on its own track keeps to it: under Bubenská's road bridge, running along it, a
            # tram took the deck height 6 m over its rails (user 2026-12-17)
            own = gate & hm.on_ground_track(xz)
            hm.tram_kept_off_road_decks += int(own.sum())
            hm.tram_kept_at.update((int(x) // 50 * 50, int(z) // 50 * 50) for x, z in xz[own])
            gate = gate & ~own
        yd, on = hm.deck_heights(xz, k, gate & ~np.isfinite(y))
        y[on] = yd[on]
        flags[on] |= V_DECK
        if mode == "tram" and k == ln.KIND_ROAD:
            continue  # a tram runs in a tram tunnel, not over a road tunnel under its street (pack/under.py)
        tk = mode if k == ln.KIND_RAIL and mode in RAIL_TUNNEL_CLASSES else k
        yt, under = hm.tunnel_heights(xz, tk)
        under &= ~on
        if k == ln.KIND_ROAD and road_edge_bridge is None and getattr(road_gate, "tunnel", None):
            under = hm.driven_in(xz, under & road_gate.tunnel(xz)) & ~on
            yt = _between(xz, yt, under, hm)
        y[under] = yt[under]
        flags[under] |= V_UNDER
    fill_deck_gaps(hm, xz, y, flags)
    hm.dips_filled += fill_deck_dips(hm, xz, y, flags)
    out = np.where(np.isfinite(y), to_u16(np.nan_to_num(y, nan=H_OFFSET_M)), DRAPE).astype(np.uint16)
    return out, flags


def _between(xz: np.ndarray, y: np.ndarray, under: np.ndarray, hm: HeightModel) -> np.ndarray:
    """Heights of the underground vertices the tube's axis gave none: evenly between those that have one and
    the ground where the stretch comes up. In a long tunnel all have its cover: the axis of Blanka is
    an estimate, less than 3 m under the Vltava, and buses came up there again (pack/under.py settle)."""
    miss = under & ~np.isfinite(y)
    s = np.r_[0.0, np.cumsum(np.hypot(*np.diff(xz, axis=0).T))]
    g = hm.ground(xz)
    d = np.flatnonzero(np.diff(np.r_[False, under, False].astype(int)))
    out = y.copy()
    for a, b in zip(d[::2], d[1::2], strict=True):  # under[a:b]
        k = np.arange(max(a - 1, 0), min(b + 1, len(xz)))
        level = np.where(under[k], y[k], g[k])
        have, need = np.isfinite(level), np.isfinite(g[k]) & miss[k]
        long = s[b - 1] - s[a] >= SHORT_TUNNEL_M
        if not (need.any() or long) or not (have & under[k]).any():
            continue
        way = np.minimum(s[k] - s[a - 1] if a else np.inf, s[b] - s[k] if b < len(xz) else np.inf)
        cover = np.minimum(UNDER_COVER_M, UNDER_GRADE * way)
        if long:
            need = np.isfinite(g[k]) & under[k]
        out[k[need]] = np.minimum(np.interp(s[k], s[k][have], level[have]), g[k] - cover)[need]
    return out


def mark_high(hm: HeightModel, xz: np.ndarray, y: np.ndarray, flags: np.ndarray) -> np.ndarray:
    """flags with V_HIGH added where a deck vertex (with a height, not underground) stands HIGH_M or
    more over the terrain under it. `y`: u16 heights (DRAPE: none)."""
    on = (y != DRAPE) & ((flags & V_DECK) > 0) & ((flags & V_UNDER) == 0)
    if not on.any():
        return flags
    idx = np.flatnonzero(on)
    above = y[idx].astype(float) / 100 + H_OFFSET_M - hm.ground(np.asarray(xz)[idx])
    out = flags.copy()
    out[idx[np.nan_to_num(above, nan=0.0) >= HIGH_M]] |= np.uint8(V_HIGH)
    return out


WALK_DECK_M = 15.0  # a walkway on a bridge takes the nearest drawn deck within this


def walk_heights(hm: HeightModel, xz: np.ndarray, bridge: bool) -> tuple[np.ndarray, np.ndarray, int, int]:
    """(u16 heights, u8 vflags, vertices off a deck, of them still filled by interpolation) of one
    walkway. On a bridge every vertex is on the structure: a footway mapped beside the carriageway
    (beyond the road deck's half width), a path on a rail bridge or a gap between two decks used to
    drape onto the riverbed, and people walked under the bridge (user report 2026-12-04). Such
    vertices take the nearest road or rail deck within WALK_DECK_M; any left between two deck
    vertices are interpolated along the walkway (towards the ground at a draped end)."""
    y, f = annotate(hm, xz, "road", road_edge_bridge=bridge)
    miss = (y == DRAPE) & (f & V_UNDER == 0)
    if not bridge or not miss.any():
        return y, f, 0, 0
    off = int(miss.sum())
    idx = np.flatnonzero(miss)
    best_y, best_d = np.full(len(idx), np.nan), np.full(len(idx), np.inf)
    for k in (ln.KIND_ROAD, ln.KIND_RAIL):
        yk, dk = hm.deck_near(xz, k, WALK_DECK_M)  # the whole walkway: its direction picks the deck
        yk, dk = yk[idx], dk[idx]
        better = dk < best_d
        best_y[better], best_d[better] = yk[better], dk[better]
    hit = np.isfinite(best_y)
    y[idx[hit]] = to_u16(best_y[hit])
    f[idx[hit]] |= V_DECK
    miss[idx[hit]] = False
    # an end still off every deck is on the land (it stays draped) where the ground there is near the
    # edge's nearest deck height; with the ground far below it is mid-span (a node between two decks,
    # by a pier or a stair) and keeps that deck height: it was pulled down to the valley floor (user
    # 2026-12-16, Nuselský most)
    on = np.flatnonzero(~miss & (y != DRAPE))
    if len(on):
        for e in (0, len(y) - 1):
            if miss[e]:
                near = on[np.argmin(np.abs(on - e))]
                if float(hm.ground(xz[[e]])[0]) < y[near] / 100.0 + H_OFFSET_M - END_LAND_M:
                    y[e] = y[near]
                    f[e] |= V_DECK
                    miss[e] = False
    inner = miss.copy()
    inner[[0, -1]] = False
    if inner.any() and (y != DRAPE).any():
        cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xz, axis=0).T))])
        ref = y.astype(float)
        use = y != DRAPE
        for e in (0, -1):
            if miss[e]:  # a draped end pulls the interpolation down to the ground there
                ref[e] = float(to_u16(hm.ground(xz[[e]]))[0])
                use[e] = True
        y[inner] = np.rint(np.interp(cum[inner], cum[use], ref[use])).astype(np.uint16)
        f[inner] |= V_DECK
    ym = np.where(y == DRAPE, np.nan, y / 100.0 + H_OFFSET_M)
    if fill_deck_dips(hm, xz, ym, f):
        y = np.where(np.isfinite(ym), to_u16(np.nan_to_num(ym, nan=H_OFFSET_M)), DRAPE).astype(np.uint16)
    return y, f, off, int(inner.sum())


def densify_flagged(xz: np.ndarray, flagged: np.ndarray, step: float = DENSIFY_M) -> np.ndarray:
    """Split segments with a flagged end vertex into pieces of at most `step` metres."""
    if len(xz) < 2 or not flagged.any():
        return xz
    seg = np.diff(xz, axis=0)
    length = np.hypot(seg[:, 0], seg[:, 1])
    hot = flagged[:-1] | flagged[1:]
    parts = np.where(hot, np.maximum(np.ceil(length / step), 1), 1).astype(int)
    idx = np.repeat(np.arange(len(seg)), parts)
    t = np.concatenate([np.arange(p) / p for p in parts])
    return np.vstack([xz[:-1][idx] + seg[idx] * t[:, None], xz[-1:]])
