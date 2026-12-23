"""The directed link graph of 11_demand_assignment: the 06 drivable graph with links in the order
the web builds them (edge e gives link 2e = u -> v and link 2e + 1 = v -> u, missing when one-way)."""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass

import numpy as np
import pandas as pd
import shapely

from ..context import Context
from ..io import read_layer
from ..pack.sim_network import GRAPH_BUFFER_M
from . import constants as K


def norm_name(s: object) -> str:
    """Case- and diacritics-insensitive street name key."""
    if not isinstance(s, str):
        return ""
    d = unicodedata.normalize("NFKD", s)
    return "".join(c for c in d if not unicodedata.combining(c)).casefold().strip()


@dataclass
class Net:
    """Nodes, edges and directed links (2 per edge; `valid` is false for the reverse of a one-way)."""

    node_xy: np.ndarray  # (N, 2) EPSG:5514
    node_boundary: np.ndarray  # (N,) bool
    node_signal: np.ndarray  # (N,) bool
    edge_id: np.ndarray  # (E,) 06 edge_id
    edge_u: np.ndarray  # (E,) node index
    edge_v: np.ndarray
    edge_cls: np.ndarray
    edge_name: np.ndarray  # (E,) normalised name ("" when unnamed)
    edge_link: np.ndarray  # (E,) bool: a slip road / ramp
    edge_len: np.ndarray  # (E,) m
    edge_oneway: np.ndarray  # (E,) bool
    lanes: np.ndarray  # (2E,) 0 where invalid
    speed_kmh: np.ndarray  # (2E,) float, same rounding as network.bin
    edge_tram: np.ndarray | None = None  # (E,) bool: tram tracks on the carriageway (06 `tram`)
    edge_counted: np.ndarray | None = None  # (E,) bool: a street of the TSK count network (tsk.py)

    @property
    def n_nodes(self) -> int:
        return len(self.node_xy)

    @property
    def n_edges(self) -> int:
        return len(self.edge_id)

    @property
    def n_links(self) -> int:
        return 2 * self.n_edges

    @property
    def valid(self) -> np.ndarray:
        return self.lanes > 0

    def link_from(self) -> np.ndarray:
        out = np.empty(self.n_links, dtype=np.int64)
        out[0::2], out[1::2] = self.edge_u, self.edge_v
        return out

    def link_to(self) -> np.ndarray:
        out = np.empty(self.n_links, dtype=np.int64)
        out[0::2], out[1::2] = self.edge_v, self.edge_u
        return out

    def link_cls(self) -> np.ndarray:
        return np.repeat(self.edge_cls, 2)

    def link_len(self) -> np.ndarray:
        return np.repeat(self.edge_len, 2)

    def link_rank(self) -> np.ndarray:
        """Class for speeds and capacities: a street TSK counts carries city traffic, whatever OSM calls
        it (Štěpánská or Křižíkova are "residential" there), so it ranks as COUNTED_CLASS at least."""
        c = self.edge_cls
        if self.edge_counted is not None:
            c = np.where(self.edge_counted, np.minimum(c, K.COUNTED_CLASS), c)
        return np.repeat(c, 2)

    def capacity(self) -> np.ndarray:
        """veh/h per link (0 where invalid)."""
        per_lane = np.array([0] + [K.CAP_PER_LANE[c] for c in range(1, 10)], dtype=float)
        rank = self.link_rank()
        # a main carriageway of its own that runs on without signals (5. května, Dobříšská, a tunnel)
        fast = (rank <= K.EXPRESS_MAX_CLASS) & np.repeat(self.edge_oneway, 2) & (self.lanes >= 2)
        fast &= ~self.node_signal[self.link_to()]
        cap = self.lanes * np.where(fast, K.EXPRESS_CAP, per_lane[rank])
        if self.edge_tram is not None:
            cap = np.where(np.repeat(self.edge_tram, 2), cap * K.TRAM_CAP_FACTOR, cap)
        return cap

    def free_flow_min(self) -> np.ndarray:
        """Minutes per link: length at min(limit, class cap) plus the delay at the node it enters."""
        cls = self.link_rank()
        cap = np.array([999.0] + [K.CLASS_SPEED_CAP_KMH.get(c, 999.0) for c in range(1, 10)])[cls]
        v = np.minimum(self.speed_kmh, cap)
        if self.edge_tram is not None:
            v = np.where(np.repeat(self.edge_tram, 2), v * K.TRAM_SPEED_FACTOR, v)
        run = self.link_len() / (v / 3.6)
        by_cls = np.array([0.0] + [K.NODE_DELAY_S[c] for c in range(1, 10)])[cls]
        delay = np.where(self.node_signal[self.link_to()], K.SIGNAL_DELAY_S, by_cls)
        return (run + delay) / 60.0

    def effective_kmh(self) -> np.ndarray:
        """Free-flow average speed including the delays (at least 3 km/h)."""
        v = self.link_len() / (self.free_flow_min() * 60.0) * 3.6
        return np.clip(v, K.MIN_SPEED_KMH, np.maximum(self.speed_kmh, K.MIN_SPEED_KMH))


