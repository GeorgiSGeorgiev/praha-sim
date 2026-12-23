"""Tunnel portals as one object each, and the ground shaped around them (M3 follow-up, user item 2/7).

A mouth is the end of a ground road or track flagged `portal_start/end` (lines.py). Mouths of one
tunnel are merged into one portal: they lie within JOIN_M of each other and enter the same tunnel.
The direction into the tunnel comes from the tunnel line itself (kind 2/3), not from the ground line
that ends there; two ground lines meeting at one mouth from different headings gave two crossing
headwalls before.

The terrain around a portal (a height field cannot hold a vertical face, so it is shaped to meet one):
- in front, a cutting at track level, as wide as the portal plus its wing walls, CUT_M long;
- beside the cutting, banks raised to a smooth slope from the headwall top falling BANK_FALL per metre
  towards the open (never lowered, and not where a graded road or track owns the ground);
- right behind the headwall, a level terrace at its top (BACKFILL_M), also where the tube runs under
  other lines: the median ground there, at least crown + COVER_M (Portal.top); an underpass's opening
  is lowered to fit under that ground (Portal.crown, at least MIN_OPEN), its top is the street;
- behind, the hill raised to cover the tube (crown + COVER_M) over the tunnel width plus a shoulder,
  from one terrain cell behind the headwall (the slope rises behind the wall, never across the
  opening) to COVER_DEPTH_M, blending back to the DEM.
No pedestrian path crosses a headwall (pack/sim_peds.py), except a mapped tunnel through the opening.
Trees standing in that footprint are dropped (pack: 14_pack).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
import shapely

KIND_ROAD, KIND_RAIL, KIND_ROAD_TUNNEL, KIND_RAIL_TUNNEL = 0, 1, 2, 3
JOIN_M = 14.0  # mouths this close entering the same tunnel are one portal
TUNNEL_NEAR_M = 12.0  # a mouth's tunnel line starts within this distance
HEIGHT = {KIND_ROAD: 5.5, KIND_RAIL: 7.0}  # opening height at the crown (web: ribbon-details.ts)
RAIL_W = 5.8  # opening per track (web: PORTAL_W_RAIL)
ROAD_SIDE = 2.0  # walkways and kerbs beside the carriageway (web: PORTAL_SIDE_ROAD)
COVER_M = 2.0  # ground over the crown behind the headwall
# a tube under other lines (an underpass: no hill over it) fits under the street behind its mouth: the
# crown is the street level less a DECK_M slab, never below MIN_OPEN, and the headwall top is the street.
# With a 7 m opening plus cover, the trams' underpass at Těšnov lifted the junction over it 9 m into a hill
# the roads humped over (user 2026-12-08)
DECK_M = 0.8
MIN_OPEN = {KIND_ROAD: 4.2, KIND_RAIL: 4.6}  # clearance at the crown (web: tunnel-portal.ts)
SHOULDER_M = 5.0  # the cover reaches this far beyond the opening on each side
COVER_DEPTH_M = 30.0  # how far into the hill the cover is enforced
WALL_GAP_M = 0.8  # a ground line ending farther than this before its portal's wall is drawn out to it
CUT_M = 14.0  # cutting at track level in front of the headwall
TWIN_COS = 0.9  # mouths within about 25 degrees of each other ...
TWIN_ALONG_M = 12.0  # ... headwalls this close along the tube ...
TWIN_GAP_M = 16.0  # ... and openings this close side by side are twins: one cutting between them
CUT_SIDE_M = 2.5  # the cutting reaches this far beyond the opening (the wing walls stand there)
STEP_CELL_MAX_M = 20.0  # grids this fine carry the headwall steps (pack/steps.py STEP_LODS 0 and 1)
BLEND_M = 8.0  # cover and cutting blend back to the DEM over this distance
TREE_CLEAR_M = 6.0  # trees closer than this to the portal's footprint are removed
WALL_T_M = 0.9  # headwall thickness (web tunnel-portal.ts WALL_T)
WALL_SIDE_M = 1.2  # headwall beyond the opening on each side (web SIDE_M)
# behind every headwall, also where the tube runs under other lines (no cover hill), the ground rises to
# the wall's top: the yard portals by the main station stood free as boxes with their backs showing
BACKFILL_M = 10.0
BACKFILL_SIDE_M = 2.0  # beyond the headwall's ends
BACKFILL_BLEND_M = 6.0
# the ground behind a headwall is one level terrace at the wall's top: the median ground over the
# backfill from TERRACE_FROM_M on, never below crown + COVER_M. Raised only to crown + cover before, it
# stood in bowls and bumps under the street behind the Vinohrady portals (user 2026-12-08)
TERRACE_FROM_M = 3.0
# banks beside the approach cutting rise smoothly to the headwall top, falling BANK_FALL per metre in
# front of it (raise only, away from other graded lines): the DTM banks were hilly and lower than the wall
BANK_W = 12.0
BANK_LEN = 30.0
BANK_FALL = 0.25
BANK_BLEND_M = 8.0
BANK_LINE_GAP_M = 2.0  # ground within this of a graded road or track is that line's, not the bank


@dataclass
class Portal:
    x: float
    z: float
    dx: float  # unit direction into the tunnel
    dz: float
    half: float  # half width of the opening
    kind: int  # 0 road, 1 rail
    track: float = float("nan")  # m Bpv at the mouth (graded profile)
    cover: bool = True  # raise a hill over the tube (False under a street, a yard or an embankment)
    level: float = float("nan")  # the terrace behind the headwall (m Bpv), see terrace_level
    walled: bool = False  # retaining walls line its approach (pack/approach.py) ...
    wall_off: float = float("nan")  # the nearer approach wall's distance from the centre line
    wall_sides: tuple = ()  # sides with an approach wall: 1.0 left, -1.0 right (looking into the tunnel)
    wall_offs: tuple = ()  # ... and each one's distance from the centre line
    wall_starts: tuple = ()  # ... each one's first point (x, z) as planned (pack/approach.py)
    wall_lines: tuple = ()  # ... each one's final step line (steps.find, after the grid clearance) or None
    floor: tuple | None = None  # ... and between them the track's level (line, s, height, walls' reach, band)
    back: list | None = None  # the final step lines along the headwall's back (steps.find), hill on the left

    @property
    def under(self) -> bool:
        """An underpass: the tube runs under other lines, whose ground (`level`) stands over it."""
        return not self.cover and np.isfinite(self.level)

    @property
    def crown(self) -> float:
        c = self.track + HEIGHT[self.kind]
        if self.under:
            c = min(c, max(self.track + MIN_OPEN[self.kind], self.level - DECK_M))
        return c

    @property
    def top(self) -> float:
        """The headwall's top and the terrace level behind it (m Bpv)."""
        low = self.crown + (DECK_M if self.under else COVER_M)
        return max(low, self.level) if np.isfinite(self.level) else low


