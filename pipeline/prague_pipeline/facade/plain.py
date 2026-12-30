"""Walls of what is no house (usage/rules.py `look`): tanks, silos and chimneys are blank, halls get gates and
a high strip of windows, garages and sheds a door. Colours are estimates; the roof keeps its measured one."""

from __future__ import annotations

from .params import _u

HALL_BAY_M = 6.0
SHED_BAY_M = 2.8
OLD_ERAS = {"E01", "E02", "E03", "E04", "E05", "E06"}  # a recorded hall of these has windows of its own
METAL = ("#C6CACB", "#BFC5C8", "#CDD0CE")
CONCRETE = ("#BDBAB3", "#B3B0A8", "#C5C1B8")
BRICK = ("#9E5B45", "#8F5340", "#A8664E")
HALL = ("#C9CCCB", "#B9C0C2", "#D4D0C4", "#A9B0AE", "#BFC6C0", "#9FB0BC")
SHED = ("#CFC8BA", "#BDB7AC", "#D9D3C5", "#A8A49B", "#B8A98F")
TRIM = "#8C9091"
WINDOW = {"blank": "none", "hall": "gates", "shed": "door"}


def fits(look: str, era: str, estimated: bool, override: dict | None) -> bool:
    """Does the look replace the era's walls? Never on a building with facts of its own. `estimated`: also
    what a hand set (data/curated/building_use.yaml), which wins over the era."""
    return look in WINDOW and not override and (look != "hall" or estimated or era not in OLD_ERAS)


def walls(p: dict, look: str, kind: str, bid: int, area: float, eave: float) -> tuple[dict, str]:
    """The facade parameters `p` without storeys, ornament and kits, and the wall colour."""
    height = max(min(float(eave), 25.0), 2.0)
    p = p | {
        "floors": 1, "floors_raised": False, "ground_h": round(height, 2), "storey_h": round(height, 2),
        "bay_w": HALL_BAY_M if look == "hall" else SHED_BAY_M, "ground_floor": "plain", "corner": "none",
        "ornament": 0, "dormers": 0, "attic": 0, "window": WINDOW[look], "kit_bits": 0, "kit_extra": 0,
    }  # fmt: skip
    if kind == "chimney":
        colours = BRICK if area < 40 else CONCRETE
    else:
        colours = {"blank": METAL, "hall": HALL, "shed": SHED}[look]
    return p, colours[int(_u("plain", bid) * len(colours))]
