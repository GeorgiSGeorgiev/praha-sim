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


def shapes(ctx: Context) -> tuple[np.ndarray, np.ndarray] | None:
    """(polygons in scene metres, class ids), None without the technical map."""
    path = ctx.paths.build("16_plots") / "plots.gpkg"
    if not path.exists():
        return None
    a = read_layer(path, "areas")
    a = a[a["kind"].isin(list(TO_CLASS)) & (a.geometry.area >= MIN_M2)]
    return a.geometry.to_numpy(), a["kind"].map(TO_CLASS).to_numpy(dtype=np.uint8)
