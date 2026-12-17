"""Bridge runs a line's vertices fell off (split out of pack/sim_heights.py): draped runs between deck
vertices with the ground far below, and short dips onto a lower deck or the ground and back, take the
deck line between their neighbours. `hm` is a sim_heights.HeightModel (its `ground(xz)`)."""

from __future__ import annotations

import numpy as np

V_DECK, V_UNDER = 1, 2  # as pack/sim_heights.py

DECK_GAP_M = 150.0  # a draped run at most this long between two deck vertices ...
DECK_GAP_DROP_M = 4.0  # ... with the ground this far below the deck line is part of the bridge
END_DROP_GRADE = 0.3  # ... and at a polyline end, steeper than this


def fill_deck_gaps(hm, xz: np.ndarray, y: np.ndarray, flags: np.ndarray) -> int:
    """In place: short draped runs between deck vertices, the ground far below, take the deck line
    between them. A bus along the Nuselský most dropped 40 m to the valley and back over 90 m where a
    valley street under the deck was taken for its own (user 2026-12-16); nothing climbs like that."""
    deck = (flags & V_DECK) != 0
    gap = ~np.isfinite(y) & ((flags & V_UNDER) == 0)
    if deck.sum() < 2 or not gap.any():
        return 0
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xz, axis=0).T))])
    filled = 0
    i = 0
    n = len(y)
    while i < n:
        if not gap[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and gap[j + 1]:
            j += 1
        a, b = i - 1, j + 1
        if a >= 0 and b < n and deck[a] and deck[b] and cum[b] - cum[a] <= DECK_GAP_M:
            line = np.interp(cum[i : j + 1], [cum[a], cum[b]], [y[a], y[b]])
            if (hm.ground(xz[i : j + 1]) < line - DECK_GAP_DROP_M).any():
                y[i : j + 1] = line
                flags[i : j + 1] |= V_DECK
                filled += j + 1 - i
        i = j + 1
    return filled


def fill_deck_dips(hm, xz: np.ndarray, y: np.ndarray, flags: np.ndarray) -> int:
    """In place (`y` metres, NaN draped): a run that drops more than DECK_GAP_DROP_M from a deck vertex
    and climbs back to one within DECK_GAP_M is on the bridge, whatever deck or ground it took: two
    vertices of the Nuselský most's west walkway took a valley deck right under it, 42 m down (user
    2026-12-17). Returns the vertices filled."""
    n = len(y)
    if n < 3:
        return 0
    under = (flags & V_UNDER) != 0
    yy = np.where(np.isfinite(y), y, hm.ground(xz))
    deck = (flags & V_DECK) != 0
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xz, axis=0).T))])
    if not deck.any():
        return _fill_spikes(xz, y, yy, under, cum)
    filled = 0
    i = 0
    while i < n - 1:
        if not (deck[i] and yy[i + 1] < yy[i] - DECK_GAP_DROP_M and not under[i + 1]):
            i += 1
            continue
        j = i + 1
        while j < n - 1 and not under[j] and cum[j] - cum[i] <= DECK_GAP_M:
            if deck[j + 1] and yy[j + 1] > yy[j] + DECK_GAP_DROP_M:
                break
            j += 1
        b = j + 1
        if b < n and deck[b] and not under[j] and cum[b] - cum[i] <= DECK_GAP_M:
            line = np.interp(cum[i + 1 : b], [cum[i], cum[b]], [yy[i], yy[b]])
            if (yy[i + 1 : b] < line - DECK_GAP_DROP_M).all():
                y[i + 1 : b] = line
                flags[i + 1 : b] |= V_DECK
                filled += b - i - 1
                i = b
                continue
        i += 1
    # a deck vertex at either end of the polyline standing more than DECK_GAP_DROP_M under its deck
    # neighbour, steeper than END_DROP_GRADE: a bus shape starting on Nuselský most took the Metro C
    # deck hung inside it, 6 m under the road (user 2026-12-17)
    for k, nb, nb2 in ((0, 1, 2), (n - 1, n - 2, n - 3)):
        drop = yy[nb] - yy[k]
        if deck[nb] and not under[k] and drop > DECK_GAP_DROP_M:
            # a jump, not the end of a ramp: the deck goes on level beyond the neighbour
            if drop > END_DROP_GRADE * abs(cum[nb] - cum[k]) and abs(yy[nb2] - yy[nb]) < drop / 3:
                y[k] = yy[k] = yy[nb]
                flags[k] |= V_DECK
                filled += 1
    return filled + _fill_spikes(xz, y, yy, under, cum)


SPIKE_M = 2.5  # one vertex this far over or under both neighbours, steeper than END_DROP_GRADE, is a spike


def _fill_spikes(xz: np.ndarray, y: np.ndarray, yy: np.ndarray, under: np.ndarray, cum: np.ndarray) -> int:
    """One vertex jumping more than SPIKE_M off both neighbours at over END_DROP_GRADE takes the line
    between them (in place on `y`): a car lane landing off the Wilsonova ramp kept one vertex 5 m down
    in the V of the old ground, and a tram at the south Těšnov mouth rose 3.7 m onto the headwall's
    top for one vertex between two in the cutting (user 2026-12-17). No road or track does that."""
    if len(y) < 3:
        return 0
    a, b = yy[1:-1] - yy[:-2], yy[1:-1] - yy[2:]
    ra, rb = np.diff(cum)[:-1], np.diff(cum)[1:]
    spike = (
        (np.sign(a) == np.sign(b))
        & (np.minimum(np.abs(a), np.abs(b)) > SPIKE_M)
        & (np.abs(a) > END_DROP_GRADE * ra)
        & (np.abs(b) > END_DROP_GRADE * rb)
        & ~under[1:-1]
    )
    k = np.flatnonzero(spike) + 1
    if len(k):
        w = ra[k - 1] / np.maximum(ra[k - 1] + rb[k - 1], 1e-6)
        y[k] = yy[k] = yy[k - 1] + (yy[k + 1] - yy[k - 1]) * w
    return len(k)
