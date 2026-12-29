"""Areas, coordinate frames and paths shared by all stages.

Keep ORIGIN and LOCAL_PROJ identical to web/src/core/coords.ts (tests/test_areas.py checks this).
Processing CRS is EPSG:5514 (S-JTSK / Krovak East-North, native for IPR + ČÚZK data).
The runtime frame is a Transverse Mercator centred on Old Town Square with true-north axes;
scene axes are x = east, z = -north.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from pyproj import Transformer

ORIGIN_LAT = 50.0875
ORIGIN_LON = 14.4212
# +towgs84=0: the frame is on the WGS84 datum, so EPSG:5514 data takes its S-JTSK datum shift on the way in
# (without it PROJ used a "ballpark" no-shift step and the whole scene sat ~117 m off true WGS84, round 8)
LOCAL_PROJ = (
    "+proj=tmerc +lat_0=50.0875 +lon_0=14.4212 +k=1 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 "
    "+units=m +no_defs"
)
PROCESSING_CRS = "EPSG:5514"
TILE_SIZE = 1000

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_RAW = REPO_ROOT / "data" / "raw"
DATA_BUILD = REPO_ROOT / "data" / "build"
DATA_CURATED = REPO_ROOT / "data" / "curated"
WEB_DATA = REPO_ROOT / "web" / "public" / "data"


@dataclass(frozen=True)
class Area:
    """An area is a union of whole ZSJ (built in 01_boundaries), so census totals stay exact.

    ZSJ are included if their MČ is in `districts`, or if their MČ is in `corridor` (or `corridor`
    is ("*",)) and their representative point lies inside `bbox` (WGS84 min_lon, min_lat, max_lon,
    max_lat), or if they lie in one of the whole `cadastres` (KÚ codes: the city grows by them, ring by ring,
    docs/m9-plan.md "Rings"). With none of these set, every ZSJ of the city is included.
    """

    name: str
    description: str
    bbox: tuple[float, float, float, float]
    districts: tuple[str, ...] = ()
    corridor: tuple[str, ...] = ()
    cadastres: tuple[str, ...] = ()


RING_1A = (
    "730955",  # Karlín
    "727415",  # Žižkov
    "727164",  # Vinohrady
    "732257",  # Vršovice
    "730891",  # Libeň
)
"""Ring 1, part A: the east."""

RING_1B = (
    "729051",  # Smíchov
    "728161",  # Nusle
    "728152",  # Podolí
    "728641",  # Radlice
    "728764",  # Košíře
)
"""Ring 1, part B: the south."""

RING_1C = (
    "727121",  # Hradčany
    "730106",  # Bubeneč
    "729272",  # Dejvice
    "729302",  # Střešovice
    "729582",  # Břevnov
    "730190",  # Troja
)
"""Ring 1, part C: the west and north."""

AREAS: dict[str, Area] = {
    "fixture": Area(
        "fixture",
        "ZSJ around Old Town Square (~300 x 300 m bbox), for fast end-to-end builds",
        (14.4191, 50.0862, 14.4233, 50.0889),
        corridor=("*",),
    ),
    "pilot": Area(
        "pilot",
        "what is published: the pilot (Praha 1 + 2, ZSJ of 3/5/7/8 inside its bbox) and the rings so far",
        (14.385, 50.060, 14.460, 50.110),
        ("Praha 1", "Praha 2"),
        ("Praha 3", "Praha 5", "Praha 7", "Praha 8"),
        RING_1A + RING_1B + RING_1C,
    ),
    "city": Area("city", "All 57 municipal districts of Prague", (14.224, 49.942, 14.707, 50.177)),
}


@lru_cache(maxsize=4)
def _transformer(src: str, dst: str) -> Transformer:
    return Transformer.from_crs(src, dst, always_xy=True)


def wgs84_to_local(lon: float, lat: float) -> tuple[float, float]:
    """WGS84 -> runtime frame, returned as scene (x, z) with z = -north."""
    e, n = _transformer("EPSG:4326", LOCAL_PROJ).transform(lon, lat)
    return e, -n


def krovak_to_local(e: float, n: float) -> tuple[float, float]:
    """EPSG:5514 -> runtime frame, returned as scene (x, z) with z = -north."""
    from .crs import s5514_to_wgs84  # the project's S-JTSK datum shift

    lon, lat = s5514_to_wgs84().transform(e, n)
    return wgs84_to_local(lon, lat)
