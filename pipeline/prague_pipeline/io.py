"""Read/write helpers for stage outputs. Every writer returns a content hash for determinism checks."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import shapely

REPORT = "report.json"


def frame_hash(df: pd.DataFrame | gpd.GeoDataFrame) -> str:
    """Hash of the table content (attributes + geometry WKB), independent of file-format metadata."""
    h = hashlib.sha256()
    plain = df.drop(columns=[df.geometry.name]) if isinstance(df, gpd.GeoDataFrame) else df
    h.update(",".join(map(str, plain.columns)).encode())
    h.update(pd.util.hash_pandas_object(plain, index=False).to_numpy().tobytes())
    if isinstance(df, gpd.GeoDataFrame):
        wkb = shapely.to_wkb(df.geometry.to_numpy(), output_dimension=3, byte_order=1)
        for b in wkb:
            h.update(b if b is not None else b"\0")
    return h.hexdigest()[:16]


def write_layer(gdf: gpd.GeoDataFrame, path: Path, layer: str) -> str:
    """Write one layer into a GPKG (adds the layer if the file exists). Returns the content hash."""
    pyogrio.write_dataframe(gdf, path, layer=layer, driver="GPKG")
    return frame_hash(gdf)


def read_layer(path: Path, layer: str, **kw) -> gpd.GeoDataFrame:
    return pyogrio.read_dataframe(path, layer=layer, **kw)


def write_csv(df: pd.DataFrame, path: Path) -> str:
    df.to_csv(path, index=False, lineterminator="\n")
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def write_npy(arr: np.ndarray, path: Path) -> str:
    np.save(path, arr, allow_pickle=False)
    return hashlib.sha256(arr.tobytes()).hexdigest()[:16]


def _plain(o: object) -> object:
    if isinstance(o, np.generic):
        return o.item()
    raise TypeError(f"{type(o).__name__} is not JSON serializable")


def write_json(obj: object, path: Path) -> str:
    # (a count that is still a number of numpy must not end a build of half an hour at its last line)
    text = json.dumps(obj, indent=2, ensure_ascii=False, sort_keys=True, default=_plain) + "\n"
    path.write_text(text, encoding="utf-8", newline="\n")
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))
