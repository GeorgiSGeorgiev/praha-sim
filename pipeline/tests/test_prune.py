"""Raw files of an area of before go (fetch/prune.py)."""

import json

from prague_pipeline.fetch.prune import stale, used


def test_only_what_the_last_build_did_not_read_goes(tmp_path):
    raw, build = tmp_path / "raw", tmp_path / "build"
    for f in ("ipr_3d/a.zip", "ipr_3d/b.zip", "ipr_3d/MANIFEST.json", "ipr_trees/t.geojson", "osm/x.pbf"):
        (raw / f).parent.mkdir(parents=True, exist_ok=True)
        (raw / f).write_text("x")
    (build / "03_buildings").mkdir(parents=True)
    (build / "03_buildings" / "report.json").write_text(json.dumps({"inputs": {"ipr_3d/a.zip": "1"}}))
    # (no stage has read the trees yet: they stay; OSM is not cut by the area)
    assert [p.name for p in stale(raw, used(build))] == ["b.zip"]
