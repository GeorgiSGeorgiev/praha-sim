"""`pp inspect`: a few rows of a built GPKG layer or CSV table, geometry shown as type + size only."""

from __future__ import annotations

import pandas as pd
import pyogrio

from .context import Context


def _find(ctx: Context, layer: str):
    root = ctx.paths.area_root()
    for gpkg in sorted(root.glob("*/*.gpkg")):
        names = [n for n, _ in pyogrio.list_layers(gpkg)]
        if layer in names:
            return "gpkg", gpkg
    for csv in sorted(root.glob(f"*/{layer}.csv")):
        return "csv", csv
    return None, None


def _geom_summary(g) -> str:
    if g is None or g.is_empty:
        return "empty"
    t = g.geom_type
    if "Polygon" in t:
        return f"{t} {g.area:.0f} m²"
    if "Line" in t:
        return f"{t} {g.length:.0f} m"
    return f"{t} ({g.x:.1f}, {g.y:.1f})" if t == "Point" else t


def inspect_layer(ctx: Context, layer: str, sample: int) -> int:
    kind, path = _find(ctx, layer)
    if kind is None:
        print(f"[pp] no layer or table '{layer}' built for area={ctx.area.name}")
        return 1
    if kind == "gpkg":
        info = pyogrio.read_info(path, layer=layer)
        n = info["features"]
        df = pyogrio.read_dataframe(path, layer=layer, max_features=sample)
        geom = df.geometry.name
        df[geom] = [_geom_summary(g) for g in df.geometry]
        df = pd.DataFrame(df)
    else:
        full = pd.read_csv(path)
        n, df = len(full), full.head(sample)
    print(f"{layer} ({path.parent.name}/{path.name}): {n} rows; first {min(sample, n)}:")
    with pd.option_context("display.max_columns", 40, "display.width", 200, "display.max_colwidth", 30):
        print(df.to_string(index=False))
    return 0
