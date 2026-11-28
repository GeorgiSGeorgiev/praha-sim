"""Regenerate coords_samples.json (pyproj reference values shared with web/tests/unit/coords.test.ts).

Run: uv run python tests/fixtures/make_coords_samples.py
"""

import json
from pathlib import Path

from prague_pipeline.areas import LOCAL_PROJ, ORIGIN_LAT, ORIGIN_LON, wgs84_to_local

# Sample points spread across Prague (positions only need to be plausible, not exact landmarks).
POINTS = [
    ("origin", ORIGIN_LAT, ORIGIN_LON),
    ("castle-area", 50.0909, 14.4005),
    ("zizkov-area", 50.0809, 14.4513),
    ("chodov-area", 50.0310, 14.4910),
    ("airport-area", 50.1008, 14.2600),
    ("cerny-most-area", 50.1080, 14.5770),
    ("zbraslav-area", 49.9750, 14.3930),
]


def build() -> dict:
    samples = []
    for name, lat, lon in POINTS:
        x, z = wgs84_to_local(lon, lat)
        samples.append({"name": name, "lat": lat, "lon": lon, "x": round(x, 4), "z": round(z, 4)})
    return {"local_proj": LOCAL_PROJ, "origin": [ORIGIN_LAT, ORIGIN_LON], "samples": samples}


if __name__ == "__main__":
    out = Path(__file__).with_name("coords_samples.json")
    out.write_text(json.dumps(build(), indent=2) + "\n", encoding="utf-8")
    print(f"wrote {out}")
