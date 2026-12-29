"""Test 1: hide the recorded use of buildings that have one, and see what the rules make of them."""

from __future__ import annotations

import numpy as np
import pandas as pd

from . import rules as R
from .evidence import frame

FOLDS = 5  # a fifth of the city at a time, so the neighbours keep their recorded use


def hidden(b, fx: dict, pois: pd.DataFrame) -> dict:
    truth = frame(b, fx, pois)["recorded"].to_numpy()
    fold = np.random.default_rng(2026).integers(0, FOLDS, len(b))
    out: dict = {"summary": {}, "wrong": {}}
    for mode, blind in (("use_hidden", False), ("no_registry_record", True)):
        got = np.full(len(b), -1)
        why = np.full(len(b), "", dtype=object)
        for f in range(FOLDS):
            m = (fold == f) & (truth >= 0)
            d = R.decide(frame(b, fx, pois, hide=m, blind=blind))
            got[m], why[m] = d["class_id"].to_numpy()[m], d["reasons"].to_numpy(dtype=object)[m]
        res = {}
        for c in (R.HOME, R.TECHNICAL, R.OUTBUILDING, R.OTHER):
            sel = truth == c
            n = np.bincount(got[sel], minlength=5)
            res[R.CLASSES[c]] = {"n": int(sel.sum()), **{R.CLASSES[k]: int(n[k]) for k in R.CLASSES}}
        h = res["home"]
        res["homes_made_technical_pct"] = round(100 * h["technical"] / max(h["n"], 1), 3)
        res["homes_made_outbuilding_pct"] = round(100 * h["outbuilding"] / max(h["n"], 1), 3)
        t = res["technical"]
        res["technical_found_pct"] = round(100 * t["technical"] / max(t["n"], 1), 1)
        out["summary"][mode] = res
        bad = np.flatnonzero((truth == R.HOME) & np.isin(got, [R.TECHNICAL, R.OUTBUILDING]))
        out["wrong"][mode] = [
            {
                "id": int(b["building_id"].iat[i]),
                "x": round(float(fx["xy"][i, 0])),
                "y": round(float(fx["xy"][i, 1])),
                "got": R.CLASSES[got[i]],
                "why": why[i],
                "area": round(float(fx["area"][i])),
                "height": round(float(fx["height"][i]), 1),
                "flats": int(b["flats"].fillna(0).iat[i]),
                "tag": str(b["osm_building"].iat[i]),
            }
            for i in bad[np.argsort(-fx["area"][bad])]
        ]
    return out
