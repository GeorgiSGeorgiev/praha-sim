"""Invariants on built 10_transit and the 14_pack simulation files (run with -m data)."""

from __future__ import annotations

import json
import zipfile

import numpy as np
import pandas as pd
import pytest
import shapely
from area_scale import scaled
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD, DATA_RAW
from prague_pipeline.boundaries import area_polygon
from prague_pipeline.context import Context
from prague_pipeline.io import read_layer, write_csv
from prague_pipeline.pack import thin
from prague_pipeline.pack import under as un
from prague_pipeline.pack.binfmt import KIND_NETWORK, KIND_TRANSIT, decode_container
from prague_pipeline.pack.frame import krovak_to_scene

pytestmark = pytest.mark.data
transit_params = area_params("10_transit")
pack_params = area_params("14_pack")
STOP_SNAP_M = 30.0


def _tr(area: str):
    return DATA_BUILD / area / "10_transit"


def _tables(area: str):
    d = _tr(area)
    return {
        "routes": pd.read_csv(d / "routes.csv", keep_default_na=False),
        "patterns": pd.read_csv(d / "patterns.csv"),
        "profiles": pd.read_csv(d / "profiles.csv"),
        "trips": pd.read_csv(d / "trips.csv"),
        "stops": read_layer(d / "transit.gpkg", "stops"),
        "shapes": read_layer(d / "transit.gpkg", "shapes"),
    }


def _ints(s: str) -> np.ndarray:
    return np.array(s.split(), dtype=np.int64)


def _stops_by_mode(t: dict, mode: int) -> np.ndarray:
    shape_mode = t["shapes"].set_index("shape_idx")["mode"]
    pats = t["patterns"][t["patterns"]["shape"].map(shape_mode) == mode]
    return np.unique(np.concatenate([_ints(s) for s in pats["stops"]])) if len(pats) else np.empty(0, int)


def _near(area: str, t: dict, mode: int, geoms, name: str):
    """Stops of `mode` in the area beyond STOP_SNAP_M of `geoms`: (far as (id, name, m), checked, name)."""
    ids = _stops_by_mode(t, mode)
    st = t["stops"].set_index("stop_idx").loc[ids]
    poly = area_polygon(Context.for_area(area))
    inside = shapely.contains(poly, st.geometry.to_numpy())
    pts = st.geometry.to_numpy()[inside]
    tree = shapely.STRtree(geoms)
    hit = tree.query(pts, predicate="dwithin", distance=STOP_SNAP_M)[0]
    far = np.setdiff1d(np.arange(len(pts)), hit)
    d = shapely.distance(pts[far], shapely.union_all(geoms)) if len(far) else []
    rows = [
        (int(st.index[inside][i]), st["name"].to_numpy()[inside][i], round(float(x)))
        for i, x in zip(far, d, strict=True)
    ]
    return rows, len(pts), name


FAR_STOP_M = 70  # (the bus station Palmovka, 66 m: its platforms lie off every mapped street)


def _check(far: list, n: int) -> None:
    """At most 5 % of the stops (platform positions inside big stations and terminals) may be farther than
    30 m, and none farther than FAR_STOP_M. Areas with fewer than 5 stops of the mode are skipped."""
    if n < 5:
        pytest.skip(f"only {n} stops of this mode in the area")
    far = sorted(far, key=lambda r: -r[2])
    assert len(far) <= max(1, 0.05 * n), (len(far), n, far[:40])
    assert not far or far[0][2] <= FAR_STOP_M, "; ".join(f"{name} ({i}) {d} m" for i, name, d in far[:8])


@transit_params
def test_tram_stops_lie_within_30_m_of_a_tram_track(area):
    rail = read_layer(DATA_BUILD / area / "06_roads" / "roads.gpkg", "rail")
    far, n, _ = _near(area, _tables(area), 0, rail[rail["railway"] == "tram"].geometry.to_numpy(), "tram")
    _check(far, n)


@transit_params
def test_bus_stops_lie_within_30_m_of_the_road_graph(area):
    ways = read_layer(DATA_BUILD / area / "06_roads" / "roads.gpkg", "ways")
    edges = ways[ways["drivable"].astype(bool)]
    t = _tables(area)
    for mode in (3, 11):
        far, n, _ = _near(area, t, mode, edges.geometry.to_numpy(), "road")
        _check(far, n)


