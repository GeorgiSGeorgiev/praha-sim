"""IPR 3D faces -> one record per ID_BUD: footprint, base elevation, eave/ridge heights, roof shape."""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from ..geom import polygonal
from .roofs import MIN_FACE_M2, ROOF_ID, classify, face_stats


def assemble(faces: gpd.GeoDataFrame) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    """Returns (buildings, roof_faces). `faces` has id_bud, kind (wall/roof/base/detail), PolygonZ."""
    st = face_stats(faces.geometry.to_numpy())
    f = pd.concat([faces[["id_bud", "kind"]].reset_index(drop=True), st], axis=1)
    f["geometry"] = faces.geometry.to_numpy()

    # footprint: 2D union of base slabs; buildings without slabs use their projected roof faces
    base = f[f["kind"] == "base"]
    roof = f[f["kind"] == "roof"]
    has_base = set(base["id_bud"])
    src = pd.concat([base, roof[~roof["id_bud"].isin(has_base)]])
    flat2d = shapely.force_2d(src["geometry"].to_numpy())
    fp = (
        gpd.GeoDataFrame({"id_bud": src["id_bud"].to_numpy()}, geometry=flat2d, crs="EPSG:5514")
        .dissolve(by="id_bud", sort=True)
        .reset_index()
    )
    fp["geometry"] = polygonal(fp.geometry.to_numpy())
    fp = fp[~fp.geometry.is_empty & (fp.geometry.area > 1.0)]
    fp["footprint_from"] = np.where(fp["id_bud"].isin(has_base), "base", "roof")

    g = f.groupby("id_bud")
    base_z = base.groupby("id_bud")["zmin"].min()
    wall_z = f[f["kind"] == "wall"].groupby("id_bud")["zmin"].min()
    big_roof = roof[roof["area3d"] >= MIN_FACE_M2]
    ridge = roof.groupby("id_bud")["zmax"].max()
    eave = big_roof.groupby("id_bud")["zmin"].min()
    top_any = g["zmax"].max()

    b = fp.set_index("id_bud")
    b["base_elev"] = base_z.reindex(b.index).fillna(wall_z.reindex(b.index))
    b["ridge_z"] = ridge.reindex(b.index).fillna(top_any.reindex(b.index))
    b["eave_z"] = eave.reindex(b.index).fillna(b["ridge_z"])
    shapes = {
        k: classify(
            v["slope"].to_numpy(), v["aspect"].to_numpy(), v["area3d"].to_numpy(), v["zmean"].to_numpy()
        )
        for k, v in big_roof.groupby("id_bud")
    }
    b["roof_shape"] = pd.Series(shapes).reindex(b.index).fillna(ROOF_ID["unknown"]).astype(int)
    b["roof_faces"] = roof.groupby("id_bud").size().reindex(b.index).fillna(0).astype(int)
    b = b.reset_index()

    rf = roof[roof["id_bud"].isin(set(b["id_bud"]))]
    roof_faces = gpd.GeoDataFrame(
        {
            "id_bud": rf["id_bud"].to_numpy(),
            "slope_deg": rf["slope"].round(1).to_numpy(),
            "aspect_deg": rf["aspect"].round(1).to_numpy(),
            "area_m2": rf["area3d"].round(2).to_numpy(),
        },
        geometry=rf["geometry"].to_numpy(),
        crs="EPSG:5514",
    )
    return gpd.GeoDataFrame(b, geometry="geometry", crs="EPSG:5514"), roof_faces
