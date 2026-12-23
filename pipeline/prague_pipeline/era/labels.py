"""Labelled buildings, the seeded train/test split and accuracy with each label's own source hidden.

Label kinds:
- `facade`: the visible style is known (Wikidata P149 style, curated label). Correct when the
  predicted era equals the label era.
- `structure`: only a construction date is known (Wikidata inception, OSM start_date, an exact
  RÚIAN year, curated). Correct when the predicted structure era's year range (± DATE_MARGIN)
  overlaps the dated interval.
Notable buildings (curated overrides) are excluded from the test set: in production the override
decides them, so they say nothing about the fallback chain.
"""

from __future__ import annotations

import zlib

import numpy as np
import pandas as pd

from .scorer import CODES, DATE_MARGIN

SPLIT_SALT = "era-split-v1"
TEST_SHARE = 30  # percent
MAX_STRUCTURE_WIDTH = 15  # years; coarser dates (centuries, census periods) are not labels
MIN_FACADE_M2 = 40.0  # smaller buildings get no era kit, so they are reported separately


def is_test(building_id: np.ndarray) -> np.ndarray:
    return np.array([zlib.crc32(f"{SPLIT_SALT}:{int(b)}".encode()) % 100 < TEST_SHARE for b in building_id])


RUIAN_LABEL_BEFORE = 1990


def collect(ev: pd.DataFrame) -> pd.DataFrame:
    """Rows (row, kind, era, lo, hi, family) from the evidence frame built by 04_era_classify."""
    rows = []
    for fam, era_col in (("wd_style", "wd_era"), ("curated", "cur_era")):
        m = ev[era_col].notna()
        if fam == "curated":
            m &= ev["cur_kind"] == "facade"
        for r in np.flatnonzero(m.to_numpy()):
            rows.append((r, "facade", ev[era_col].iat[r], np.nan, np.nan, fam))
    for fam, lo, hi in (
        ("wd_date", "wd_lo0", "wd_hi0"),
        ("osm_date", "osm_lo", "osm_hi"),
        ("ruian_exact", "rx_lo", "rx_hi"),
        ("curated", "cur_lo", "cur_hi"),
    ):
        a, b = ev[lo].to_numpy(dtype=float), ev[hi].to_numpy(dtype=float)
        ok = ~np.isnan(a) & (b - a <= MAX_STRUCTURE_WIDTH)
        if fam == "curated":
            ok &= (ev["cur_kind"] == "structure").to_numpy()
        if fam == "ruian_exact":
            # from 1990 on most exact years in the old districts are reconstruction approvals
            # (era/crosscheck.py: two thirds disagree with Wikidata), so they are not ground truth
            ok &= ~(a >= RUIAN_LABEL_BEFORE)
        for r in np.flatnonzero(ok):
            rows.append((r, "structure", None, a[r], b[r], fam))
    lab = pd.DataFrame(rows, columns=["row", "kind", "era", "lo", "hi", "family"])
    return lab[~ev["notable"].to_numpy()[lab["row"].to_numpy()]].reset_index(drop=True)


# bounds of the periods the accuracy of dated buildings is reported by
PERIODS = (0, 1500, 1620, 1780, 1850, 1890, 1919, 1946, 1960, 1990, 2100)


def correct(
    lab: pd.DataFrame, era_pred: np.ndarray, struct_pred: np.ndarray, years: np.ndarray
) -> np.ndarray:
    """Per label row: was the prediction right? `era_pred`/`struct_pred` are era indices per label row."""
    fac = lab["kind"].to_numpy() == "facade"
    want = np.array([CODES.index(e) if isinstance(e, str) else -1 for e in lab["era"]])
    ok = np.zeros(len(lab), dtype=bool)
    ok[fac] = era_pred[fac] == want[fac]
    st = ~fac
    a = years[struct_pred[st], 0] - DATE_MARGIN
    b = years[struct_pred[st], 1] + DATE_MARGIN
    ok[st] = (lab["hi"].to_numpy()[st] >= a) & (lab["lo"].to_numpy()[st] <= b)
    return ok


def summary(lab: pd.DataFrame, ok: np.ndarray, ku: np.ndarray) -> dict:
    """Accuracy overall, per kind, per family and per KÚ, plus a facade confusion table."""

    def acc(mask: np.ndarray) -> dict:
        n = int(mask.sum())
        return {"n": n, "accuracy": round(float(ok[mask].mean()), 3) if n else None}

    out = {"overall": acc(np.ones(len(lab), dtype=bool))}
    for col, key in (("kind", "by_kind"), ("family", "by_source")):
        out[key] = {str(v): acc(lab[col].to_numpy() == v) for v in sorted(lab[col].unique())}
    # per era: style labels by the era they name, dates by their period (one date fits several styles)
    fac = lab["kind"].to_numpy() == "facade"
    era = lab["era"].astype(str).to_numpy()
    out["by_era"] = {e: acc(fac & (era == e)) for e in sorted(set(era[fac]))}
    mid = lab[["lo", "hi"]].astype(float).mean(axis=1).to_numpy()
    out["by_period"] = {
        f"{a}-{b}": acc(~fac & (mid >= a) & (mid < b)) for a, b in zip(PERIODS, PERIODS[1:], strict=False)
    }
    k = ku[lab["row"].to_numpy()]
    out["by_ku"] = {str(v): acc(k == v) for v in sorted(set(k))}
    if "facade_kit" in lab:
        kit = lab["facade_kit"].to_numpy(dtype=bool)
        out["facade_buildings"] = acc(kit)  # without garages, sheds, technical boxes and tiny buildings
    out["errors"] = top_errors(lab, ok)
    return out


def top_errors(lab: pd.DataFrame, ok: np.ndarray, n: int = 20) -> list[list]:
    """Most frequent wrong (source, label era or decade, predicted era) triples."""
    bad = lab[~ok]
    if not len(bad):
        return []
    fac = bad["kind"] == "facade"
    want = np.where(fac, bad["era"].astype(str), (bad["lo"] // 10 * 10).astype("Int64").astype(str) + "s")
    got = np.where(fac, bad["pred_era"], bad["pred_structure"])
    t = pd.DataFrame({"src": bad["family"], "want": want, "got": got}).value_counts().head(n)
    return [[s, w, g, int(c)] for (s, w, g), c in t.items()]