@transit_params
def test_rail_stops_lie_within_30_m_of_rail(area):
    rail = read_layer(DATA_BUILD / area / "06_roads" / "roads.gpkg", "rail")
    far, n, _ = _near(area, _tables(area), 2, rail[rail["railway"] == "rail"].geometry.to_numpy(), "rail")
    _check(far, n)


@transit_params
def test_profiles_and_patterns_are_well_formed(area):
    t = _tables(area)
    n_stops = {
        int(p): len(_ints(s)) for p, s in zip(t["patterns"]["pattern"], t["patterns"]["stops"], strict=True)
    }
    for p, a, d in zip(t["profiles"]["pattern"], t["profiles"]["arr"], t["profiles"]["dep"], strict=True):
        arr, dep = _ints(a), _ints(d)
        assert len(arr) == len(dep) == n_stops[int(p)] and arr[0] == 0
        assert (dep >= arr).all() and (np.diff(arr) >= 0).all() and (arr[1:] >= dep[:-1]).all()
        assert dep[-1] < 65536
    shape_len = dict(
        zip(t["shapes"]["shape_idx"], shapely.length(t["shapes"].geometry.to_numpy()), strict=True)
    )
    for shape, dist in zip(t["patterns"]["shape"], t["patterns"]["dist_cm"], strict=True):
        d = _ints(dist)
        assert d[0] == 0 and (np.diff(d) >= 0).all()
        assert d[-1] <= shape_len[shape] * 100 + 100  # the last stop is at the end of its cut shape
    tr = t["trips"]
    assert tr["start"].is_monotonic_increasing and tr["days"].between(1, 7).all()
    assert tr["profile"].max() < len(t["profiles"]) and tr["route"].max() < len(t["routes"])
    assert not tr.duplicated(["route", "profile", "start"]).any()  # identical trips are merged by day mask


@transit_params
def test_stage_is_deterministic(area, tmp_path):
    """Rebuild the compact tables from the feed and compare them with what the stage wrote."""
    from prague_pipeline.stages import STAGES

    mod = STAGES["10_transit"]
    ctx = Context.for_area(area)
    rep = json.loads((_tr(area) / "report.json").read_text(encoding="utf-8"))
    import datetime as dt

    from prague_pipeline.fetch.sources import PID_GTFS_SNAPSHOT
    from prague_pipeline.transit import build as tb

    with zipfile.ZipFile(DATA_RAW / "pid_gtfs" / "PID_GTFS.zip") as zf:
        t = tb.build(
            zf,
            area_polygon(ctx).buffer(mod.CUT_MARGIN_M),
            dt.date.fromisoformat(PID_GTFS_SNAPSHOT),
            mod._project,
        )
    out = tmp_path
    assert write_csv(t.trips, out / "trips.csv") == rep["outputs"]["trips.csv"]
    assert write_csv(t.routes, out / "routes.csv") == rep["outputs"]["routes.csv"]


# runtime files -----------------------------------------------------------------------------------------
def _out(area: str):
    return DATA_BUILD / area / "14_pack" / "out"


