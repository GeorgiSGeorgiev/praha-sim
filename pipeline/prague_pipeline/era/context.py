"""Neighbourhood context for the era scorer: what era are the buildings around this one?

Prague blocks were mostly built in one go, so a courtyard wing or a shop without a date usually
shares the era of the dated houses it touches. The term uses a first pass that scores each building
with only its own evidence (no context), so a building's own label never reaches it via neighbours.

like[b, e] = CTX_FLOOR + weighted share of era e among b's neighbours (first-pass posteriors), where
wall-joined neighbours weigh by shared wall length (capped at 10 m = 1) and other buildings within
RADIUS_M by NEAR_WEIGHT * (1 - distance / RADIUS_M). Rows without neighbours get 1 (neutral).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

RADIUS_M = 60.0
NEAR_WEIGHT = 0.3
CTX_FLOOR = 0.05


def neighbour_weights(fp: np.ndarray, pairs: pd.DataFrame, radius: float = RADIUS_M) -> pd.DataFrame:
    """Sparse (i, j, w) neighbour weights; i != j."""
    wall = pd.DataFrame(
        {
            "i": pairs["i"].to_numpy(),
            "j": pairs["j"].to_numpy(),
            "w": np.minimum(pairs["shared_m"] / 10.0, 1.0),
        }
    )
    c = shapely.centroid(fp)
    tree = shapely.STRtree(c)
    ii, jj = tree.query(c, predicate="dwithin", distance=radius)
    keep = ii != jj
    ii, jj = ii[keep], jj[keep]
    d = shapely.distance(c[ii], c[jj])
    near = pd.DataFrame({"i": ii, "j": jj, "w": NEAR_WEIGHT * (1 - d / radius)})
    both = pd.concat([wall, near], ignore_index=True)
    return both.groupby(["i", "j"], as_index=False)["w"].sum()


def context_like(nb: pd.DataFrame, post: np.ndarray) -> np.ndarray:
    """(n, eras) likelihood from neighbours' first-pass posteriors `post` (n, eras)."""
    n, k = post.shape
    share = np.zeros((n, k))
    wsum = np.zeros(n)
    i, j, w = nb["i"].to_numpy(), nb["j"].to_numpy(), nb["w"].to_numpy()
    np.add.at(share, i, w[:, None] * post[j])
    np.add.at(wsum, i, w)
    has = wsum > 0
    share[has] /= wsum[has, None]
    like = np.ones((n, k))
    like[has] = CTX_FLOOR + share[has]
    return like


def held_out_context(
    lab: pd.DataFrame, nb: pd.DataFrame, post: np.ndarray, keys: dict[str, np.ndarray]
) -> np.ndarray:
    """Context per label row, ignoring neighbours that share the label's source record.

    Parts of one complex can share one RÚIAN SO, one OSM way or one Wikidata item, so a neighbour
    may carry the very label being hidden. `keys[family]` gives each building's source key for that
    family (None = no key); neighbours with the same key as the labelled building are dropped.
    """
    k = post.shape[1]
    share = np.zeros((len(lab), k))
    wsum = np.zeros(len(lab))
    rows = lab["row"].to_numpy()
    fams = lab["family"].to_numpy()
    by_i = nb.groupby("i")
    for li in range(len(lab)):
        i = rows[li]
        if i not in by_i.groups:
            continue
        g = by_i.get_group(i)
        j, w = g["j"].to_numpy(), g["w"].to_numpy()
        key = keys.get(fams[li])
        if key is not None and key[i] is not None:
            keep = np.array([key[x] != key[i] for x in j])
            j, w = j[keep], w[keep]
        if len(j):
            share[li] = (w[:, None] * post[j]).sum(axis=0)
            wsum[li] = w.sum()
    like = np.ones((len(lab), k))
    has = wsum > 0
    like[has] = CTX_FLOOR + share[has] / wsum[has, None]
    return like
