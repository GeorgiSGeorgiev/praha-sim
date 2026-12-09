"""Heights and flags for simulation polylines (network edges, transit shapes): `docs/schemas.md`
"Simulation globals". Ground vertices are left to the renderer's terrain (drape, 0xFFFF); only vertices on a
bridge deck (as 14_pack draws it) or in a tunnel carry a height."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from . import lines as ln
from .terrain_tiles import sample_dem

DRAPE = 0xFFFF
H_OFFSET_M = 150.0  # u16 = (y - 150 m) * 100
V_DECK, V_UNDER = 1, 2
DECK_SLACK_M = 1.0  # a vertex is on a deck within half its width + this
TUNNEL_TOL_M = 3.0
SURFACE_WINS_M = 0.5  # a tunnel must be this much nearer than any open line of its kind to claim a vertex
ROAD_GATE_M = 8.0  # a transit vertex rides a road bridge when the nearest drivable edge within this is one
RAIL_GATE_M = 8.0
DENSIFY_M = 10.0
METRO_FALLBACK_DEPTH_M = 15.0  # a metro vertex with no mapped tunnel near it: this far under the ground


def to_u16(y: np.ndarray) -> np.ndarray:
    return np.clip(np.rint((np.asarray(y, dtype=float) - H_OFFSET_M) * 100), 0, DRAPE - 1).astype(np.uint16)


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

    def rail_on_bridge(self, xz: np.ndarray) -> np.ndarray:
        """Per vertex: the nearest track (within RAIL_GATE_M) is a bridge track."""
        out = np.zeros(len(xz), dtype=bool)
        i, j, _ = self._nearest(self.rail_tree, xz, RAIL_GATE_M)
        out[i] = self.rail_bridge[j]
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
        cand = np.flatnonzero(gate)
        i, j, dist = self._nearest(tree, xz[cand], float(reach.max()) if len(reach) else 0.0)
        ok = dist <= reach[j] if len(j) else np.zeros(0, bool)
        i, j = cand[i[ok]], j[ok]
        for r in np.unique(j):
            sel = i[j == r]
            y[sel] = self.bh.heights(int(rows[r]), xz[sel], self.dem) + ln.DECK_LIFT_M
        return y, np.isfinite(y)

    def deck_near(self, xz: np.ndarray, kind: int, maxd: float) -> tuple[np.ndarray, np.ndarray]:
        """(y metres, distance) of the nearest drawn deck of `kind` within maxd, whatever its width;
        nan and inf where none."""
        rows, _reach, tree = self.deck[kind]
        y = np.full(len(xz), np.nan)
        dist = np.full(len(xz), np.inf)
        i, j, d = self._nearest(tree, xz, maxd)
        dist[i] = d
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

    def ground(self, xz: np.ndarray) -> np.ndarray:
        return sample_dem(self.dem, xz[:, 0], xz[:, 1])


def road_bridge_gate(edge_geoms: np.ndarray, edge_bridge: np.ndarray, edge_tunnel: np.ndarray | None = None):
    """Gate for transit vertices on roads: the nearest network edge within ROAD_GATE_M is a bridge.
    `gate.tunnel(xz)`: ... is a tunnel (after pack/under.py), so a bus on the street over a road tunnel
    is not flagged underground by the tunnel line under it (Letná, Klárov; user 2026-12-09)."""
    tree = _tree(edge_geoms)

    def nearest(xz: np.ndarray, flag: np.ndarray) -> np.ndarray:
        out = np.zeros(len(xz), dtype=bool)
        i, j, _ = HeightModel._nearest(tree, xz, ROAD_GATE_M)
        out[i] = flag[j]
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
            gate = hm.rail_on_bridge(xz)
        elif road_edge_bridge is not None:
            gate = np.full(n, road_edge_bridge)
        else:
            gate = road_gate(xz) if road_gate is not None else np.zeros(n, bool)
        yd, on = hm.deck_heights(xz, k, gate & ~np.isfinite(y))
        y[on] = yd[on]
        flags[on] |= V_DECK
        if mode == "tram" and k == ln.KIND_ROAD:
            continue  # a tram runs in a tram tunnel, not over a road tunnel under its street (pack/under.py)
        tk = mode if k == ln.KIND_RAIL and mode in RAIL_TUNNEL_CLASSES else k
        yt, under = hm.tunnel_heights(xz, tk)
        under &= ~on
        if k == ln.KIND_ROAD and road_edge_bridge is None and getattr(road_gate, "tunnel", None):
            under &= road_gate.tunnel(xz)
        y[under] = yt[under]
        flags[under] |= V_UNDER
    out = np.where(np.isfinite(y), to_u16(np.nan_to_num(y, nan=H_OFFSET_M)), DRAPE).astype(np.uint16)
    return out, flags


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
        yk, dk = hm.deck_near(xz[idx], k, WALK_DECK_M)
        better = dk < best_d
        best_y[better], best_d[better] = yk[better], dk[better]
    hit = np.isfinite(best_y)
    y[idx[hit]] = to_u16(best_y[hit])
    f[idx[hit]] |= V_DECK
    miss[idx[hit]] = False
    inner = miss.copy()
    inner[[0, -1]] = False  # an end still off every deck is on the land: it stays draped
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