def terrace_level(p: Portal, sample) -> float:
    """Median ground (`sample(x, z)`, the DEM) over the backfill behind the headwall."""
    rx, rz = -p.dz, p.dx
    w = p.half + WALL_SIDE_M + BACKFILL_SIDE_M
    a, s = np.meshgrid(np.arange(TERRACE_FROM_M, BACKFILL_M + 0.1, 1.0), np.arange(-w, w + 0.1, 1.0))
    a, s = a.ravel(), s.ravel()
    v = sample(p.x + p.dx * a + rx * s, p.z + p.dz * a + rz * s)
    v = v[np.isfinite(v)]
    return float(np.median(v)) if len(v) else float("nan")


def _mouths(lines: pd.DataFrame) -> list[tuple[float, float, int, float, np.ndarray]]:
    """(x, z, kind, half width, direction out of the ground line) per flagged line end."""
    out = []
    geoms = lines["geometry"].to_numpy()
    kind = lines["kind"].to_numpy()
    width = lines["width_m"].to_numpy(dtype=float)
    for col, k in (("portal_start", 0), ("portal_end", -1)):
        if col not in lines:
            continue
        for i in np.flatnonzero(lines[col].to_numpy(dtype=bool)):
            c = np.asarray(geoms[i].coords)
            if len(c) < 2:
                continue
            a, b = (c[0], c[1]) if k == 0 else (c[-1], c[-2])
            d = a - b
            d = d / (np.hypot(*d) or 1.0)
            w = RAIL_W / 2 if kind[i] == KIND_RAIL else width[i] / 2 + ROAD_SIDE / 2
            out.append((float(a[0]), float(a[1]), int(kind[i]), w, d))
    return out


