"""The plinths of statues, columns and memorials as things nobody walks through (pack/solids.py): those on the
parapets of Charles Bridge reach more than half a metre into the walkway, and people walked through them
(user 2026-12-28)."""

from __future__ import annotations

import numpy as np

# web: render/landmarks/generators/parapet.ts (PEDESTAL_ALONG, PEDESTAL_ACROSS)
PEDESTAL_ALONG_M, PEDESTAL_ACROSS_M = 1.9, 1.5
RAISED_M = 1.0  # one that stands higher than this over its ground is on something else
CORNER = 0.6  # the round ends reach a little past a square plinth's sides, and nearly to its corners


def _bar(x: float, z: float, ux: float, uz: float, long: float, deep: float) -> tuple[np.ndarray, float]:
    """A plinth `long` by `deep` metres, its long side along (ux, uz): a line and half a thickness."""
    if deep > long:
        long, deep, ux, uz = deep, long, -uz, ux
    half = deep / 2
    k = max(long / 2 - CORNER * half, 0.2)
    return np.array([[x - ux * k, z - uz * k], [x + ux * k, z + uz * k]]), half


def things(landmarks: list[dict]) -> list[tuple]:
    """(line, half thickness, on the ground, height of its deck or None) of every plinth."""
    out = []
    for lm in landmarks:
        for p in lm["parts"]:
            if p["type"] == "parapet":
                for x, z, nx, nz, y in (q for q in p.get("statues") or [] if len(q) == 5):
                    line, half = _bar(x, z, -nz, nx, PEDESTAL_ALONG_M, PEDESTAL_ACROSS_M)
                    out.append((line, half, False, y))
            elif p["type"] == "statue" and (p.get("base") or 0) < RAISED_M and not p.get("onRoof"):
                a = np.radians(p.get("az") or 0.0)
                out.append((*_bar(p["x"], p["z"], np.cos(a), np.sin(a), p["w"], p["d"]), True, None))
    return out
