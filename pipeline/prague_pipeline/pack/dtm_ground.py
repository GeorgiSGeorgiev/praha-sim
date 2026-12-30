"""What the ground inside building plots really is (user 2026-12-29: gardens and works yards were one beige
sheet).

IPR's land use gives a whole plot one class; the city's technical map (DTM, stage 16_plots) has every lawn,
garden, yard, pavement and pitch in it as its own surface. They are painted over the plots' classes only:
streets, parks and woods keep what IPR says.
"""

from __future__ import annotations

import numpy as np

from ..context import Context
from ..io import read_layer
from ..landuse import CLASS_ID

PAVED = CLASS_ID["garden_paved"]
TO_CLASS = {
    21: CLASS_ID["pedestrian"],
    23: CLASS_ID["parking"],
    30: PAVED,
    31: PAVED,
    32: CLASS_ID["garden"],
    33: CLASS_ID["grass"],
    35: CLASS_ID["forest"],
    36: CLASS_ID["farmland"],
    37: CLASS_ID["sports"],
    43: PAVED,
    48: PAVED,
}
# classes of plots, which say what a place is for and not what lies on it
PLOTS = (
    "unknown residential commercial civic education health industrial utility transport garden brownfield"
).split()
PLOT_IDS = tuple(CLASS_ID[c] for c in PLOTS)
MIN_M2 = 6.0
# Plots of works, depots and technical sites: their carriageways and yards are asphalt with the width they
# really have, not the garden's pale paving beside a thin line (user 2026-12-29, the wastewater plant). Where
# the map names setts or gravel, the pale one stays.
WORK_IDS = tuple(CLASS_ID[c] for c in ("industrial", "utility", "transport"))
WORK_ROADS = {20: CLASS_ID["road"], 26: CLASS_ID["road"]}
WORK_YARDS = dict.fromkeys((23, 28, 30, 31), CLASS_ID["parking"])
SOFT = (3, 5, 6)  # setts and gravel, as gardens/surfaces.py `material` reads the map


def shapes(ctx: Context) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """(polygons in scene metres, class ids) on every plot, and the same of the hard ground on works' plots;
    None without the technical map."""
    path = ctx.paths.build("16_plots") / "plots.gpkg"
    if not path.exists():
        return None
    a = read_layer(path, "areas")
    a = a[a.geometry.area >= MIN_M2]
    hard = WORK_ROADS | WORK_YARDS
    w = a[a["kind"].isin(list(hard)) & ~a["sub"].isin(SOFT)]
    a = a[a["kind"].isin(list(TO_CLASS))]
    return (
        a.geometry.to_numpy(),
        a["kind"].map(TO_CLASS).to_numpy(dtype=np.uint8),
        w.geometry.to_numpy(),
        w["kind"].map(hard).to_numpy(dtype=np.uint8),
    )
