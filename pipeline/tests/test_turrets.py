"""Model turrets put on the turrets of the city's 3D roof model (landmarks/turrets.py)."""

import math

from prague_pipeline.landmarks import turrets as tt


def _tower(**kw) -> dict:
    return {"x": 0.0, "z": 0.0, "w": 8.0, "d": 8.0, "az": 0.0, "turrets": 4, "extra": {}, **kw}


def _tops(p: dict, dx: float, dz: float, r: float = 1.2) -> list[tt.Top]:
    return [tt.Top(x + dx, z + dz, 40.0, r, 34.0, 0) for x, z in tt.corners(p)]


def test_the_gallery_moves_onto_the_city_models_turrets():
    p = _tower()
    tops = _tops(_tower(w=9.0, d=8.6), 0.6, -0.4)
    log, got = tt.fit(p, tops)
    assert log is not None and len(got) == 4
    assert math.isclose(p["x"], 0.6, abs_tol=0.02) and math.isclose(p["z"], -0.4, abs_tol=0.02)
    assert math.isclose(p["extra"]["gallery_w_m"], 9.0, abs_tol=0.02)
    assert math.isclose(p["extra"]["gallery_d_m"], 8.6, abs_tol=0.02)
    for (cx, cz), t in zip(tt.corners(p), tops, strict=True):
        assert math.hypot(cx - t.x, cz - t.z) < 0.05


def test_too_few_turrets_leave_the_model_where_it_is():
    p = _tower()
    log, _ = tt.fit(p, _tops(_tower(), 0.5, 0.0)[:1])
    assert log is None and p["x"] == 0.0


def test_a_turrets_own_clip_covers_its_whole_roof_and_a_small_one_does_not():
    t = tt.Top(3.0, 2.0, 40.0, 1.2, 34.0, 0)
    assert tt.clipped(t, [tt.clip(t, 33.0)])
    small = tt.clip(tt.Top(3.0, 2.0, 40.0, 0.3, 34.0, 0), 33.0)
    assert not tt.clipped(t, [small])
