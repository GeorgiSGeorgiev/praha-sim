"""`pp use`: the class of the buildings round a place, and why."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import shapely

from ..context import Context
from ..io import read_layer
from ..pack.frame import krovak_to_scene


def table(ctx: Context) -> pd.DataFrame:
    """Every building's class with its place in scene metres and its main measures."""
    cols = [
        "building_id", "ridge_h", "eave_h", "footprint_m2", "floors", "osm_id", "osm_building", "momc_kod",
        "name", "source",
    ]  # fmt: skip
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings", columns=cols)
    p = shapely.point_on_surface(b.geometry.to_numpy())
    x, z = krovak_to_scene(shapely.get_x(p), shapely.get_y(p))
    use = pd.read_csv(ctx.paths.build("13_use") / "use.csv", keep_default_na=False)
    return b.assign(x=x.round(1), z=z.round(1)).merge(use.drop(columns=["x", "z"]), on="building_id")


def near(ctx: Context, x: float, z: float, r: float) -> int:
    t = table(ctx)
    t = t[np.hypot(t["x"] - x, t["z"] - z) <= r].sort_values("footprint_m2", ascending=False)
    show = ["building_id", "x", "z", "footprint_m2", "eave_h", "ridge_h", "floors", "osm_id", "osm_building",
            "class", "kind", "confidence", "reasons"]  # fmt: skip
    with pd.option_context("display.width", 260, "display.max_colwidth", 60, "display.max_rows", 200):
        print(t[show].to_string(index=False))
    return 0


def _facts(t: pd.DataFrame) -> str:
    show = ["building_id", "x", "z", "footprint_m2", "eave_h", "ridge_h", "floors", "osm_building", "class",
            "kind", "look", "confidence", "reasons"]  # fmt: skip
    with pd.option_context("display.width", 260, "display.max_colwidth", 70, "display.max_rows", 500):
        return t[show].reset_index(drop=True).to_string()


def pick(ctx: Context, which: str, n: int, seed: int) -> pd.DataFrame:
    """`unknown`: n buildings without a recorded use, drawn from every municipal district by how many
    it has (at least two); a class name: those estimated to be it (n of them)."""
    t = table(ctx)
    if which.startswith("look:"):  # recorded ones too: their walls change as well
        t = t[(t["look"] == which[5:]) & ~t["estimated"]]
        return t.sample(min(n, len(t)), random_state=seed)
    t = t[t["estimated"] | (t["class"] == "uncertain")]
    if which != "unknown":
        t = t[t["class"] == which]
        return t.sample(min(n, len(t)), random_state=seed)
    size = t["momc_kod"].value_counts()
    want = np.maximum(2, np.floor(n * size / len(t))).astype(int).clip(upper=size)
    parts = [t[t["momc_kod"] == k].sample(int(m), random_state=seed) for k, m in want.items()]
    got = pd.concat(parts)
    rest = t[~t["building_id"].isin(got["building_id"])]
    got = pd.concat([got, rest.sample(max(0, n - len(got)), random_state=seed)])
    return got.sample(frac=1, random_state=seed).head(n)


def sheets(ctx: Context, which: str, n: int, seed: int, out: Path) -> int:
    from .photos import sheets as draw

    t = pick(ctx, which, n, seed)
    name = which.replace(":", "_")
    files = draw(t["geometry"].to_numpy(), t["building_id"].to_numpy(), out, name)
    (out / f"{name}.txt").write_text(_facts(t), encoding="utf-8")
    print(f"[pp] {len(t)} buildings on {len(files)} sheets, facts and classes in {out / name}.txt")
    return 0