def _tunnel_ends(tgeoms: np.ndarray) -> tuple[shapely.STRtree | None, np.ndarray]:
    """Tunnel line ends and the direction into the tunnel at each (as the renderer's alignMouths)."""
    pts, dirs = [], []
    for g in tgeoms:
        c = np.asarray(g.coords)
        if len(c) < 2:
            continue
        for a, b in ((c[0], c[1]), (c[-1], c[-2])):
            d = b - a
            n = np.hypot(*d)
            if n > 0.5:
                pts.append(shapely.Point(a[0], a[1]))
                dirs.append(d / n)
    return (shapely.STRtree(pts) if pts else None), np.array(dirs).reshape(-1, 2)


def _tunnel_dir(x: float, z: float, tree, dirs: np.ndarray) -> np.ndarray | None:
    """Direction into the tunnel whose END lies nearest to (x, z), or None. Not the nearest tunnel
    line: another tunnel passing under a mouth (the tram portal by the main station throat) gave the
    far end of that line, and the cover and cutting were shaped the wrong way round (2026-12-03)."""
    if tree is None:
        return None
    i = tree.query_nearest(shapely.Point(x, z), max_distance=TUNNEL_NEAR_M)
    return dirs[int(i[0])] if len(i) else None


def find_portals(lines: pd.DataFrame) -> list[Portal]:
    tun = lines[lines["kind"].isin([KIND_ROAD_TUNNEL, KIND_RAIL_TUNNEL])]
    tree, tdirs = _tunnel_ends(tun["geometry"].to_numpy())
    mouths = _mouths(lines)
    dirs = []
    for x, z, _k, _w, d in mouths:
        t = _tunnel_dir(x, z, tree, tdirs)
        dirs.append(
            t if t is not None else d
        )  # the ground line's own heading at its end runs into the tunnel
    used = np.zeros(len(mouths), bool)
    out: list[Portal] = []
    for i, (x, z, k, _w, _d) in enumerate(mouths):
        if used[i]:
            continue
        group = [i]
        used[i] = True
        grown = True
        while grown:  # transitively: a mouth near any member joins (one pass missed later neighbours)
            grown = False
            for j in range(i + 1, len(mouths)):
                if used[j] or mouths[j][2] != k or float(np.dot(dirs[i], dirs[j])) < 0.7:
                    continue
                if any(
                    np.hypot(mouths[j][0] - mouths[g][0], mouths[j][1] - mouths[g][1]) < JOIN_M for g in group
                ):
                    group.append(j)
                    used[j] = True
                    grown = True
        d = np.mean([dirs[g] for g in group], axis=0)
        d = d / (np.hypot(*d) or 1.0)
        r = np.array([-d[1], d[0]])
        u = [(mouths[g][0] - x) * r[0] + (mouths[g][1] - z) * r[1] for g in group]
        lo = min(uu - mouths[g][3] for uu, g in zip(u, group, strict=True))
        hi = max(uu + mouths[g][3] for uu, g in zip(u, group, strict=True))
        along = max((mouths[g][0] - x) * d[0] + (mouths[g][1] - z) * d[1] for g in group)
        mid = (lo + hi) / 2
        out.append(
            Portal(x + r[0] * mid + d[0] * along, z + r[1] * mid + d[1] * along, d[0], d[1], (hi - lo) / 2, k)
        )
    return out


def reach_walls(lines: pd.DataFrame) -> int:
    """Ground lines drawn on to the wall of their portal (in place): the mouths of one portal stand in one
    wall, at the farthest of them, and a carriageway whose own mouth is mapped nearer the open ended in the
    grass before it (Těšnov, 10 m, user 2026-12-22). Returns the lines drawn out."""
    portals = find_portals(lines)
    if not portals:
        return 0
    geoms = lines["geometry"].to_numpy().copy()
    kind = lines["kind"].to_numpy()
    done = 0
    for col, k in (("portal_start", 0), ("portal_end", -1)):
        if col not in lines:
            continue
        for i in np.flatnonzero(lines[col].to_numpy(dtype=bool)):
            c = shapely.get_coordinates(geoms[i])
            for p in portals:
                gap = (p.x - c[k][0]) * p.dx + (p.z - c[k][1]) * p.dz
                side = abs((c[k][0] - p.x) * -p.dz + (c[k][1] - p.z) * p.dx)
                if p.kind != kind[i] or side > p.half or not WALL_GAP_M < gap < JOIN_M:
                    continue
                tip = c[k] + gap * np.array([p.dx, p.dz])
                geoms[i] = shapely.LineString(np.vstack([tip, c] if k == 0 else [c, tip]))
                done += 1
                break
    lines["geometry"] = geoms
    return done


