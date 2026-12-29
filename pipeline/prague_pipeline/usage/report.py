"""`pp use --report DIR`: what a person needs to check the classes: a map of the uncertain buildings and of
those drawn differently, the uncertain ones by how much of them one sees, and the numbers."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from ..context import Context
from .probe import table

M_PER_PX = 8.0
COLOURS = {  # colour-blind safe (Okabe-Ito); later ones lie on top
    "other": (205, 205, 200),
    "uncertain": (230, 159, 0),
    "shed": (86, 180, 233),
    "hall": (0, 114, 178),
    "blank": (213, 94, 0),
}


def draw(x: np.ndarray, z: np.ndarray, size: np.ndarray, what: np.ndarray) -> tuple[np.ndarray, list[float]]:
    """A picture of all buildings as dots of their own size, and the scene point of its upper left corner."""
    x0, z0 = np.floor(x.min() / 100) * 100, np.floor(z.min() / 100) * 100
    w, h = int((x.max() - x0) / M_PER_PX) + 12, int((z.max() - z0) / M_PER_PX) + 12
    img = np.full((h, w, 3), 252, dtype=np.uint8)
    for name, colour in COLOURS.items():
        m = what == name
        least = 1 if name in ("other", "shed", "uncertain") else 3
        px = np.maximum(least, np.round(np.sqrt(size[m]) / M_PER_PX)).astype(int)
        for cx, cz, n in zip((x[m] - x0) / M_PER_PX, (z[m] - z0) / M_PER_PX, px, strict=True):
            i, j = max(0, int(cz - n / 2 + 0.5)), max(0, int(cx - n / 2 + 0.5))
            img[i : i + n, j : j + n] = colour
    return img, [float(x0), float(z0)]


def write(ctx: Context, out: Path, n: int = 300) -> int:
    import imagecodecs

    out.mkdir(parents=True, exist_ok=True)
    t = table(ctx)
    what = np.where(t["look"] != "", t["look"], np.where(t["class"] == "uncertain", "uncertain", "other"))
    xz = t["x"].to_numpy(float), t["z"].to_numpy(float)
    img, corner = draw(*xz, t["footprint_m2"].to_numpy(float), what.astype(object))
    (out / "map.png").write_bytes(imagecodecs.png_encode(img))
    # how much of it one sees from the side: its width times its height
    t["seen_m2"] = np.sqrt(t["footprint_m2"]) * t["ridge_h"]
    u = t[t["class"] == "uncertain"].sort_values("seen_m2", ascending=False)
    cols = ["building_id", "x", "z", "footprint_m2", "ridge_h", "seen_m2", "reasons"]
    count = t.groupby(["class", "confidence"]).size()
    got = {
        "map": {"corner": corner, "m_per_px": M_PER_PX},
        "buildings": len(t),
        "classes": [[*k, int(v)] for k, v in count.items()],
        "looks": {k: int(v) for k, v in t.loc[t["look"] != "", "look"].value_counts().items()},
        "drawn_differently_without_record": int(((t["look"] != "") & t["estimated"]).sum()),
        "uncertain": len(u),
        "listed": json.loads(u.head(n)[cols].round(1).to_json(orient="values")),
    }
    (out / "report.json").write_text(json.dumps(got, ensure_ascii=False), encoding="utf-8")
    pd.DataFrame(u[cols]).round(1).to_csv(out / "uncertain.csv", index=False)
    print(f"[pp] {len(t)} buildings, {len(u)} uncertain; map.png, report.json and uncertain.csv in {out}")
    return 0
