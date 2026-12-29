"""Transit shapes as the vehicles run them (docs/schemas.md, "Shapes as vehicles run them"): trams on the
right-hand track, rail on the nearest rail track, buses on the kerb lane, tunnel and metro flags from the
mapped ways. Pure geometry is in transit/snap.py; this module loads the 06 layers and keeps the counters."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from ..context import Context
from ..io import read_layer
from ..transit import snap
from ..transit.extend import TrackWalker, extend_shape
from . import metro_profile as mp
from . import rail_prune
from . import sim_heights as sh
from .frame import krovak_to_scene, scene_to_krovak

TRAM, METRO, RAIL, BUS, FUNICULAR, TROLLEYBUS = 0, 1, 2, 3, 7, 11
MODE_NAME = {0: "tram", 1: "metro", 2: "rail", 3: "bus", 4: "ferry", 7: "funicular", 11: "trolleybus"}
FLAG_RADIUS_M = 3.0  # a vertex is in a tunnel when the nearest way of its family within this is one
METRO_RADIUS_M = 8.0
LINE_RADIUS_M = 60.0  # a metro vertex takes the line letter of the nearest named subway way within this
FAMILY = {"tram": {"tram"}, "rail": {"rail", "light_rail"}, "subway": {"subway"}}
FAMILY_OF_MODE = {TRAM: "tram", RAIL: "rail", FUNICULAR: "rail", METRO: "subway"}
# trams come in from behind their first stop and drive on past their last one along the tracks this
# far (transit/extend.py): a terminus in view showed them appear and vanish at the stop (M5 part 1)
TRAM_RUN_M = 400.0
# buses likewise along the drivable roads (never against a one-way street), from a shape end within
# BUS_START_M of a road centreline (GTFS bus shapes follow the centreline, not the kerb lane)
BUS_RUN_M = 400.0
BUS_START_M = 8.0


TWO_WAY_BUSWAY_M = 6.0
BUS_HALF_M, KERB_SLACK_M = 1.28, 0.4


def busways(gpkg):
    """The ways only buses may use, above ground: they are not in the network of the cars (06 edges)."""
    ways = read_layer(gpkg, "ways", columns=["highway", "width_m", "tunnel"])
    keep = (ways["highway"] == "busway") & ~ways["tunnel"].fillna(False).astype(bool)
    return ways[keep.to_numpy()].reset_index(drop=True)


@dataclass
class Maps:
    """Arc length along a shape before (`old`, 5514 m) and after (`new`) snapping."""

    old: np.ndarray
    new: np.ndarray


@dataclass
class Totals:
    km_in: dict[int, float] = field(default_factory=dict)
    km_snapped: dict[int, float] = field(default_factory=dict)
    km_under: dict[int, float] = field(default_factory=dict)
    km_scene: dict[int, float] = field(default_factory=dict)
    shapes: dict[int, int] = field(default_factory=dict)
    offset_sum: float = 0.0
    offset_n: int = 0
    matched_n: int = 0

    def add(self, d: dict[int, float], mode: int, v: float) -> None:
        d[mode] = d.get(mode, 0.0) + v

    def counts(self) -> dict:
        out: dict = {}
        for m in sorted(self.shapes):
            row = {"shapes": self.shapes[m], "km": round(self.km_scene.get(m, 0.0) / 1000, 1)}
            if m in self.km_snapped:
                row["snapped_share"] = round(self.km_snapped[m] / max(self.km_in[m], 1e-9), 3)
            if m in (BUS, TROLLEYBUS):
                row["mean_offset_m"] = round(self.offset_sum / max(self.offset_n, 1), 2)
                row["lane_matched_share"] = round(self.matched_n / max(self.offset_n, 1), 3)
            row["underground_share"] = round(
                self.km_under.get(m, 0.0) / max(self.km_scene.get(m, 0.0), 1e-9), 4
            )
            out[MODE_NAME[m]] = row
        return out


class ShapeSnapper:
    def __init__(self, ctx: Context):
        gpkg = ctx.paths.build("06_roads") / "roads.gpkg"
        rail = read_layer(gpkg, "rail", columns=["railway", "service", "bridge", "tunnel", "name"])
        rail, _ = rail_prune.prune_stubs(rail)  # as drawn (14_pack)
        kind = rail["railway"].to_numpy()
        self.family: dict[str, snap.LineIndex] = {}
        for name, kinds in FAMILY.items():
            sel = np.isin(kind, list(kinds))
            r = rail[sel]
            self.family[name] = snap.LineIndex(
                r.geometry.to_numpy(),
                tunnel=r["tunnel"].fillna(False).to_numpy(dtype=bool),
                bridge=r["bridge"].fillna(False).to_numpy(dtype=bool),
                service=r["service"].notna().to_numpy(),
                line=np.array([mp.line_letter(v) or "" for v in r["name"]], dtype=object),
            )
        edges = read_layer(
            gpkg,
            "edges",
            columns=["highway", "oneway", "lanes_fwd", "lanes_bwd", "width_m", "tunnel", "class_id"],
        )
        only = busways(gpkg)
        two = only["width_m"].to_numpy(dtype=float) >= TWO_WAY_BUSWAY_M

        def both(col: str, of_busways) -> np.ndarray:
            return np.concatenate([edges[col].to_numpy(), np.broadcast_to(of_busways, len(only))])

        self.lanes = snap.LaneModel(
            np.concatenate([edges.geometry.to_numpy(), only.geometry.to_numpy()]),
            both("lanes_fwd", 1),
            both("lanes_bwd", 1),
            both("oneway", 0),
            both("width_m", only["width_m"]).astype(float),
            np.r_[np.zeros(len(edges), dtype=bool), ~two],
        )
        self.totals = Totals()
        self.tram_walker = TrackWalker(self.family["tram"])
        self.tram_lead_m: list[float] = []
        # buses run on along roads a bus may use (class <= 7: no service ways, living streets or paths)
        road = edges["class_id"].to_numpy() <= 7
        r = edges[road]
        self.road_walker = TrackWalker(
            snap.LineIndex(r.geometry.to_numpy()), BUS_START_M, r["oneway"].to_numpy(dtype=int)
        )
        self.bus_lead_m: list[float] = []
        self.bus_run_m: list[float] = []
        self.kerb_points, self.kerb_over = 0, {}
        ctx.log.info(
            "[%s] transit snap: tram %d, rail %d, subway %d, road %d segments",
            ctx.area.name, *(len(self.family[k]) for k in ("tram", "rail", "subway")), len(self.lanes.index),
        )  # fmt: skip

    def process(self, mode: int, xy: np.ndarray) -> tuple[np.ndarray, Maps | None]:
        """The shape (5514 metres) as the vehicle runs it, and the arc-length maps for stop distances."""
        t = self.totals
        t.shapes[mode] = t.shapes.get(mode, 0) + 1
        if mode == TRAM:
            sn = snap.snap_to_tracks(xy, self.family["tram"], right_hand=True, radius=snap.TRAM_RADIUS_M)
        elif mode == RAIL:
            idx = self.family["rail"]
            sn = snap.snap_to_tracks(
                xy, idx, right_hand=False, radius=snap.RAIL_RADIUS_M, service=idx.attrs["service"]
            )
        elif mode in (BUS, TROLLEYBUS):
            n0 = float(np.hypot(*np.diff(xy, axis=0).T).sum())
            xy, lead = extend_shape(xy, self.road_walker, BUS_RUN_M)
            self.bus_lead_m.append(lead)
            self.bus_run_m.append(float(np.hypot(*np.diff(xy, axis=0).T).sum()) - n0 - lead)
            sn, off, _ = snap.offset_shape(xy, self.lanes)
            t.offset_sum += float(off.sum())
            t.offset_n += len(off)
            t.matched_n += int(sn.on_track.sum())
            self._look_at_kerbs(sn.xy)
        else:
            return xy, None
        on, total = snap.snapped_share(sn)
        t.add(t.km_in, mode, total)
        if mode in (TRAM, RAIL):
            t.add(t.km_snapped, mode, on)
        if len(sn.xy) < 2 or sn.s_new[-1] < 1.0:
            if mode in (BUS, TROLLEYBUS) and self.bus_lead_m[-1] > 0:  # stops measured from the GTFS start
                arc = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
                return xy, Maps(arc - self.bus_lead_m[-1], arc)
            return xy, None
        if mode == TRAM:
            ext, lead = extend_shape(sn.xy, self.tram_walker, TRAM_RUN_M)
            self.tram_lead_m.append(lead)
            return ext, Maps(sn.s_old, sn.s_new + lead)
        if mode in (BUS, TROLLEYBUS):  # the arcs of the extended shape, less the lead-in: the GTFS ones
            return sn.xy, Maps(sn.s_old - self.bus_lead_m[-1], sn.s_new)
        return sn.xy, Maps(sn.s_old, sn.s_new)

    def _look_at_kerbs(self, xy: np.ndarray) -> None:
        pts, over = snap.over_kerb(xy, self.lanes, BUS_HALF_M, KERB_SLACK_M)
        self.kerb_points += len(pts)
        for x, z in np.column_stack(krovak_to_scene(*pts[over].T)).tolist():
            key = (int(x // 100), int(z // 100))
            got = self.kerb_over.setdefault(key, [round(x), round(z), 0])
            got[2] += 1

    def kerb_report(self) -> dict:
        """Where buses hang over the edge of the road (user 2026-12-29), all lines together."""
        rows = sorted(self.kerb_over.values(), key=lambda r: -r[2])
        n = sum(r[2] for r in rows)
        return {
            "share": round(n / max(self.kerb_points, 1), 4),
            "places": len(rows),
            "worst_x_z_points": rows[:40],
        }

    def process_metro_in(self, xy: np.ndarray) -> np.ndarray:
        """Per vertex (5514): the nearest subway way within METRO_RADIUS_M is not a tunnel."""
        idx = self.family["subway"]
        if not len(idx):
            return np.zeros(len(xy), dtype=bool)
        way = idx.nearest(xy, METRO_RADIUS_M)
        return (way >= 0) & ~idx.attrs["tunnel"][np.maximum(way, 0)]

    def metro_depth(self, xy: np.ndarray) -> np.ndarray:
        """Per vertex (5514): the estimated track depth of the metro line it runs along (metro_profile)."""
        out = np.full(len(xy), mp.DEFAULT_DEPTH_M)
        idx = self.family["subway"]
        if not len(idx):
            return out
        way = idx.nearest(xy, LINE_RADIUS_M)
        letters = idx.attrs["line"][np.maximum(way, 0)]
        for k, v in mp.METRO_DEPTH_M.items():
            out[(way >= 0) & (letters == k)] = v
        return out

    def tunnel_flags(self, mode: int, scene_xz: np.ndarray) -> np.ndarray:
        """Per scene vertex: the nearest mapped way of the mode family within FLAG_RADIUS_M is a tunnel."""
        fam = FAMILY_OF_MODE.get(mode)
        if fam is None or not len(scene_xz):
            return np.zeros(len(scene_xz), dtype=bool)
        e, n = scene_to_krovak(scene_xz[:, 0], scene_xz[:, 1])
        idx = self.family[fam]
        if not len(idx):
            return np.zeros(len(scene_xz), dtype=bool)
        way = idx.nearest(np.column_stack([e, n]), FLAG_RADIUS_M)
        return (way >= 0) & idx.attrs["tunnel"][np.maximum(way, 0)]

    def add_under(self, mode: int, scene_len_m: float, under_len_m: float) -> None:
        self.totals.add(self.totals.km_scene, mode, scene_len_m)
        self.totals.add(self.totals.km_under, mode, under_len_m)


def remap(dist_cm: np.ndarray, maps: Maps | None) -> np.ndarray:
    """Pattern distances (5514 cm along the cut GTFS shape) -> along the snapped shape."""
    if maps is None:
        return dist_cm
    return np.interp(dist_cm / 100.0, maps.old, maps.new) * 100.0


ENCLOSED_GAP_M = 80.0  # an open stretch this short between a girder deck and a tunnel is the abutment


def _enclosed_gaps(xz: np.ndarray, open_: np.ndarray, hung: np.ndarray) -> np.ndarray:
    """Runs of `open_` vertices at most ENCLOSED_GAP_M long that touch a `hung` vertex at either end."""
    out = np.zeros(len(xz), dtype=bool)
    i = 0
    while i < len(xz):
        if not open_[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(xz) and open_[j + 1]:
            j += 1
        length = float(np.hypot(*np.diff(xz[i : j + 1], axis=0).T).sum()) if j > i else 0.0
        touch = (i > 0 and hung[i - 1]) or (j + 1 < len(xz) and hung[j + 1])
        if touch and length <= ENCLOSED_GAP_M:
            out[i : j + 1] = True
        i = j + 1
    return out


def metro_flags(
    snapper: ShapeSnapper, hm: sh.HeightModel, p_scene: np.ndarray, p_5514: np.ndarray | None = None
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Metro shape vertices: (scene vertices, heights, flags). Underground everywhere except where the
    nearest OSM subway way is not a tunnel (a bridge, or a surface section). A deck hung inside a higher
    deck (Metro C in the Nusle bridge's box girder) is enclosed: it keeps its deck height but counts as
    underground (seen in the x-ray view, its tube joining the tunnels), and so does a short open stretch
    between it and a tunnel mouth (the abutment)."""
    e, n = scene_to_krovak(p_scene[:, 0], p_scene[:, 1])
    surf = snapper.process_metro_in(np.column_stack([e, n]))
    if surf.any():
        p_scene = sh.densify_flagged(p_scene, surf)
        e, n = scene_to_krovak(p_scene[:, 0], p_scene[:, 1])
        surf = snapper.process_metro_in(np.column_stack([e, n]))
    _, f = sh.annotate(hm, p_scene, "metro")
    anchor_y = np.full(len(p_scene), np.nan)
    ground = hm.ground(p_scene)
    enclosed = np.zeros(len(p_scene), dtype=bool)
    anchor = surf.copy()
    if surf.any():
        y_r, f_r = sh.annotate(hm, p_scene, "rail")
        f[surf] = f_r[surf]
        deck = surf & (y_r != sh.DRAPE)
        hung = deck & hm.on_hung_deck(p_scene)
        enclosed = hung | _enclosed_gaps(p_scene, surf & ~deck, hung)
        anchor = surf & ~(enclosed & ~deck)  # the abutment follows the profile between deck and tunnel
        anchor_y[deck] = y_r[deck].astype(float) / 100 + sh.H_OFFSET_M
        open_ = surf & ~deck & ~enclosed
        anchor_y[open_] = ground[open_]  # a surface section: the track lies on the ground
    # underground: a smooth profile at the line's depth, easing into the deck and surface sections
    y_m = mp.underground(p_scene, ground, snapper.metro_depth(np.column_stack([e, n])), anchor, anchor_y)
    y = sh.to_u16(np.nan_to_num(y_m, nan=sh.H_OFFSET_M))
    if surf.any():
        keep = surf & ~(enclosed & ~deck)
        y[keep] = y_r[keep]  # decks keep their exact packed height, surface sections stay draped
        f[enclosed] |= sh.V_UNDER
    return p_scene, y, f
