"""Trees out of the surface model (fetch/surface.py): where crowns stand, how high and how wide they are.

A crown is a hill in the heights above the ground: its top is a peak, and the slopes round it down to the
next crown are its own. Peaks nearer together than a crown of their height is wide are one tree. Trees that
a survey puts at a spot keep that spot, and take height and width from the hill they stand on. Houses, decks
and water are cut out before; flat things (containers, awnings, parked trains) are told apart by their even
tops.

All in EPSG:5514, rows from the north, one cell = 1 m.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

LOW_M = 2.5  # lower growth is a shrub or a hedge (gardens/shrubs.py)
PAD = 14  # cells of the neighbours round a chunk: a crown on the border is seen whole from both sides
# crown top must be the highest within this many cells, by its height (m)
REACH = ((7.0, 2), (13.0, 3), (21.0, 4), (99.0, 5))
SNAP = 3.0  # a surveyed tree this near a peak is that tree
MIN_CELLS = 4
# a made thing has an even top: this share of its cells lies as its neighbours do, within LEVEL_M
FLAT_SHARE, LEVEL_M = 0.5, 0.06
MAX_CROWN_M = 24.0
PLANE_SHARE = 0.72
GROW = 12  # steps a crown spreads from its top
REST = 4  # and then over what is left between the crowns
INTERLOCK = 0.16  # crowns that meet all round reach this much further, into each other


@dataclass
class Crowns:
    x: np.ndarray
    y: np.ndarray
    height: np.ndarray
    width: np.ndarray
    seed: np.ndarray  # number of the surveyed tree, -1: found here
    flat: int  # things left out for their even tops


def smooth(h: np.ndarray) -> np.ndarray:
    """Binomial 3 x 3."""
    for axis in (0, 1):
        a = np.roll(h, 1, axis) + np.roll(h, -1, axis)
        h = 0.5 * h + 0.25 * a
    return h


def leafy(h: np.ndarray) -> np.ndarray:
    """The heights without roofs no map has and other made planes: there nearly every cell round about lies as
    its neighbours do (the lawn on the roof of the new sewage works is 6 m up and 5 ha large)."""
    even = ((np.abs(h - smooth(h)) < LEVEL_M) & (h > 0)).astype(np.float32)
    for axis in (0, 1):
        even = sum(np.roll(even, k, axis) for k in range(-3, 4)) / 7.0
    return np.where(even > PLANE_SHARE, 0.0, h).astype(np.float32)


def _highest(h: np.ndarray, r: int) -> np.ndarray:
    """The highest value within r cells (a square with its corners cut)."""
    out = h.copy()
    for k in range(1, r + 1):
        for axis in (0, 1):
            np.maximum(out, np.roll(h, k, axis), out=out)
            np.maximum(out, np.roll(h, -k, axis), out=out)
    d = max(1, int(round(0.7 * r)))
    wide = h.copy()
    for axis in (0, 1):
        base = wide.copy()
        for k in range(1, d + 1):
            np.maximum(wide, np.roll(base, k, axis), out=wide)
            np.maximum(wide, np.roll(base, -k, axis), out=wide)
    return np.maximum(out, wide)


def peaks(s: np.ndarray) -> np.ndarray:
    """(n, 2) row, column of the crown tops of the smoothed heights."""
    top = np.zeros(s.shape, bool)
    lo = LOW_M
    for hi, r in REACH:
        band = (s >= lo) & (s < hi)
        if band.any():
            top |= band & (s >= _highest(s, r))
        lo = hi
    # (a plateau of equal cells has one top)
    r, c = np.nonzero(top)
    keep = np.ones(len(r), bool)
    for dr, dc in ((0, -1), (-1, 0), (-1, -1), (-1, 1)):
        rr, cc = np.clip(r + dr, 0, s.shape[0] - 1), np.clip(c + dc, 0, s.shape[1] - 1)
        keep &= ~top[rr, cc]
    return np.column_stack([r, c])[keep]


def spread(s: np.ndarray, at: np.ndarray) -> np.ndarray:
    """Which crown each cell belongs to (number + 1, 0 none): tops grow downhill until they meet."""
    label = np.zeros(s.shape, np.int32)
    top = np.zeros(len(at) + 1, np.float32)
    top[1:] = s[at[:, 0], at[:, 1]]
    label[at[:, 0], at[:, 1]] = np.arange(1, len(at) + 1)
    for step in range(GROW):
        before = label.copy()
        for axis, way in ((0, 1), (1, 1), (0, -1), (1, -1)):
            from_ = np.roll(before, way, axis)
            high = np.roll(s, way, axis)
            # downhill, a little up is allowed; not below a third of the crown's height; not past its girth
            t = top[from_]
            go = (label == 0) & (from_ > 0) & (s <= high + 0.35) & (s > np.maximum(LOW_M * 0.7, 0.34 * t))
            go &= step < 1.5 + 0.38 * t
            label[go] = from_[go]
    # what is left lies behind a bump of the leaves: it belongs to the crown it touches
    for _ in range(REST):
        before = label.copy()
        for axis, way in ((0, 1), (1, 1), (0, -1), (1, -1)):
            from_ = np.roll(before, way, axis)
            go = (label == 0) & (from_ > 0) & (s > LOW_M) & (s < 1.15 * top[from_] + 1)
            label[go] = from_[go]
    return label


def touching(label: np.ndarray, n: int) -> np.ndarray:
    """Share of each crown's rim that meets another crown (n crowns, numbered from 1)."""
    rim, met = np.zeros(n + 1), np.zeros(n + 1)
    for axis, way in ((0, 1), (1, 1), (0, -1), (1, -1)):
        other = np.roll(label, way, axis)
        edge = (label != other) & (label > 0)
        rim += np.bincount(label[edge], minlength=n + 1)
        met += np.bincount(label[edge & (other > 0)], minlength=n + 1)
    return (met / np.maximum(rim, 1))[1:]


