"""Simulation globals written by 14_pack: network.bin.gz, transit.bin.gz, transitNames.json.

Heights come from the same deck and tunnel models the renderer draws (`pack/lines.py`), see
pack/sim_heights.py. Formats: docs/schemas.md ("Simulation globals").
"""

from __future__ import annotations

import gzip
import hashlib
from pathlib import Path

import pandas as pd

from ..boundaries import area_polygon
from ..context import Context, StageReport
from ..terrain import Grid
from . import lines as ln
from . import sim_heights as sh
from . import sim_network, sim_transit

BUDGET_BYTES = 3 * 1024 * 1024  # network + transit, gzip, for the pilot


def write(
    ctx: Context,
    out: Path,
    lines: pd.DataFrame,
    bh: ln.BridgeHeights,
    th: ln.TunnelHeights,
    dem: Grid,
    rep: StageReport,
) -> dict[str, str]:
    """Write the three files into `out`, add counts and hashes to `rep`; returns the index globals."""
    hm = sh.HeightModel(lines, bh, th, dem)
    net, ncount, edge_geoms, edge_bridge = sim_network.build(ctx, hm, area_polygon(ctx))
    gate = sh.road_bridge_gate(edge_geoms, edge_bridge)
    tr, names, tcount = sim_transit.build(ctx, hm, gate)
    files = {"network.bin.gz": net, "transit.bin.gz": tr, "transitNames.json": names}
    for name, data in files.items():
        (out / name).write_bytes(data)
        rep.outputs[name] = hashlib.sha256(data).hexdigest()[:16]
    rep.counts["sim_network"] = ncount
    rep.counts["sim_transit"] = tcount
    total = len(net) + len(tr)
    rep.counts["sim_bytes_network_transit"] = total
    rep.counts["sim_bytes_transit_names_gz"] = len(gzip.compress(names))
    if total > BUDGET_BYTES:
        ctx.warn(
            f"network + transit are {total / 1e6:.2f} MB gz, over the {BUDGET_BYTES / 1e6:.1f} MB budget"
        )
    return {"network": "network.bin.gz", "transit": "transit.bin.gz", "transitNames": "transitNames.json"}
