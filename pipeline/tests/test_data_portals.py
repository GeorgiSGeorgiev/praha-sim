"""Tunnel portals in built 14_pack data, fourth round (run with -m data; user 2026-12-08):
- an underpass (a tube under other lines, no hill over it) raised the ground over its tube into a hill
  the street humped over: the Těšnov tram underpass stood 9 m over the junction it runs under.
Each lists its worst spots with scene coordinates.
"""

from __future__ import annotations

import json

import numpy as np
import pytest
from helpers import area_params
from test_data_ground import _ground
from test_data_shape import _report

from prague_pipeline.areas import DATA_BUILD

pytestmark = pytest.mark.data
params = area_params("14_pack")

BEHIND_M = (4.0, 9.0)  # the ground over the tube this far behind the headwall ...
HILL_M = 1.5  # ... stands at most this over the street level behind it (portals.json "level")
# (ratchet; 2026-12-30: 1, a park's slope 2.3 m over the tunnel mouth at -1657, 1818, no street:
# looked at, it draws as a hillside)
ALLOWED_HILLS = 1
FRONT_M = (2.0, 12.0)  # the way in, this far before the headwall, over the middle of the opening ...
BLOCKED_M = 1.2  # ... stands at most this over the mouth, plus a steep ramp's climb
RAMP_SLOPE = 0.09
ALLOWED_BLOCKED = (
    10  # (ratchet; pilot 2026-12-23: 9, corner cells where a headwall and a wall share a grid cell)
)


def _portals(area):
    f = DATA_BUILD / area / "14_pack" / "out" / "portals.json"
    if not f.exists():
        pytest.skip(f"{area}: no portals.json")
    out = json.loads(f.read_text(encoding="utf-8"))["portals"]
    if out and "level" not in out[0]:
        pytest.skip(f"{area}: portals.json has no levels (built before 2026-12-08)")
    return out


@params
def test_an_underpass_raises_no_hill_over_the_street(area):
    """The ground behind an underpass's headwall is the street it runs under (portals.Portal.crown:
    the opening fits under it, the tracks dip to the least clearance), not crown + cover."""
    g = _ground(area)
    hills = []
    for p in _portals(area):
        if p["cover"] or p.get("y") is None or p.get("level") is None:
            continue
        a, s = np.meshgrid(np.linspace(*BEHIND_M, 4), np.linspace(-0.5, 0.5, 3) * p["half"])
        x = p["x"] + p["dx"] * a.ravel() - p["dz"] * s.ravel()
        z = p["z"] + p["dz"] * a.ravel() + p["dx"] * s.ravel()
        h = g.at(x, z)
        if np.isfinite(h).any():
            over = float(np.nanmax(h)) - p["level"]
            if over > HILL_M:
                hills.append((over, p["x"], p["z"]))
    assert len(hills) <= ALLOWED_HILLS, _report(
        hills, f"{len(hills)} underpasses raise the ground over their tube > {HILL_M} m over the street (m)"
    )


@params
def test_the_way_into_a_tunnel_is_free(area):
    """No ground stands in an opening: a street above, held by no wall, spilled over the ramp under it."""
    g = _ground(area)
    blocked = []
    for p in _portals(area):
        if p.get("y") is None:
            continue
        a, s = np.meshgrid(np.linspace(*FRONT_M, 6), np.linspace(-0.6, 0.6, 5) * p["half"])
        x = p["x"] - p["dx"] * a.ravel() - p["dz"] * s.ravel()
        z = p["z"] - p["dz"] * a.ravel() + p["dx"] * s.ravel()
        over = g.at(x, z) - p["y"] - RAMP_SLOPE * a.ravel()
        if np.isfinite(over).any() and np.nanmax(over) > BLOCKED_M:
            k = int(np.nanargmax(over))
            blocked.append((float(over[k]), float(x[k]), float(z[k])))
    assert len(blocked) <= ALLOWED_BLOCKED, _report(
        blocked, f"{len(blocked)} tunnel mouths with ground in the way > {BLOCKED_M} m (m)"
    )
