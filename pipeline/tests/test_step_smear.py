"""Feet of walls that are another wall's smeared slope (pack/step_smear.py)."""

import numpy as np

from prague_pipeline.pack.step_core import Step
from prague_pipeline.pack.step_smear import lift_feet


def _step(z: float, top: float, foot: float, source: str = "osm", length: float = 20.0) -> Step:
    # walking east (+x), the upper side (left) is towards +z here
    x = np.arange(0.0, length + 1)
    xz = np.column_stack([x, np.full(len(x), z)])
    return Step(xz, np.full(len(x), top), np.full(len(x), foot), source, False)


def test_a_low_wall_on_top_of_a_high_one_stands_on_its_top():
    high = _step(0.0, 224.0, 209.0)
    low = _step(4.0, 225.2, 216.0)  # its foot was read half-way down the high wall
    out, n = lift_feet([high, low])
    assert n["smeared_feet"] == 1
    assert [s for s in out if s.source == "osm"][0] is high
    for s in out[1:]:
        inner = (s.xz[:, 0] > 1) & (s.xz[:, 0] < 19)
        assert (s.bottom[inner] >= 224.0 - 0.01).all()


def test_a_wall_below_another_keeps_its_foot():
    high = _step(4.0, 224.0, 212.0)
    below = _step(0.0, 212.0, 209.0)
    out, n = lift_feet([high, below])
    assert n["smeared_feet"] == 0
    assert len(out) == 2
