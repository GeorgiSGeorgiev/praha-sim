"""What flood barriers keep dry (flood/barriers.py)."""

import numpy as np
import shapely

from prague_pipeline.flood import barriers, model
from prague_pipeline.flood.grid import FloodGrid


def _scene():
    # a river of 12 cells across at the left, a plain to its right; a wall with a gap of 4 cells (a gate)
    shape = (40, 40)
    channel = np.zeros(shape, bool)
    channel[:, :12] = True
    ground = np.where(channel, 0.0, 2.0)
    walls = np.zeros(shape, bool)
    walls[:, 15] = True
    walls[18:22, 15] = False
    return shape, channel, ground, walls


def _grid(shape):
    return FloodGrid(x0=0.0, z0=0.0, nx=shape[1], nz=shape[0])


def test_gap_is_closed_but_not_the_river():
    shape, channel, _, walls = _scene()
    g = _grid(shape)
    river = barriers.main_river(g, channel.reshape(-1))
    assert river.reshape(shape)[20, 5]
    closed = barriers.close_gaps(g, walls.reshape(-1), river).reshape(shape)
    assert closed[18:22, 15].all()
    assert not closed[:, :12].any()


def test_ground_behind_the_line_stays_dry_until_the_crest():
    shape, channel, ground, walls = _scene()
    g = _grid(shape)
    q = np.array([1000.0, 2000.0, 3000.0])
    wse = np.array([[1.0], [3.0], [4.0]])
    label = np.zeros(shape, int).reshape(-1)
    ch = channel.reshape(-1)
    river = barriers.main_river(g, ch)
    w = barriers.close_gaps(g, walls.reshape(-1), river)
    free = model.run_variant(g, ground.reshape(-1), ch, label, wse, q)
    shut = barriers.behind(g, free[0.0] <= 2000, river, w)
    assert shut.reshape(shape)[20, 30]
    assert not shut.reshape(shape)[20, 13]
    sq = barriers.crest_q(q, wse, label, 1, 0.3)
    assert np.allclose(sq, 2300)
    crest = np.where(w, 3.3, np.nan)
    held = model.run_variant(g, ground.reshape(-1), ch, label, wse, q, w, crest, shut, sq)[0.0].reshape(shape)
    assert held[20, 13] < 2000
    assert held[20, 30] >= 2300


def test_a_pool_behind_the_line_is_not_the_river():
    shape, channel, _, walls = _scene()
    channel[25:37, 20:32] = True  # a wide pool on the dry side
    walls[:, 15] = True
    g = _grid(shape)
    along = np.array([g.nx * r + 5 for r in range(0, 40, 4)])
    river = barriers.main_river(g, channel.reshape(-1), walls.reshape(-1), along).reshape(shape)
    assert river[20, 5]
    assert not river[25:37, 20:32].any()


def test_line_ends_are_joined_and_tied_to_the_valley_side():
    grid = _grid((40, 60))
    c = grid.cell
    a = shapely.LineString([(grid.x0 + 10 * c, grid.z0 + 20.5 * c), (grid.x0 + 25 * c, grid.z0 + 20.5 * c)])
    b = shapely.LineString([(grid.x0 + 28 * c, grid.z0 + 23.5 * c), (grid.x0 + 45 * c, grid.z0 + 23.5 * c)])
    lines = np.array([a, b], dtype=object)
    segs = barriers.joints(lines)
    assert len(segs) == 2 and all(s.length < barriers.JOIN_M for s in segs)
    # the ground is under shallow water but for the valley side, west of column 4, and an island
    depth = np.full(grid.shape, 0.5)
    depth[:, :4] = -1.0
    depth[19:22, 44:48] = -1.0
    depth = depth.reshape(-1)
    river = np.zeros(grid.size, dtype=bool)
    tied = barriers.ties(grid, depth, river, lines)
    ends = [shapely.get_coordinates(t)[-1] for t in tied]
    assert len(tied) == 2
    assert min(e[0] for e in ends) < grid.x0 + 5 * c  # west end: straight to the valley side
    assert all(depth[grid.index_of(np.array([e[0]]), np.array([e[1]]))[0]] <= 0 for e in ends)
