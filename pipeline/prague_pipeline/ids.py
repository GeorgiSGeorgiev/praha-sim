"""Stable 31-bit ids from string keys (crc32), with deterministic collision probing."""

from __future__ import annotations

import zlib
from collections.abc import Iterable

import numpy as np

MASK31 = (1 << 31) - 1


def stable_ids(keys: Iterable[str]) -> np.ndarray:
    """crc32(key) & 0x7FFFFFFF, made unique by probing upwards in sorted-key order.
    The same key set always gets the same ids; an id changes only if its key changes or collides."""
    keys = list(keys)
    out = np.zeros(len(keys), dtype=np.int64)
    used: set[int] = set()
    for i in sorted(range(len(keys)), key=keys.__getitem__):
        h = zlib.crc32(keys[i].encode()) & MASK31
        while h in used or h == 0:
            h = (h + 1) & MASK31
        used.add(h)
        out[i] = h
    if len(set(keys)) != len(keys):
        raise ValueError("stable_ids: duplicate keys")
    return out
