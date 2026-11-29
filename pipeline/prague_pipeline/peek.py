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


def inspect_layer(
    ctx: Context,
    layer: str,
    sample: int,
    columns: list[str] | None = None,
    sort: str | None = None,
    where: str | None = None,
) -> int:
    """Print `sample` rows (optionally only `columns`, filtered by a pandas `where` query, sorted
    descending by `sort`). `--where` reads the whole layer, so use it with --columns on big layers."""
    kind, path = _find(ctx, layer)
    if kind is None:
        print(f"[pp] no layer or table '{layer}' built for area={ctx.area.name}")
        return 1
    if kind == "gpkg":
        n = pyogrio.read_info(path, layer=layer)["features"]
        want_geom = not columns or "geometry" in columns
        attrs = [c for c in columns if c != "geometry"] if columns else None
        whole = bool(sort or where)
        df = pyogrio.read_dataframe(
            path, layer=layer, columns=attrs, read_geometry=want_geom, max_features=None if whole else sample
        )
        if want_geom:
            df["geometry"] = [_geom_summary(g) for g in df.geometry]
        df = pd.DataFrame(df)
    else:
        df = pd.read_csv(path)
        n = len(df)
        if columns:
            df = df[columns]
    matched = n
    if where:
        df = df.query(where)
        matched = len(df)
    if sort:
        df = df.sort_values(sort, ascending=False, kind="stable")
    df = df.head(sample)
    order = f", sorted by {sort} desc" if sort else ""
    filt = f", {matched} match {where!r}" if where else ""
    print(f"{layer} ({path.parent.name}/{path.name}): {n} rows{filt}; {len(df)} shown{order}:")
    with pd.option_context("display.max_columns", 40, "display.width", 200, "display.max_colwidth", 30):
        print(df.to_string(index=False))
    return 0