OVER_MIN_M = 3.0  # a line this far over the track behind the headwall runs over the tube
OVER_OFF_M = 1.5  # ... and one within this of the terrace is the street there
BACK_NEAR_M = 3.0  # vertices this close to the headwall's final step line take its side


def _along(p: Portal, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Metres into the hill from the mouth; near the headwall's back, WALL_T_M plus the signed distance
    to its final step line: the step moved off grid vertices (step_grid), so a vertex 1 m behind the
    mouth fell in front of it, raised to the terrace, and the cut cell leant from the cutting up into
    the opening (the west Blanka mouth at Sparta drawn 5 m over its road, user 2026-12-08)."""
    along = (x - p.x) * p.dx + (z - p.z) * p.dz
    if not p.back:
        return along
    near = np.flatnonzero(np.abs(along - WALL_T_M) < BACK_NEAR_M)
    if not len(near):
        return along
    pts = shapely.points(x[near], z[near])
    best = np.full(len(near), np.inf)
    signed = np.zeros(len(near))
    for g in p.back:
        d = shapely.distance(pts, g)
        s = shapely.line_locate_point(g, pts)
        a = shapely.line_interpolate_point(g, np.clip(s - 0.2, 0, g.length))
        b = shapely.line_interpolate_point(g, np.clip(s + 0.2, 0, g.length))
        ux, uz = shapely.get_x(b) - shapely.get_x(a), shapely.get_y(b) - shapely.get_y(a)
        q = shapely.line_interpolate_point(g, s)
        rx, rz = x[near] - shapely.get_x(q), z[near] - shapely.get_y(q)
        left = ux * rz - uz * rx > 0  # the hill side: behind the headwall
        on = (d < best) & (s > 0.01) & (s < g.length - 0.01)
        best = np.where(on, d, best)
        signed = np.where(on, np.where(left, d, -d), signed)
    hit = np.isfinite(best)
    along[near[hit]] = WALL_T_M + signed[hit]
    return along


def shape_terrain(
    portals: list[Portal], h: np.ndarray, x: np.ndarray, z: np.ndarray, cell: float, on_line=None, over=None
) -> int:
    """Cut the approach, raise its banks, back-fill the headwall and cover the tube around each portal
    (heights `h` in place). `on_line(x, z)`: True where a graded line owns the ground (no bank there);
    `over(x, z)`: the level of the highest graded line owning the ground (NaN: none)."""
    changed = 0
    for p in portals:
        if not np.isfinite(p.track):
            continue
        rx, rz = -p.dz, p.dx
        along = _along(p, x, z)  # > 0 into the hill
        side = np.abs((x - p.x) * rx + (z - p.z) * rz)
        # cutting in front: ground no higher than the track, out to the wing walls
        # (a tube under other lines gets a narrow trench only: the lines beside it keep their ground)
        # (walls along the approach: the cutting is inside them, the streets beside keep their ground)
        cut_w = p.wall_off - 0.1 if p.walled else p.half + (CUT_SIDE_M if p.cover else 0.5)
        blend = 0.01 if p.walled else BLEND_M if p.cover else 3.0
        front = (along < WALL_T_M) & (along > -(CUT_M + blend)) & (side < cut_w + blend)
        if front.any():
            fa = np.clip((-(along[front]) - CUT_M) / blend, 0, 1)
            fs = np.clip((side[front] - cut_w) / blend, 0, 1)
            wgt = (1 - np.maximum(fa, fs)) ** 2
            low = np.minimum(h[front], p.track)
            h[front] = h[front] * (1 - wgt) + low * wgt
            changed += int(front.sum())
        top = p.top
        # banks beside the cutting, up to the headwall top at the wall and falling towards the open
        # (a hillside portal only: an underpass's banks raised hills along the approach beside the
        # street it runs under, Těšnov and Sparta, user 2026-12-08)
        bank = (along <= 0.5) & (along > -BANK_LEN) & (side >= cut_w) & (side < cut_w + BANK_W + BANK_BLEND_M)
        if p.cover and bank.any():
            idx = np.flatnonzero(bank)
            if on_line is not None:
                idx = idx[~on_line(x[idx], z[idx])]
            ws = 1 - np.clip((side[idx] - cut_w - BANK_W) / BANK_BLEND_M, 0, 1)
            wa = np.clip((BANK_LEN + along[idx]) / BANK_BLEND_M, 0, 1)  # fades over its last metres
            target = top - BANK_FALL * np.clip(-along[idx], 0, None)
            raised = np.maximum(h[idx], h[idx] + (target - h[idx]) * ws * wa)
            changed += int((raised > h[idx] + 0.01).sum())
            h[idx] = raised
        # the headwall's back: ground at its top right behind it, also with no hill over the tube. A
        # terrain step runs along the wall's back (pack/steps.py from_portals), so the ground switches
        # from the cutting to the hill there and the hill stands behind the opening (user, 2026-12-04)
        start = WALL_T_M if cell <= STEP_CELL_MAX_M else max(cell, 4.0)
        fill_w = p.half + WALL_SIDE_M + BACKFILL_SIDE_M
        fill = (along > start) & (along < BACKFILL_M + BACKFILL_BLEND_M) & (side < fill_w + BACKFILL_BLEND_M)
        if fill.any():
            # level at the terrace: raised and lowered (bumps too), except under a graded line
            idx = np.flatnonzero(fill)
            fa = np.clip((along[idx] - BACKFILL_M) / BACKFILL_BLEND_M, 0, 1)
            fs = np.clip((side[idx] - fill_w) / BACKFILL_BLEND_M, 0, 1)
            wgt = 1 - np.maximum(fa, fs)
            new = h[idx] * (1 - wgt) + top * wgt
            if on_line is not None:
                kept = on_line(x[idx], z[idx])
                # the line in the tube is graded a cell past the mouth: its band is no street behind the
                # headwall, and a street over the tube has its own level there, not that one's. The
                # street over the Těšnov road tunnel broke off at the headwall (user 2026-12-22)
                lv = over(x[idx], z[idx]) if over is not None else np.full(len(idx), np.nan)
                kept &= ~(lv < p.track + OVER_MIN_M)
                # (under a street a graded line keeps its own level: the terrace lifted the street
                # beside the north Těšnov tram mouth 3 m where it ran onto it, user 2026-12-08)
                # (a line far off the terrace is on another structure: the ground stays as it was)
                street = np.isfinite(lv) & (np.abs(lv - p.top) <= OVER_OFF_M)
                own = np.where(street, lv, h[idx])
                new[kept] = own[kept] if p.under else np.maximum(own[kept], new[kept])
            changed += int((np.abs(new - h[idx]) > 0.01).sum())
            h[idx] = new
        # cover behind: from right behind the headwall, at least crown + cover over the tube
        if not p.cover:
            continue
        cov_w = p.half + SHOULDER_M
        back = (along > start) & (along < COVER_DEPTH_M + BLEND_M) & (side < cov_w + BLEND_M)
        if back.any():
            ba = np.clip((along[back] - COVER_DEPTH_M) / BLEND_M, 0, 1)
            bs = np.clip((side[back] - cov_w) / BLEND_M, 0, 1)
            wgt = 1 - np.maximum(ba, bs)
            high = np.maximum(h[back], top)
            h[back] = h[back] * (1 - wgt) + high * wgt
            changed += int(back.sum())
    # the cuttings' trenches again, last: a neighbouring portal's bank or backfill never refills one
    # (the east Vinohrady portal's tracks climbed a ramp raised by the next portal's bank, 2026-12-04)
    return changed + trenches(portals, h, x, z, cell)


def trenches(
    portals: list[Portal],
    h: np.ndarray,
    x: np.ndarray,
    z: np.ndarray,
    cell: float = 0.0,
    roads: np.ndarray | None = None,
) -> int:
    """The approach in front of each headwall exactly at track level, out to the wing walls (in place).
    Run again after the terraces: a wall found beside the approach lifted it into spikes in front of
    the Letná tunnel mouth, and the road climbed into the opening (user 2026-12-07). `roads`: vertices
    on a road's carriageway at an underpass (grading.roads_on_their_level); outside the opening the
    trench leaves them (its cell of margin cut the main road beside the Vyšehrad road tunnel 6.7 m
    deep, user 2026-12-08)."""
    # floors first: a neighbouring approach's floor rising away from its own mouth overwrote this
    # mouth's trench (two rail mouths 20 m apart at 1124, 1986: 2.6 m)
    n = sum(_floor(p, h, x, z) for p in portals if np.isfinite(p.track))
    for p in portals:
        if np.isfinite(p.track):
            along = _along(p, x, z)
            side = np.abs((x - p.x) * -p.dz + (z - p.z) * p.dx)
            # at least one terrain cell past the opening: a narrower core left the corners beside it at
            # the bank's height, and the drawn ground leant up into the approach (Sparta, 2 m)
            margin = p.wall_off - p.half - 0.1 if p.walled else max(CUT_SIDE_M if p.cover else 0.5, cell)
            core = (along < WALL_T_M) & (along > -CUT_M) & (side < p.half + margin)
            if roads is not None and p.under:
                core &= ~(roads & (side > p.half + 0.5))
            core = (core | _inside_walls(p, x, z, along, side)) & (np.abs(h - p.track) > 0.01)
            h[core] = p.track
            n += int(core.sum())
    return n + _twin_medians(portals, h, x, z)


def _inside_walls(p: Portal, x: np.ndarray, z: np.ndarray, along: np.ndarray, side: np.ndarray) -> np.ndarray:
    """Beside the opening, on the lower side of an approach wall as drawn. By the planned line a grid
    corner between the two kept the street's level, and the street sloped down across the opening
    (96, -1184; Čechův most, 2026-12-23)."""
    from .step_grid import CLEAR_M

    out = np.zeros(len(x), dtype=bool)
    if p.floor is None:
        return out
    lat = (x - p.x) * p.dz - (z - p.z) * p.dx  # > 0: side 1.0 (approach.find)
    front = (along < WALL_T_M) & (along > -min(CUT_M, p.floor[3])) & (side > p.half)
    for sd, off, wl in zip(p.wall_sides, p.wall_offs, p.wall_lines or (), strict=False):
        if wl is None:
            continue
        near = np.flatnonzero(front & (lat * sd > 0) & (side < off + CLEAR_M + WALL_DRIFT_M))
        if len(near):
            out[near] = _below(wl, x[near], z[near])
    return out


WALL_DRIFT_M = 1.0  # a wall's final line stands at most this far past the planned one (step_grid)


def _floor(p: Portal, h: np.ndarray, x: np.ndarray, z: np.ndarray) -> int:
    """Ground between a walled approach's walls at the track's graded profile (in place): folds of
    the street level beside it put the Těšnov trams on bumps of 0.5-2 m (user 2026-12-08)."""
    if p.floor is None:
        return 0
    g, s, hp, reach, band = p.floor
    x0, z0, x1, z1 = g.bounds
    inner = p.wall_off - 0.1 if np.isfinite(p.wall_off) else p.half + 0.2
    # each side out to its own wall as drawn: step_grid moves a wall off the grid corners onto its
    # upper side, 0.35 m at a time, and a detour can push the next stretch past another corner (the
    # Těšnov east wall stood 0.8 m out): a corner outside the planned wall but inside the drawn one
    # kept the street's level, and the trams rode a 1.3 m ramp in the cell along it (user 2026-12-08).
    # Candidates out to the drift past the planned wall, then the final line's lower side decides.
    from .step_grid import CLEAR_M

    lines = p.wall_lines or (None,) * len(p.wall_sides)
    side_in = {
        sd: off + CLEAR_M - 0.01 + (WALL_DRIFT_M if wl is not None else 0.0)
        for sd, off, wl in zip(p.wall_sides, p.wall_offs, lines, strict=True)
    }
    in_l, in_r = side_in.get(1.0, inner), side_in.get(-1.0, inner)
    w = max(in_l, in_r, band)
    cand = np.flatnonzero((x > x0 - w) & (x < x1 + w) & (z > z0 - w) & (z < z1 + w))
    if not len(cand):
        return 0
    pts = shapely.points(x[cand], z[cand])
    d = shapely.distance(pts, g)
    at = shapely.line_locate_point(g, pts)
    # the side of each point: left of the line (outward from the mouth) is side 1.0
    a = shapely.line_interpolate_point(g, np.clip(at - 0.25, 0, g.length))
    b = shapely.line_interpolate_point(g, np.clip(at + 0.25, 0, g.length))
    ax, az = shapely.get_x(a), shapely.get_y(a)
    left = (shapely.get_x(b) - ax) * (z[cand] - az) - (shapely.get_y(b) - az) * (x[cand] - ax) > 0
    inner = np.where(left, in_l, in_r)
    # where the final wall line is known, exactly the points on its lower side (out to the drift)
    near = d < np.where(at <= reach, inner, band)
    for sd, wl in zip(p.wall_sides, lines, strict=True):
        if wl is None:
            continue
        mine = (left == (sd > 0)) & (at <= reach)
        if mine.any():
            near[mine] &= _below(wl, x[cand][mine], z[cand][mine]) | (d[mine] < band)
    # between the walls out to their end, then the track's own band on along the approach (past the
    # walls a terrace beside the street lifted the north Těšnov tracks 2 m)
    # (the first CUT_M stay the trench, flat at the mouth's level)
    on = near & (at > CUT_M) & (at < g.length - 0.01)
    v = cand[on]
    h[v] = np.interp(at[on], s, hp)
    return len(v)


def _below(line, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Points on the lower side of a step line (steps.Step: the upper side is on its left)."""
    pts = shapely.points(x, z)
    at = shapely.line_locate_point(line, pts)
    a = shapely.line_interpolate_point(line, np.maximum(at - 0.25, 0.0))
    b = shapely.line_interpolate_point(line, np.minimum(at + 0.25, line.length))
    ax, az = shapely.get_x(a), shapely.get_y(a)
    return (shapely.get_x(b) - ax) * (z - az) - (shapely.get_y(b) - az) * (x - ax) < 0


def same_opening(p: Portal, q: Portal) -> bool:
    """Two mouths of one opening (trams in a road tunnel, Vyšehrad): parallel, headwalls in line, the
    centres less than the narrower half width apart sideways. Not twins: each skipped its approach wall
    on the other's side, the headwall step ended at the opening, and its uncut end cells sloped the
    ground up across the opening (user 2026-12-08)."""
    if p.dx * q.dx + p.dz * q.dz < TWIN_COS:
        return False
    ex, ez = q.x - p.x, q.z - p.z
    lat = abs(ex * -p.dz + ez * p.dx)
    return abs(ex * p.dx + ez * p.dz) <= TWIN_ALONG_M and lat < min(p.half, q.half)


def _twins(portals: list[Portal]) -> list[tuple[Portal, Portal]]:
    """Pairs of mouths side by side (two carriageways, two tracks in their own tubes): nearly parallel,
    their headwalls in line, their openings at most TWIN_GAP_M apart."""
    out = []
    ok = [p for p in portals if np.isfinite(p.track)]
    for i, p in enumerate(ok):
        for q in ok[i + 1 :]:
            if p.dx * q.dx + p.dz * q.dz < TWIN_COS:
                continue
            ex, ez = q.x - p.x, q.z - p.z
            lat = abs(ex * -p.dz + ez * p.dx)
            if same_opening(p, q):
                continue
            if abs(ex * p.dx + ez * p.dz) <= TWIN_ALONG_M and lat - p.half - q.half <= TWIN_GAP_M:
                out.append((p, q))
    return out


def _twin_medians(portals: list[Portal], h: np.ndarray, x: np.ndarray, z: np.ndarray) -> int:
    """The ground between twin mouths' approaches at their track level (in place): each portal's bank
    raised the ground beside it, so a ridge stood between the Blanka mouths at Sparta and half
    covered one opening (user 2026-12-07)."""
    n = 0
    for p, q in _twins(portals):
        dx, dz = p.dx + q.dx, p.dz + q.dz
        dl = np.hypot(dx, dz)
        dx, dz = dx / dl, dz / dl
        rx, rz = -dz, dx
        cx, cz = (p.x + q.x) / 2, (p.z + q.z) / 2
        sp = (p.x - cx) * rx + (p.z - cz) * rz
        sq = (q.x - cx) * rx + (q.z - cz) * rz
        along = (x - cx) * dx + (z - cz) * dz
        side = (x - cx) * rx + (z - cz) * rz
        lo, hi = min(sp, sq), max(sp, sq)
        mid = (along < WALL_T_M) & (along > -CUT_M) & (side > lo) & (side < hi)
        if not mid.any():
            continue
        t = (side[mid] - sp) / (sq - sp)
        target = p.track + (q.track - p.track) * t
        move = np.abs(h[mid] - target) > 0.01
        idx = np.flatnonzero(mid)[move]
        h[idx] = target[move]
        n += len(idx)
    return n


def zone(p: Portal) -> shapely.Polygon:
    """Ground the portal shapes itself (cutting, banks, headwall, cover): no other wall stands in it."""
    rx, rz = -p.dz, p.dx
    w = p.half + max(SHOULDER_M, CUT_SIDE_M) + 1.0
    a0, a1 = -(CUT_M + 2.0), COVER_DEPTH_M
    pts = [
        (p.x + p.dx * a + rx * s * w, p.z + p.dz * a + rz * s * w)
        for a, s in ((a0, -1), (a0, 1), (a1, 1), (a1, -1))
    ]
    return shapely.Polygon(pts)


def cover_zone(p: Portal) -> shapely.Polygon:
    """Ground over the tube that the cover would raise."""
    rx, rz = -p.dz, p.dx
    w = p.half + SHOULDER_M
    a0, a1 = 4.0, COVER_DEPTH_M
    pts = [
        (p.x + p.dx * a + rx * s * w, p.z + p.dz * a + rz * s * w)
        for a, s in ((a0, -1), (a0, 1), (a1, 1), (a1, -1))
    ]
    return shapely.Polygon(pts)


def mark_cover(portals: list[Portal], ground_lines: np.ndarray) -> int:
    """No hill over a tube that runs under other roads or tracks (a tram underpass below a rail
    yard, a road tunnel under a street): their ground already stands over it. Returns how many."""
    tree = shapely.STRtree(ground_lines) if len(ground_lines) else None
    n = 0
    for p in portals:
        if tree is None:
            continue
        zone = cover_zone(p)
        mouth = shapely.Point(p.x, p.z).buffer(p.half + 3.0)
        for i in tree.query(zone, predicate="intersects"):
            g = ground_lines[int(i)]
            # the portal's own approach lines end at the mouth: they do not count
            if shapely.intersects(g, mouth) and shapely.length(shapely.intersection(g, zone)) < 3.0:
                continue
            p.cover = False
            n += 1
            break
    return n


def footprint(portals: list[Portal]) -> shapely.Geometry:
    """Ground the portals occupy (cutting, headwall, cover), for clearing trees."""
    polys = []
    for p in portals:
        rx, rz = -p.dz, p.dx
        w = max(p.half + SHOULDER_M, p.half + CUT_SIDE_M)
        pts = [(p.x - p.dx * CUT_M + rx * s * w, p.z - p.dz * CUT_M + rz * s * w) for s in (-1, 1)] + [
            (p.x + p.dx * 10 + rx * s * w, p.z + p.dz * 10 + rz * s * w) for s in (1, -1)
        ]
        polys.append(shapely.Polygon(pts).buffer(TREE_CLEAR_M))
    return shapely.union_all(polys) if polys else shapely.GeometryCollection()


def headwall(p: Portal) -> shapely.LineString:
    """The headwall across the mouth (scene x, z), end to end."""
    rx, rz = -p.dz, p.dx
    w = p.half + WALL_SIDE_M
    cx, cz = p.x + p.dx * WALL_T_M / 2, p.z + p.dz * WALL_T_M / 2
    return shapely.LineString([(cx - rx * w, cz - rz * w), (cx + rx * w, cz + rz * w)])


def opening(p: Portal) -> shapely.LineString:
    """The arch opening's span across the mouth."""
    rx, rz = -p.dz, p.dx
    cx, cz = p.x + p.dx * WALL_T_M / 2, p.z + p.dz * WALL_T_M / 2
    return shapely.LineString([(cx - rx * p.half, cz - rz * p.half), (cx + rx * p.half, cz + rz * p.half)])
