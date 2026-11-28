"""Exact integer allocation of census totals to buildings.

1. Cells = (ZSJ, MČ) pairs that hold buildings with positive weight.
2. Real cell values by IPF: rows sum to the ZSJ totals, constrained columns (MČ fully inside the
   area) sum to the MČ totals. Rows of a single cell are fixed by their ZSJ total.
3. Controlled rounding: every cell becomes floor or ceil of its real value with row and constrained
   column sums still exact (max-flow; the integral max flow exists because the fractional one does).
4. Largest remainder inside each cell, ties broken by building id.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import igraph as ig
import numpy as np
import pandas as pd

EPS = 1e-9


@dataclass
class Allocation:
    population: pd.Series  # building_id -> persons (int)
    cells: pd.DataFrame  # zsj, momc, real, persons
    warnings: list[str] = field(default_factory=list)
    ipf_iterations: int = 0


def largest_remainder(total: int, weights: np.ndarray, ids: np.ndarray) -> np.ndarray:
    """Integers summing exactly to `total`, proportional to `weights` (ties: smaller id first)."""
    w = np.asarray(weights, dtype=float)
    if total == 0 or len(w) == 0:
        return np.zeros(len(w), dtype=np.int64)
    if w.sum() <= 0:
        raise ValueError("positive total with zero weights")
    q = total * w / w.sum()
    base = np.floor(q + EPS).astype(np.int64)
    rest = int(total - base.sum())
    if rest > 0:
        order = np.lexsort((ids, -(q - base)))
        base[order[:rest]] += 1
    return base


def ipf(cells: pd.DataFrame, rows: dict[str, int], cols: dict[str, int], max_iter: int = 5000):
    """Scale cell weights to the row and (constrained) column totals. Returns (real values, iters)."""
    x = cells["weight"].to_numpy(dtype=float).copy()
    ri = cells["zsj"].map({k: i for i, k in enumerate(rows)}).to_numpy()
    r_tot = np.array(list(rows.values()), dtype=float)
    con = cells["momc"].isin(cols).to_numpy()
    ci = cells["momc"].map({k: i for i, k in enumerate(cols)}).fillna(-1).astype(int).to_numpy()
    c_tot = np.array(list(cols.values()), dtype=float)
    for it in range(1, max_iter + 1):
        rs = np.bincount(ri, x, minlength=len(r_tot))
        x *= np.divide(r_tot, rs, out=np.zeros_like(r_tot), where=rs > 0)[ri]
        if not cols:
            return x, it
        cs = np.bincount(ci[con], x[con], minlength=len(c_tot))
        x[con] *= np.divide(c_tot, cs, out=np.ones_like(c_tot), where=cs > 0)[ci[con]]
        rs = np.bincount(ri, x, minlength=len(r_tot))
        if np.abs(rs - r_tot).max() < 1e-7:
            return x, it
    raise ValueError("IPF did not converge: ZSJ and MČ totals are inconsistent with the cells")


def controlled_round(cells: pd.DataFrame, real: np.ndarray, rows: dict[str, int], cols: dict[str, int]):
    """Round cells to floor/ceil keeping row and constrained column sums exact (max-flow)."""
    real = np.round(real, 9)
    fl = np.floor(real + EPS)
    frac = real - fl
    up = frac > 1e-6
    out = fl.astype(np.int64)
    zs, ms = cells["zsj"].to_numpy(), cells["momc"].to_numpy()
    row_need = {z: int(t) - int(out[zs == z].sum()) for z, t in rows.items()}
    col_need = {m: int(t) - int(out[ms == m].sum()) for m, t in cols.items()}
    total = sum(row_need.values())
    free = total - sum(col_need.values())
    if total == 0:
        return out
    if free < 0 or any(v < 0 for v in row_need.values()) or any(v < 0 for v in col_need.values()):
        raise ValueError("controlled rounding: negative deficit")
    row_ids = {z: 2 + i for i, z in enumerate(rows)}
    col_ids = {m: 2 + len(rows) + i for i, m in enumerate(cols)}
    free_node = 2 + len(rows) + len(cols)
    edges, caps, cell_edge = [], [], {}
    for z, v in row_need.items():
        edges.append((0, row_ids[z]))
        caps.append(v)
    for k in np.flatnonzero(up):
        cell_edge[k] = len(edges)
        edges.append((row_ids[zs[k]], col_ids.get(ms[k], free_node)))
        caps.append(1)
    for m, v in col_need.items():
        edges.append((col_ids[m], 1))
        caps.append(v)
    edges.append((free_node, 1))
    caps.append(free)
    g = ig.Graph(n=free_node + 1, edges=edges, directed=True)
    flow = g.maxflow(0, 1, capacity=caps)
    if round(flow.value) != total:
        raise ValueError(f"controlled rounding: max flow {flow.value} < {total}")
    f = np.round(np.asarray(flow.flow)).astype(np.int64)
    for k, e in cell_edge.items():
        out[k] += f[e]
    return out


def allocate(buildings: pd.DataFrame, zsj_totals: dict[str, int], momc_totals: dict[str, int]) -> Allocation:
    """`buildings`: building_id, zsj, momc, weight (>= 0). Totals: ZSJ (all) and MČ (constrained only)."""
    warnings: list[str] = []
    b = buildings[buildings["weight"] > 0]
    cells = b.groupby(["zsj", "momc"], as_index=False, sort=True)["weight"].sum()
    rows = {z: int(t) for z, t in sorted(zsj_totals.items()) if z in set(cells["zsj"])}
    missing = {z: t for z, t in zsj_totals.items() if t > 0 and z not in rows}
    if missing:
        warnings.append(f"{len(missing)} ZSJ with residents but no weighted building: {sorted(missing)[:5]}")
    cols = {m: int(t) for m, t in sorted(momc_totals.items()) if m in set(cells["momc"])}
    straddle = cells.groupby("zsj").size()
    need_cols = bool(cols) and bool((straddle > 1).any())
    iters = 0
    try:
        real, iters = ipf(cells, rows, cols if need_cols else {})
        persons = controlled_round(cells, real, rows, cols if need_cols else {})
    except ValueError as e:
        warnings.append(f"MČ totals not enforced ({e}); ZSJ totals only")
        real, iters = ipf(cells, rows, {})
        persons = controlled_round(cells, real, rows, {})
    cells = cells.assign(real=real.round(4), persons=persons)
    pop = pd.Series(0, index=buildings["building_id"].to_numpy(), dtype=np.int64)
    key = list(zip(b["zsj"], b["momc"], strict=True))
    groups = pd.Series(range(len(b)), index=pd.MultiIndex.from_tuples(key)).groupby(level=[0, 1])
    for (z, m), idx in groups:
        sub = b.iloc[idx.to_numpy()]
        t = int(cells.loc[(cells["zsj"] == z) & (cells["momc"] == m), "persons"].iloc[0])
        pop.loc[sub["building_id"].to_numpy()] = largest_remainder(
            t, sub["weight"].to_numpy(), sub["building_id"].to_numpy()
        )
    return Allocation(pop, cells, warnings, iters)
