import json
import re
from pathlib import Path

import pytest

from prague_pipeline.areas import LOCAL_PROJ, ORIGIN_LAT, ORIGIN_LON, REPO_ROOT, wgs84_to_local

FIXTURE = Path(__file__).parent / "fixtures" / "coords_samples.json"
COORDS_TS = REPO_ROOT / "web" / "src" / "core" / "coords.ts"


def test_origin_maps_to_zero():
    x, z = wgs84_to_local(ORIGIN_LON, ORIGIN_LAT)
    assert abs(x) < 1e-6 and abs(z) < 1e-6


def test_axes_point_east_and_north():
    x_east, _ = wgs84_to_local(ORIGIN_LON + 0.01, ORIGIN_LAT)
    _, z_north = wgs84_to_local(ORIGIN_LON, ORIGIN_LAT + 0.01)
    assert x_east > 700  # ~716 m per 0.01 deg lon at 50 N
    assert z_north < -1100  # north is -z (~1112 m per 0.01 deg lat)


def test_web_constants_match_pipeline():
    ts = COORDS_TS.read_text(encoding="utf-8")
    proj = re.search(r"LOCAL_PROJ =\s*'([^']+)'", ts)
    assert proj and proj.group(1) == LOCAL_PROJ
    origin = re.search(r"ORIGIN = \{ lat: ([\d.]+), lon: ([\d.]+) \}", ts)
    assert origin and float(origin.group(1)) == ORIGIN_LAT and float(origin.group(2)) == ORIGIN_LON


def test_fixture_is_up_to_date():
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert data["local_proj"] == LOCAL_PROJ
    for s in data["samples"]:
        x, z = wgs84_to_local(s["lon"], s["lat"])
        assert x == pytest.approx(s["x"], abs=1e-3)
        assert z == pytest.approx(s["z"], abs=1e-3)
