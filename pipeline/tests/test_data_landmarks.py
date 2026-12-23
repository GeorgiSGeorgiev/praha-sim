"""The landmarks as packed: no holes, no pieces of an older tower, nothing twice (landmarks/audit.py)."""

import json

import pytest

from prague_pipeline.areas import DATA_BUILD

pytestmark = pytest.mark.data

# two concrete spires that really cross each other
REAL = {("emmaus-monastery", "west concrete spire A / west concrete spire B")}

# small parts the measured roof shows better than the record: looked at 2026-12-23
LEFT_TO_IPR = {"st-peter-na-porici", "hanavsky-pavilon"}


def test_landmark_geometry_is_whole():
    path = DATA_BUILD / "pilot" / "14_pack" / "report.json"
    if not path.exists():
        pytest.skip("not built")
    got = json.loads(path.read_text(encoding="utf-8"))["counts"]["landmark_audit"]
    assert got["holes"] == []
    assert got["remnants"] == []
    assert [t for t in got["tops"] if t[0] not in LEFT_TO_IPR] == []
    assert [d for d in got["doubled"] if (d[0], d[1]) not in REAL] == []
