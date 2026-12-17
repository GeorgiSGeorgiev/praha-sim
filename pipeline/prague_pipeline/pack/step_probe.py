"""`pp steps-near "x,z"`: the terrain steps (pack/steps.py) near a scene point, from the last pack's
steps.json, with their top and foot levels, so a terrace lifting a street or a track can be traced
to the wall that made it without opening the build data."""

from __future__ import annotations

import json

import numpy as np

from ..context import Context


def near(ctx: Context, point: str, radius: float = 40.0) -> int:
    path = ctx.paths.build("14_pack") / "steps.json"
    if not path.exists():
        print(f"[pp] no {path.name}: build the 14_pack stage first")
        return 1
    x, z = (float(v) for v in point.split(","))
    steps = json.loads(path.read_text(encoding="utf-8"))
    found = 0
    for k, st in enumerate(steps):
        a = np.asarray(st["xzt"], dtype=float)
        if not len(a):
            continue
        d = np.hypot(a[:, 0] - x, a[:, 1] - z)
        if d.min() > radius:
            continue
        found += 1
        length = float(np.hypot(*np.diff(a[:, :2], axis=0).T).sum()) if len(a) > 1 else 0.0
        print(
            f"step {k} ({st['source']}): {len(a)} points, {length:.0f} m, "
            f"nearest {d.min():.1f} m; top {a[:, 2].min():.1f}-{a[:, 2].max():.1f}, "
            f"foot {a[:, 3].min():.1f}-{a[:, 3].max():.1f}"
        )
        near_pts = np.flatnonzero(d <= radius)
        lo, hi = max(int(near_pts.min()) - 1, 0), min(int(near_pts.max()) + 2, len(a))
        for x_, z_, t, b in a[lo:hi]:
            print(f"    {x_:8.1f} {z_:8.1f}   top {t:6.1f}  foot {b:6.1f}")
    print(f"[pp] {found} steps within {radius:.0f} m of ({x:.1f}, {z:.1f})")
    return 0