@pack_params
def test_network_file_decodes_and_matches_the_graph(area):
    out = _out(area)
    idx = json.loads((out / "index.json").read_text(encoding="utf-8"))
    assert idx["globals"]["network"] == "network.bin.gz"
    kind, s = decode_container((out / "network.bin.gz").read_bytes())
    assert kind == KIND_NETWORK
    version, n, e, v = s[0][0].tolist()
    gp = DATA_BUILD / area / "06_roads" / "roads.gpkg"
    edges, nodes = read_layer(gp, "edges"), read_layer(gp, "nodes")
    assert version == 1 and n == len(nodes) and e == len(edges)
    xz, nflags, nid = s[1]
    frm, to, eid, cls, lf, lb, speed, flags, length, vstart = s[2]
    gx, y, vf = s[3]
    assert len(xz) == 2 * n and len(gx) == 2 * v and len(y) == len(vf) == v and len(vstart) == e + 1
    assert vstart[0] == 0 and vstart[-1] == v and (np.diff(vstart.astype(np.int64)) >= 2).all()
    assert set(eid.tolist()) == set(edges["edge_id"].tolist()) and set(nid.tolist()) == set(
        nodes["node_id"].tolist()
    )
    assert (frm < n).all() and (to < n).all() and ((cls >= 1) & (cls <= 9)).all()
    pos, g = xz.reshape(-1, 2), gx.reshape(-1, 2)
    assert (np.abs(g[vstart[:-1]] - pos[frm]) <= 1).all() and (np.abs(g[vstart[1:] - 1] - pos[to]) <= 1).all()
    assert (length > 0).all() and (speed > 0).all()
    # a tunnel edge with no vertex under COVER_M of ground is no tunnel (pack/under.py: false tunnels)
    assert ((flags >> 1) & 1).sum() == edges["bridge"].sum()
    # ... and a short cover (a building passage, a run of tunnel edges under 50 m) is none either
    n_tunnel = ((flags >> 2) & 1).sum()
    ni = pd.Index(nodes["node_id"])
    polys = [shapely.get_coordinates(g) for g in edges.geometry.to_numpy()]
    tun = edges["tunnel"].to_numpy(dtype=bool)
    short = un.short_covers(polys, ni.get_indexer(edges["u"]), ni.get_indexer(edges["v"]), tun)
    expect = int((tun & ~short).sum())
    # ... nor an underpass drawn at street level, or a way into a car park with no room for a ramp; and a dead
    # end at a mapped car park entrance is one (pack/garages.py)
    ramps = json.loads((_out(area) / "garages.json").read_text(encoding="utf-8"))["ramps"]
    # (a share says little of the fixture's 14 edges)
    assert (expect < 50 or n_tunnel >= 0.6 * expect) and 0 < n_tunnel <= expect + 10 + len(ramps)
    counts = json.loads((_out(area).parent / "report.json").read_text(encoding="utf-8"))["counts"]
    own_level = counts["sim_network"]["lanes_over_an_edge"]["vertices"]
    deck = (vf & 1) > 0
    assert (
        (deck.sum() > 0 or area == "fixture")  # the fixture's tile buffer draws no bridge decks
        and (y[deck] != 0xFFFF).all()
        # off decks and tunnels a vertex drapes, except the ground ends of a ramp (pack/under.py
        # grounds a draped neighbour of a deck or tunnel height, and node ends meet): a few percent
        # ... and lanes along a wall's edge keep the street's own height (pack/lane_level.py)
        and (y[(vf & 3) == 0] != 0xFFFF).sum() <= 0.05 * ((vf & 3) == 0).sum() + own_level
    )
    assert (
        y[(vf & 3) > 0] != 0xFFFF
    ).sum() > 0 or area == "fixture"  # tunnel and deck vertices carry a height
    assert 0 < (nflags >> 1 & 1).sum() < n // 5  # boundary nodes: a ring, not the interior
    assert nflags[nodes["signals"].to_numpy(dtype=bool)].min() & 1
    # node positions agree with a fresh projection of the 06 nodes
    x, z = krovak_to_scene(shapely.get_x(nodes.geometry.to_numpy()), shapely.get_y(nodes.geometry.to_numpy()))
    # (a way that ends in a car park is drawn out under the ground, with its end node: pack/garages.py)
    off = np.abs(pos - np.rint(np.column_stack([x, z]) * 100)).max(axis=1)
    assert (off[(nflags & 4) == 0] <= 1).all() and (off <= 1700).all()


@pack_params
def test_transit_file_decodes_and_matches_the_intermediates(area):
    out = _out(area)
    kind, s = decode_container((out / "transit.bin.gz").read_bytes())
    assert kind == KIND_TRANSIT
    t = _tables(area)
    meta = json.loads((_tr(area) / "transit_meta.json").read_text(encoding="utf-8"))
    m = s[0][0].tolist()
    # the planned tram lines (pack/new_trams.py) are numbered on from today's: day bit 8 marks their trips
    planned = (s[6][3] & 8) > 0
    today = [1] + [len(t[k]) for k in ("routes", "stops", "shapes", "patterns", "profiles", "trips")]
    assert m[6] - int(planned.sum()) == today[6]
    assert all(now >= was for now, was in zip(m[:6], today, strict=False))
    assert m[:6] == today[:6] or planned.any()
    # today's trips keep their profiles, the planned ones bring their own
    assert s[6][1][~planned].max() < today[5] and (not planned.any() or s[6][1][planned].min() >= today[5])
    # (a smaller area has those that come through it)
    assert planned.any() or area != "pilot"
    assert m[7:] == [int(meta["days"][k].replace("-", "")) for k in ("weekday", "saturday", "sunday")]
    names = json.loads((out / "transitNames.json").read_text(encoding="utf-8"))
    assert names["days"] == m[7:] and len(names["routes"]) == m[1] and len(names["stops"]) == m[2]
    assert (s[1][0] <= 11).all() and s[1][1].max() <= 0xFFFFFF
    vstart, _, y, vf = s[3]
    assert len(vstart) == m[3] + 1 and (np.diff(vstart.astype(np.int64)) >= 2).all()
    metro = t["shapes"]["mode"].to_numpy() == 1
    # metro shapes are underground except where the OSM subway way is a bridge or on the surface
    under = np.concatenate(
        [(vf[vstart[k] : vstart[k + 1]] & 2) > 0 for k in np.flatnonzero(metro)] or [[True]]
    )
    assert under.mean() > 0.9
    for k in np.flatnonzero(metro):
        assert ((vf[vstart[k] : vstart[k + 1]] & 2) > 0).mean() > 0.5
    sstart = s[4][1]
    assert s[4][3].dtype == np.uint32 and sstart[-1] == len(s[4][2])
    for p in range(m[4]):
        d = s[4][3][sstart[p] : sstart[p + 1]].astype(np.int64)
        assert (np.diff(d) >= 0).all()
    assert (s[6][2].astype(np.int64)[1:] >= s[6][2].astype(np.int64)[:-1]).all()
    assert (out / "network.bin.gz").stat().st_size + (out / "transit.bin.gz").stat().st_size <= scaled(
        3 * 1024 * 1024, area
    )


