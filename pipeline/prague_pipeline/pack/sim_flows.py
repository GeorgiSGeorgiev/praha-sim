"""macro_flows.bin.gz (kind 4): hourly flow and speed per directed link from 11_demand_assignment
(docs/schemas.md, "Simulation globals")."""

from __future__ import annotations

import numpy as np
import pandas as pd

from ..context import Context
from ..demand import constants as K
from ..demand.profile import hourly
from ..io import read_layer
from .binfmt import KIND_MACRO, encode_container, gzip_bytes

HOURS = 24
BUDGET_BYTES = 1024 * 1024


def encode(flow: np.ndarray, speed: np.ndarray, heavy: np.ndarray | None = None) -> bytes:
    """flow (24, L) u16 veh/h and speed (24, L) u8 km/h, hour-major; heavy (L,) u8 lorry share in per
    mille of the daily flow (section 2, optional)."""
    hours, links = flow.shape
    sections = {
        0: [np.array([1, links, hours], np.int32)],
        1: [flow.astype(np.uint16).reshape(-1), speed.astype(np.uint8).reshape(-1)],
    }
    if heavy is not None:
        sections[2] = [heavy.astype(np.uint8)]
    return gzip_bytes(encode_container(sections, KIND_MACRO))


def build(ctx: Context) -> tuple[bytes, dict]:
    links = pd.read_csv(ctx.paths.build("11_demand_assignment") / "links.csv")
    ids = read_layer(
        ctx.paths.build("06_roads") / "roads.gpkg", "edges", columns=["edge_id"], read_geometry=False
    )
    if len(links) != 2 * len(ids) or not np.array_equal(
        links["edge_id"].to_numpy()[0::2], ids["edge_id"].to_numpy()
    ):
        raise RuntimeError(
            "11 links.csv is not in the edge order of 06 (and network.bin): rebuild 11 after 06"
        )
    cap = np.where(links["valid"].to_numpy() > 0, links["cap"].to_numpy(dtype=float), 0.0)
    flow, speed = hourly(
        links["daily_flow"].to_numpy(dtype=float), cap, links["ff_kmh"].to_numpy(dtype=float)
    )
    heavy = None
    if "daily_heavy" in links:
        tot = links["daily_flow"].to_numpy(dtype=float)
        share = np.divide(
            links["daily_heavy"].to_numpy(dtype=float), tot, out=np.zeros(len(tot)), where=tot > 0
        )
        heavy = np.rint(share * 1000).clip(0, 255)
    blob = encode(flow, speed, heavy)
    counts = {
        "links": len(links),
        "bytes_macro": len(blob),
        "peak_hour_max_flow": int(flow.max()),
        "flow_clamped_u16": int((links["daily_flow"].to_numpy() * K.HOURLY_SHARE.max() > 65535).sum()),
        "slowest_kmh": int(speed.min()),
        "heavy_share_mean_permille": round(float(heavy[heavy > 0].mean()), 1)
        if heavy is not None and (heavy > 0).any()
        else 0,
    }
    return blob, counts
