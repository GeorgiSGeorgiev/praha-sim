"""`pp zoo --table`: every enclosure with its size, sides, animals and problems."""

from __future__ import annotations

from collections import Counter

import numpy as np

from ..context import Context
from .enclosures import resolve
from .faces import faces
from .osm_zoo import read


def report(ctx: Context) -> int:
    outline, things = read(ctx)
    for f in faces(things):
        q = f.representative_point()
        print(f"face {q.x:.0f},{q.y:.0f} {f.area:.0f} m2")
    rows = resolve(things, outline)
    bad = 0
    for e in rows:
        run: Counter[str] = Counter()
        for kind, p in e.sides:
            run[kind] += float(np.hypot(*np.diff(p, axis=0).T).sum())
        sides = " ".join(f"{k}:{v:.0f}" for k, v in run.items())
        who = ", ".join(f"{a['species']} {'.'.join(map(str, a['count']))}" for a in e.rec["animals"])
        room = getattr(e.land, "area", 0.0)
        print(f"{e.id:22} {e.ring.area:6.0f} m2 room {room:6.0f} {sides:44} {e.rec['confidence']:6} {who}")
        for p in e.problems:
            print(f"    !! {p}")
        bad += bool(e.problems)
    print(f"[pp] zoo: {len(rows)} enclosures, {bad} with problems")
    return 1 if bad else 0
