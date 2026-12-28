"""Places on the grass of the big parks where people sit down together on a warm dry day (user 2026-12-28).
Our own addition: nobody maps them. Who sits there and when: web/src/sim/peds/seats.ts."""

from __future__ import annotations

import numpy as np
import shapely

PARK_M2 = 20_000.0
M2_PER_PLACE = 1800.0
MOST = 45  # in one park
NEAR_M, FAR_M = 4.5, 22.0  # from the middle of the next path
ROOM_M = 1.7
APART_M = 9.0
FLAT_M = 0.35  # the ground under the blanket rises no more than this
SEED = 20261228


def places(yard, parks: np.ndarray, ways: np.ndarray) -> tuple[list[list], dict]:
    """Rows x, z, a (which way the first looks), n (how many sit there); and counts. `yard`: what stands
    (pack/furniture.py Yard)."""
    rng = np.random.default_rng(SEED)
    tree = shapely.STRtree(ways)
    out: list[list] = []
    per_park = []
    for park in parks:
        if park.area < PARK_M2:
            continue
        want = min(MOST, int(park.area / M2_PER_PLACE))
        x0, z0, x1, z1 = park.bounds
        inner = park.buffer(-ROOM_M)
        got: list[np.ndarray] = []
        for q in rng.uniform((x0, z0), (x1, z1), (want * 25, 2)):
            if len(got) >= want:
                break
            p = shapely.Point(q)
            if not inner.contains(p) or any(np.hypot(*(q - g)) < APART_M for g in got):
                continue
            if len(tree.query(p, predicate="dwithin", distance=NEAR_M)):
                continue
            if not len(tree.query(p, predicate="dwithin", distance=FAR_M)):
                continue
            ring = q + ROOM_M * np.array([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]])
            y = yard.y(*ring)
            shape = p.buffer(ROOM_M, 4)
            if not np.isfinite(y).all() or np.ptp(y) > FLAT_M or not yard.free(shape):
                continue
            yard.put(shape)
            got.append(q)
            out.append(
                [
                    q[0],
                    q[1],
                    rng.uniform(0, 2 * np.pi),
                    int(rng.choice([2, 3, 4, 5], p=[0.35, 0.3, 0.25, 0.1])),
                ]
            )
        per_park.append(len(got))
    return out, {
        "places": len(out),
        "seats": int(sum(r[3] for r in out)),
        "parks": sum(n > 0 for n in per_park),
    }