def _under_switches(vstart, xz_cm, vf, both: bool) -> list[tuple[int, float, float]]:
    """Where a polyline's agents switch between the ground and underground: (polyline, x, z) at the
    vertex between a surface and an underground segment. A segment is underground where either end
    is flagged (transit, sim/transit/timetable.ts) or both are (roads, sim/traffic/links.ts)."""
    pos = xz_cm.reshape(-1, 2) / 100.0
    out = []
    for k in range(len(vstart) - 1):
        f = (vf[vstart[k] : vstart[k + 1]] & 2) > 0
        seg = (f[:-1] & f[1:]) if both else (f[:-1] | f[1:])
        for i in np.flatnonzero(seg[1:] != seg[:-1]) + 1:
            x, z = pos[vstart[k] + i]
            out.append((k, float(x), float(z)))
    return out


MOUTH_REACH_M = 40.0  # agents near a mouth are drawn and clipped at the headwall (agents/batch.ts)
ALLOWED_SWITCH_SPOTS = 16


@pack_params
def test_agents_go_underground_only_at_a_tunnel_mouth(area):
    """A tram, train or car switches to underground (hidden outside the x-ray view) only within
    MOUTH_REACH_M of a portal, where the renderer clips it at the headwall instead of hiding it: a
    switch anywhere else is a vehicle vanishing or popping up on open track (user 2026-12-09)."""
    out = _out(area)
    portals = json.loads((out / "portals.json").read_text(encoding="utf-8"))["portals"]
    if not portals:
        pytest.skip(f"{area}: no portals")
    pp = np.array([[p["x"], p["z"]] for p in portals])
    # the mouth of a car park's ramp is one too: cars drive on, seen through it (garage-ramps.ts)
    ramps = json.loads((out / "garages.json").read_text(encoding="utf-8"))["ramps"]
    gp = np.array([[r["x"] + r["dx"] * r["len"], r["z"] + r["dz"] * r["len"]] for r in ramps] or [[1e9, 1e9]])
    # portals are built inside the area only: switches outside it are not drawn near the camera
    poly = area_polygon(Context.for_area(area))
    bx0, bz0 = pp.min(axis=0) - 200
    bx1, bz1 = pp.max(axis=0) + 200
    poly_scene = shapely.transform(poly, lambda c: np.column_stack(krovak_to_scene(c[:, 0], c[:, 1])))
    shapely.prepare(poly_scene)

    def inside(x: float, z: float) -> bool:
        return bool(shapely.contains_xy(poly_scene, x, z))

    mode = _tables(area)["shapes"].set_index("shape_idx")["mode"]
    far = []
    _, s = decode_container((out / "transit.bin.gz").read_bytes())
    vstart, xz, _, vf = s[3]
    for k, x, z in _under_switches(vstart, xz, vf, both=False):
        if not (bx0 < x < bx1 and bz0 < z < bz1) or not inside(x, z):
            continue
        d = np.hypot(pp[:, 0] - x, pp[:, 1] - z).min()
        if d > MOUTH_REACH_M:
            far.append((f"mode{mode.get(k, -1)}", k, round(x), round(z), round(d)))
    _, s = decode_container((out / "network.bin.gz").read_bytes())
    vstart = s[2][9]
    gx, _, vf = s[3]
    for k, x, z in _under_switches(vstart, gx, vf, both=True):
        if not (s[2][7][k] >> 2) & 1 or not (bx0 < x < bx1 and bz0 < z < bz1) or not inside(x, z):
            continue  # roads: only tunnel edges go underground
        if np.hypot(gp[:, 0] - x, gp[:, 1] - z).min() < 1.0:
            continue
        d = np.hypot(pp[:, 0] - x, pp[:, 1] - z).min()
        if d > MOUTH_REACH_M:
            far.append(("edge", k, round(x), round(z), round(d)))
    far.sort(key=lambda r: -r[4])
    spots = sorted({(r[0], r[2], r[3], r[4]) for r in far}, key=lambda r: -r[3])
    # ratchet (2026-12-09: 46 spots → 16): buses at Blanka mouths that portals.json does not have yet
    # (Letná, Klárov), Troja road edges, two tram underpasses by the main station 60–87 m from a mouth
    msg = f"{len(far)} switches away from a mouth at {len(spots)} spots: {spots}"
    assert len(spots) <= ALLOWED_SWITCH_SPOTS, msg


