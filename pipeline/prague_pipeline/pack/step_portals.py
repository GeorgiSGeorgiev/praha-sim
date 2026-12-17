"""Terrain steps along tunnel portal headwalls (pack/steps.py)."""

from __future__ import annotations

import numpy as np
import shapely

from .step_core import (
    TWIN_JOIN_M,
    TWIN_OVERLAP_M,
    Step,
)

HEADWALL_PAST_M = 6.0  # a headwall step runs on past each side of its opening (more than a 5 m cell)
# past a side without an approach wall that run is a real step (the hill behind, track level in front),
# but the headwall step draws no wall: a slot into the hill beside the Letná headwall showed the tube
# behind it (user 2026-12-08). A drawn wall ("portal_run") covers it, from RUN_OVERLAP_M inside the
# headwall's end (over one terrain cell: its own first cell stays uncut, the headwall step cuts that)
RUN_OVERLAP_M = 6.0
WALL_FOUND_M = 1.5  # an approach wall's final first point lies this close to the planned one


def from_portals(portals: list) -> list[Step]:
    """A step along the back of each portal's headwall: the hill over the tube (pack/portals.py) starts
    right behind the wall and the cutting in front stays at track level, so the black opening sits in
    the hill and no terrain cell slopes between them (user, 2026-12-04). The renderer draws no wall
    for these (the headwall is the wall); flagged by source "portal" and line class 1."""
    from .portals import WALL_SIDE_M, WALL_T_M, _twins

    out, of, runs = [], {}, []
    twins = _twins(portals)
    toward = {}  # sides facing a twin: the median joins there, no run past the wall (1.0 left, -1.0 right)
    for p, q in twins:
        for a, b in ((p, q), (q, p)):
            lat = (b.x - a.x) * a.dz - (b.z - a.z) * a.dx
            toward.setdefault(id(a), set()).add(1.0 if lat > 0 else -1.0)
    for p in portals:
        if not np.isfinite(p.track):
            continue
        rx, rz = -p.dz, p.dx
        w = p.half + WALL_SIDE_M
        cx, cz = p.x + p.dx * WALL_T_M, p.z + p.dz * WALL_T_M
        u = np.linspace(w, -w, max(2, int(np.ceil(2 * w / 2.0)) + 1))  # right to left: the hill on the left
        bottom = np.full(len(u), p.track)
        # past a side with an approach wall the line runs on HEADWALL_PAST_M at the wall top (no step):
        # the renderer leaves a step's end cell uncut, and the cell where it ended held the approach
        # wall too, so the ground sloped up across the Vyšehrad opening's corner (user 2026-12-08)
        # A side without a wall runs on as the face itself (track level in front): its end cell held the
        # opening's corner and sloped across the Vyšehrad opening's river side. Not towards a twin.
        walled = getattr(p, "wall_sides", ())
        past = {
            sd: (p.top if sd in walled else p.track) for sd in (1.0, -1.0) if sd not in toward.get(id(p), ())
        }
        if -1.0 in past:  # right
            u, bottom = np.r_[w + HEADWALL_PAST_M, u], np.r_[past[-1.0], bottom]
        if 1.0 in past:  # left
            u, bottom = np.r_[u, -w - HEADWALL_PAST_M], np.r_[bottom, past[1.0]]
        xz = np.column_stack([cx + rx * u, cz + rz * u])
        of[id(p)] = len(out)
        out.append(Step(xz, np.full(len(u), p.top), bottom, "portal"))
        # clear_crossings never cuts the opening's span, nor the run past a walled side (at the wall
        # top: no step for a road over it). A road cut that run 0.9 m past the Těšnov tram opening,
        # whose corner cell was the step's uncut end cell: a 2.6 m wedge inside it (user 2026-12-08)
        ext = {
            sd: (w - p.half + HEADWALL_PAST_M if sd in past and sd in walled else 0.0) for sd in (1.0, -1.0)
        }
        right, left = p.half + ext[-1.0], -(p.half + ext[1.0])
        span = shapely.LineString([(cx + rx * right, cz + rz * right), (cx + rx * left, cz + rz * left)])
        out[-1].keep = shapely.buffer(span, 1.0)
        for sd in past:
            if sd in walled:
                continue
            # right to left like the headwall step (the hill on the left)
            a, b = (
                (w + HEADWALL_PAST_M, w - min(RUN_OVERLAP_M, w))
                if sd == -1.0
                else (-w + min(RUN_OVERLAP_M, w), -w - HEADWALL_PAST_M)
            )
            ru = np.linspace(a, b, max(2, int(np.ceil(abs(a - b) / 2.0)) + 1))
            run = Step(
                np.column_stack([cx + rx * ru, cz + rz * ru]),
                np.full(len(ru), p.top),
                np.full(len(ru), p.track),
                "portal_run",
            )
            run.keep = out[-1].keep
            runs.append(run)
    # twin mouths: a drawn wall closes the headwall line between them. The terrain there sloped from the
    # terrace behind to the cutting in front, a green spike between the Blanka openings at Sparta
    # (user 2026-12-08)
    for p, q in twins:
        a, b = out[of[id(p)]], out[of[id(q)]]
        if np.hypot(*(a.xz[-1] - b.xz[0])) > np.hypot(*(b.xz[-1] - a.xz[0])):
            a, b = b, a  # a ends where b starts (both run right to left)
        if np.hypot(*(a.xz[-1] - b.xz[0])) > TWIN_JOIN_M:
            continue
        # running TWIN_OVERLAP_M on along both headwalls: the renderer leaves a step's first and last
        # terrain cell uncut, so the cells at the joints sloped from the terrace to the cutting (the
        # spikes stayed with a median of its own, 2026-12-08); along the headwalls the first chord wins
        ka = np.flatnonzero(np.hypot(*(a.xz - a.xz[-1]).T) <= TWIN_OVERLAP_M)
        kb = np.flatnonzero(np.hypot(*(b.xz - b.xz[0]).T) <= TWIN_OVERLAP_M)
        out.append(
            Step(
                np.vstack([a.xz[ka], b.xz[kb]]),
                np.r_[a.top[ka], b.top[kb]],
                np.r_[a.bottom[ka], b.bottom[kb]],
                "portal_median",
            )
        )
    # the drawn runs first: the renderer keeps the first step line through a cell, and the cell at the
    # headwall's end is the run's (behind the headwall, its wall stays hidden)
    return runs + out
