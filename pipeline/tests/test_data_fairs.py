"""Markets and festivals as built (run with -m data): the stalls the sources name are placed, and none
stands on tracks, in a carriageway, in a house or in the river (pack/fairs.py)."""

import json

import numpy as np
import pytest
import shapely
from helpers import area_params

from prague_pipeline.context import Context
from prague_pipeline.pack import fairs

pytestmark = pytest.mark.data
LEAST_PLACED = 0.8  # of the stalls a source names


@area_params("14_pack")
def test_markets_stand_on_free_ground(area):
    ctx = Context.for_area(area)
    file = ctx.paths.build("14_pack") / "fairs.json"
    if area != "pilot" or not file.exists():
        pytest.skip("no fairs built")
    doc = json.loads(file.read_text(encoding="utf-8"))
    g = fairs.load(ctx)
    asked: dict[str, int] = {}
    for rec in fairs.load_curated("seasonal"):
        for f in rec.get("fairs") or []:
            asked[rec["id"]] = asked.get(rec["id"], 0) + int(f.get("stalls", 0))
    placed: dict[str, int] = {}
    bad = []
    for f in doc["fairs"]:
        p = np.array(f.get("stalls", [])).reshape(-1, 3)
        placed[f["id"]] = placed.get(f["id"], 0) + len(p)
        if not len(p):
            continue
        box = fairs._boxes(p[:, :2], p[:, 2], fairs.STALL_W, fairs.STALL_D / 2, fairs.STALL_D / 2)
        for what, tree, by in (
            ("house", g.t_house, 0.0),
            ("carriageway", g.t_road, g.road_half),
            ("tracks", g.t_tram, 1.6),
            ("water", g.t_water, 0.0),
        ):
            i, j = tree.query(box, predicate="dwithin", distance=12.0)
            near = shapely.distance(box[i], tree.geometries[j])
            hit = near < np.maximum(by[j] if np.ndim(by) else by, 1e-6)
            bad += [(f["id"], what, *p[k, :2]) for k in np.unique(i[hit])]
    assert not bad, f"{len(bad)} stalls: {bad[:8]}"
    few = {k: (placed.get(k, 0), n) for k, n in asked.items() if placed.get(k, 0) < LEAST_PLACED * n}
    assert not few, few
    assert len(doc["garlands"]["rows"]) > 50 and len(doc["garlands"]["trees"]) > 30