@pack_params
def test_heights_are_plausible(area):
    """Every vertex height (not draped) lies in Prague's range (the Vltava ~177 m, hills ≤ 400 m, metro
    ≥ 40 m under them): a tram was drawn at 8 m by the main station (user 2026-12-09)."""
    out = _out(area)
    bad = []
    for name, sec in (("transit", 3), ("network", 3)):
        _, s = decode_container((out / f"{name}.bin.gz").read_bytes())
        parts = s[sec]
        y, xz = (parts[2], parts[1]) if name == "transit" else (parts[1], parts[0])
        m = y != 0xFFFF
        h = y[m].astype(float) / 100 + 150.0
        pos = xz.reshape(-1, 2)[m] / 100.0
        for k in np.flatnonzero((h < 120) | (h > 420))[:10]:
            bad.append((name, round(float(h[k]), 1), round(float(pos[k][0])), round(float(pos[k][1]))))
        bad.append((name, "count", int(((h < 120) | (h > 420)).sum())))
    assert all(b[1] != "count" or b[2] == 0 for b in bad), bad


@pack_params
def test_thinned_lines_are_the_same_lines(area):
    """What is published (pack/thin.py) runs where the built lines run, to a few centimetres."""
    out = _out(area)
    blob = (out / "transit.bin.gz").read_bytes()
    small = thin.thin(blob)
    assert len(small) < 0.4 * len(blob) or area == "fixture"
    _, a = decode_container(blob)
    _, b = decode_container(small)
    start, places, y, flags, fill, no = b[3]
    assert (start == a[3][0]).all()
    k = np.concatenate([[0], np.cumsum(fill[no].astype(np.int64) + 1)])
    assert k[-1] == start[-1] == len(a[3][2])
    i = np.arange(k[-1])
    xz = a[3][1].reshape(-1, 2)
    for axis in (0, 1):
        assert np.abs(np.interp(i, k[:-1], places.reshape(-1, 2)[no, axis]) - xz[:, axis]).max() < 4
    assert (np.repeat(flags[no], fill[no].astype(int) + 1) == a[3][3]).all()
    solid = a[3][2] != 0xFFFF
    assert np.abs(np.interp(i, k[:-1], y[no]) - a[3][2])[solid].max() < 4


def test_buses_keep_to_the_road_and_stops_stand_along_it():
    """User 2026-12-29: a bus drove half on the pavement all along a road (16 % of all bus ways hung over the
    edge), and two shelters stood across the bus lanes at Dejvická."""
    path = DATA_BUILD / "pilot" / "14_pack" / "report.json"
    if not path.exists():
        pytest.skip("not built")
    counts = json.loads(path.read_text(encoding="utf-8"))["counts"]
    kerb = counts["sim_transit"]["buses_over_the_kerb"]
    assert kerb["share"] <= 0.012, kerb["worst_x_z_points"][:10]
    stops = counts["stops"]
    assert len(stops["shelters_askew_x_z_deg"]) <= 1, stops["shelters_askew_x_z_deg"]
    assert len(stops["posts_askew_x_z_deg"]) <= 2, stops["posts_askew_x_z_deg"]
