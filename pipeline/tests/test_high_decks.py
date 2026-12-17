"""High decks (pack/sim_heights.mark_high, user report 2026-12-17): cars on a bridge stopped for every
train crossing under it, so deck vertices well over the ground carry V_HIGH and the sim keeps agents up
there apart from those below."""

from __future__ import annotations

import numpy as np

from prague_pipeline.pack import sim_heights as sh


class _Flat:
    """A height model stub: ground at 200 m everywhere."""

    def ground(self, xz: np.ndarray) -> np.ndarray:
        return np.full(len(xz), 200.0)


def test_only_deck_vertices_well_over_the_ground_are_high() -> None:
    xz = np.array([[0.0, 0.0], [10, 0], [20, 0], [30, 0], [40, 0]])
    y = sh.to_u16(np.array([200.5, 203.0, 208.0, 208.0, 0.0]))
    y[4] = sh.DRAPE
    f = np.array([sh.V_DECK, sh.V_DECK, sh.V_DECK, sh.V_DECK | sh.V_UNDER, 0], dtype=np.uint8)
    out = sh.mark_high(_Flat(), xz, y, f)  # type: ignore[arg-type]
    high = (out & sh.V_HIGH) > 0
    # the abutment (0.5 m) and a low deck (3 m) meet the street; 8 m up is high; never in a tunnel
    assert high.tolist() == [False, False, True, False, False]
    assert (out & ~np.uint8(sh.V_HIGH)).tolist() == f.tolist()  # other bits kept
    assert sh.V_HIGH & 0b1111 == 0  # clear of deck, under and the network's wall bits