def crowns(above: np.ndarray, west: float, north: float, known: np.ndarray) -> Crowns:
    """`above`: heights over the ground, 0 where no tree can be. `known`: (n, 2) surveyed trees,
    EPSG:5514."""
    above = leafy(above)
    s = smooth(above)
    p = peaks(s)
    # surveyed trees move their hill's top to where they stand; a peak near one is not another tree
    kc = np.floor(known[:, 0] - west).astype(int)
    kr = np.floor(north - known[:, 1]).astype(int)
    ok = (kr >= 2) & (kc >= 2) & (kr < s.shape[0] - 2) & (kc < s.shape[1] - 2)
    idx = np.flatnonzero(ok)
    kr, kc = kr[idx], kc[idx]
    # (the trunk is surveyed, the crown leans: the highest of the 5 x 5 cells round it)
    best = np.full(len(idx), -1.0, np.float32)
    br, bc = kr.copy(), kc.copy()
    for dr in range(-2, 3):
        for dc in range(-2, 3):
            v = s[kr + dr, kc + dc]
            up = v > best
            best[up], br[up], bc[up] = v[up], (kr + dr)[up], (kc + dc)[up]
    alive = best >= LOW_M
    idx, br, bc = idx[alive], br[alive], bc[alive]
    taken = np.zeros(s.shape, bool)
    r = int(SNAP)
    for dr in range(-r, r + 1):
        for dc in range(-r, r + 1):
            if dr * dr + dc * dc <= SNAP * SNAP:
                taken[np.clip(br + dr, 0, s.shape[0] - 1), np.clip(bc + dc, 0, s.shape[1] - 1)] = True
    p = p[~taken[p[:, 0], p[:, 1]]]
    at = np.concatenate([np.column_stack([br, bc]), p]).astype(int)
    seed = np.concatenate([idx, np.full(len(p), -1)]).astype(int)
    if not len(at):
        e = np.empty(0)
        return Crowns(e, e, e, e, e.astype(int), 0)
    label = spread(s, at)
    # two surveyed trees on one cell share it: the later one has it, the other takes the width by height
    n = len(at) + 1
    cells = np.bincount(label.ravel(), minlength=n)[1:]
    rough = np.abs(above - s)
    level = np.bincount(label.ravel(), (rough < LEVEL_M).ravel(), n)[1:] / np.maximum(cells, 1)
    high = np.zeros(n, np.float32)
    np.maximum.at(high, label.ravel(), above.ravel())
    high = high[1:]
    lone = seed >= 0
    flat = ~lone & (level > FLAT_SHARE) & (cells >= MIN_CELLS)
    keep = lone | ((cells >= MIN_CELLS) & ~flat)
    height = np.where(high > 0, high, s[at[:, 0], at[:, 1]])
    width = 2.0 * np.sqrt(np.maximum(cells, 1) / np.pi)
    width = np.where(cells >= MIN_CELLS, width, 0.45 * height)
    width *= 1 + INTERLOCK * touching(label, n - 1)
    # a crown found here stands over the middle of its ground, not under its highest twig
    rows, cols = np.nonzero(label)
    of = label[rows, cols]
    mid_r = np.bincount(of, rows, n)[1:] / np.maximum(cells, 1)
    mid_c = np.bincount(of, cols, n)[1:] / np.maximum(cells, 1)
    use = ~lone & (cells >= MIN_CELLS)
    at_r = np.where(use, 0.3 * at[:, 0] + 0.7 * mid_r, at[:, 0])
    at_c = np.where(use, 0.3 * at[:, 1] + 0.7 * mid_c, at[:, 1])
    width = np.clip(width, np.maximum(1.5, 0.16 * height), np.minimum(MAX_CROWN_M, 1.35 * height + 1))
    return Crowns(
        x=(west + at_c + 0.5)[keep],
        y=(north - at_r - 0.5)[keep],
        height=height[keep],
        width=width[keep],
        seed=seed[keep],
        flat=int(flat.sum()),
    )
