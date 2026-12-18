"""Validation of the modelled extents against the official flood lines (IoU) and diagnostics."""

from __future__ import annotations

import numpy as np

from . import model
from .grid import FloodGrid, rasterize_polygons

CHAIN_BIN_STATIONS = 10  # diagnostics: false-positive cells per this many stations (1 km)


def check(
    official: np.ndarray, first_wet: np.ndarray, q: float, inside: np.ndarray, water: np.ndarray
) -> dict:
    mod = first_wet.astype(float) <= q
    return {
        "discharge": q,
        "with_channel": model.iou(mod, official, inside),
        "land_only": model.iou(mod, official, inside & ~water),
    }


def run(
    grid: FloodGrid,
    zones: dict[str, tuple[float, object]],
    cross: dict[str, dict[float, np.ndarray]],
    inside: np.ndarray,
    water: np.ndarray,
    label: np.ndarray,
    ground: np.ndarray,
    wse_at_q: dict[str, np.ndarray],
) -> tuple[dict, dict]:
    """`zones`: name -> (discharge, scene polygon or None); `wse_at_q[name]`: the profile at that discharge.
    Returns (checks, diagnostics)."""
    checks: dict = {}
    diag: dict = {}
    for name, (q, poly) in zones.items():
        if poly is None:
            continue
        official = rasterize_polygons(grid, [poly])
        for key, tag in (("free", ""), ("bar", "_with_barriers")):
            res = check(official, cross[key][0.0], q, inside, water)
            res["barriers"] = key == "bar"
            checks[name + tag] = res
        if name in wse_at_q:
            mod = cross["free"][0.0].astype(float) <= q
            fp = mod & ~official & inside & ~water
            fn = ~mod & official & inside & ~water
            lab = np.where(label >= 0, label, 0)
            head = wse_at_q[name][lab] - ground
            d = {}
            for tag, sel in (("false_positive", fp), ("false_negative", fn)):
                bins = lab[sel] // CHAIN_BIN_STATIONS
                counts = np.bincount(bins, minlength=1) if sel.any() else np.zeros(1, int)
                d[tag] = {
                    "cells": int(sel.sum()),
                    "by_km": {int(k): int(c) for k, c in enumerate(counts) if c},
                    "head_m_p10_p50_p90": [
                        round(float(v), 2) for v in np.nanpercentile(head[sel], [10, 50, 90])
                    ]
                    if sel.any()
                    else None,
                }
            diag[name] = d
    return checks, diag