def from_frames(edges: pd.DataFrame, nodes: pd.DataFrame, boundary: np.ndarray) -> Net:
    signals = nodes["signals"].fillna(False).to_numpy(dtype=bool)
    n_idx = pd.Index(nodes["node_id"])
    u, v = n_idx.get_indexer(edges["u"]), n_idx.get_indexer(edges["v"])
    if (u < 0).any() or (v < 0).any():
        raise RuntimeError("06 edges reference missing nodes")
    one = edges["oneway"].to_numpy(dtype=int) == 1
    fw = np.maximum(1, edges["lanes_fwd"].fillna(1).to_numpy(dtype=int))
    bw = np.where(one, 0, np.maximum(1, edges["lanes_bwd"].fillna(1).to_numpy(dtype=int)))
    lanes = np.empty(2 * len(edges), dtype=np.int64)
    lanes[0::2], lanes[1::2] = fw, bw
    speed = np.rint(edges["speed_mps"].to_numpy(dtype=float) * 3.6).clip(1, 255)
    geom = nodes.geometry.to_numpy()
    return Net(
        node_xy=np.column_stack([shapely.get_x(geom), shapely.get_y(geom)]),
        node_boundary=boundary,
        node_signal=signals,
        edge_id=edges["edge_id"].to_numpy(dtype=np.int64),
        edge_u=u.astype(np.int64),
        edge_v=v.astype(np.int64),
        edge_cls=edges["class_id"].to_numpy(dtype=np.int64),
        edge_name=np.array([norm_name(n) for n in edges["name"]], dtype=object),
        edge_link=edges["link"].fillna(False).to_numpy(dtype=bool),
        edge_len=edges["length_m"].to_numpy(dtype=float),
        edge_oneway=one,
        lanes=lanes,
        speed_kmh=np.repeat(speed, 2),
        edge_tram=edges["tram"].fillna(False).to_numpy(dtype=bool) if "tram" in edges else None,
    )


def load(ctx: Context, area_5514) -> Net:
    gpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    edges, nodes = read_layer(gpkg, "edges"), read_layer(gpkg, "nodes")
    return from_frames(edges, nodes, cut_mask(nodes.geometry.to_numpy(), area_5514))


def cut_mask(nodes_geom: np.ndarray, area_5514) -> np.ndarray:
    """Nodes beyond the line where 06 cut the graph off (boundary_mask also takes the last 50 m inside
    it, whose junctions are whole and are not entries)."""
    buf = area_5514.buffer(GRAPH_BUFFER_M)
    return ~shapely.contains_xy(buf, shapely.get_x(nodes_geom), shapely.get_y(nodes_geom))
