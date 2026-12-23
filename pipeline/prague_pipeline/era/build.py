"""Assemble the evidence frame and the likelihood terms for 04_era_classify."""

from __future__ import annotations

import numpy as np
import pandas as pd
import yaml

from ..areas import DATA_CURATED
from . import evidence as ev
from . import scorer as S
from .dates import CENSUS_PERIOD_ENDS, osm_interval
from .ipr_age import STATES

NEW_SINCE = (2015, 2026)  # years for buildings missing from the 2020 IPR 3D model


def load_curated(name: str, directory=DATA_CURATED) -> list[dict]:
    """Records of `name.yaml` plus research parts such as `name.R1.yaml`."""
    out: list[dict] = []
    for p in sorted(directory.glob(f"{name}.yaml")) + sorted(directory.glob(f"{name}.*.yaml")):
        out += [r for r in (yaml.safe_load(p.read_text(encoding="utf-8")) or []) if isinstance(r, dict)]
    return out


def _built(v) -> tuple[float, float]:
    if isinstance(v, list) and len(v) == 2:
        return float(v[0]), float(v[1])
    if isinstance(v, int | float):
        return float(v), float(v)
    iv = osm_interval(str(v)) if v else None
    return (float(iv[0]), float(iv[1])) if iv else (np.nan, np.nan)


def _match_curated(
    recs: list[dict], b: pd.DataFrame, fp: np.ndarray, to_5514, wd_qid: pd.Series
) -> dict[int, dict]:
    """Building row -> curated record, by OSM id, then Wikidata id, then point in footprint."""
    by_osm = {k: i for i, k in enumerate(b["osm_id"].fillna("").astype(str)) if k}
    by_wd: dict[str, int] = {}
    for i, v in enumerate(b["wikidata"].to_numpy()):
        for q in ev._qids(v):
            by_wd.setdefault(q, i)
    for i, q in wd_qid.items():
        by_wd.setdefault(q, int(i))
    out: dict[int, dict] = {}
    pending = []
    for r in recs:
        loc = r.get("location") or {}
        by_point = loc.get("match") == "point"  # several parts share the ids (building_splits.yaml)
        row = None if by_point else by_osm.get(ev.osm_key(loc.get("osm")) or "")
        if row is None and loc.get("wikidata") and not by_point:
            row = by_wd.get(str(loc["wikidata"]))
        if row is None and loc.get("lat") and loc.get("lon"):
            pending.append(r)
        elif row is not None:
            out.setdefault(row, r)
    if pending:
        pts = np.array([[float(r["location"]["lon"]), float(r["location"]["lat"])] for r in pending])
        for r, row in zip(pending, ev.match_points(fp, pts, to_5514), strict=True):
            if row >= 0:
                out.setdefault(int(row), r)
    return out


def evidence_frame(b, fp, items, to_5514, style_map, era_start, notable, labels) -> pd.DataFrame:
    n = len(b)
    e = ev.dates_frame(b)
    exact = ~e["ruian_period"] & e["ruian_lo"].notna()
    e["rx_lo"] = e["ruian_lo"].where(exact)
    e["rx_hi"] = e["ruian_hi"].where(exact)
    e["rp_lo"] = e["ruian_lo"].where(e["ruian_period"])
    e["rp_hi"] = e["ruian_hi"].where(e["ruian_period"])
    links = ev.wikidata_links(b, fp, items, to_5514)
    by_qid = {it["qid"]: it for it in items}
    cols = {k: np.full(n, np.nan) for k in ("wd_lo", "wd_hi", "wd_lo0", "wd_hi0")}
    wd_era = np.full(n, None, dtype=object)
    wd_struct = np.full(n, None, dtype=object)
    wd_q = np.full(n, None, dtype=object)
    wd_link = np.full(n, None, dtype=object)
    for row, rec in links.iterrows():
        it = by_qid[rec["qid"]]
        wd_q[row], wd_link[row] = rec["qid"], rec["link"]
        wd_era[row], wd_struct[row] = ev.style_eras(it["styles"], style_map, era_start)
        # inception dates only from items that describe a building (heritage id, style or architect);
        # institutions linked to a building (a school founded in 1996) carry their own founding date
        building_like = bool(it["uskp"] or it["monument"] or it["styles"] or it["architects"])
        latest, earliest = ev.inception_interval(it["inception"]) if building_like else (None, None)
        if latest:
            cols["wd_lo"][row], cols["wd_hi"][row] = latest
            cols["wd_lo0"][row], cols["wd_hi0"][row] = earliest
    for k, v in cols.items():
        e[k] = v
    e["wd_qid"], e["wd_link"], e["wd_era"], e["wd_struct_era"] = wd_q, wd_link, wd_era, wd_struct
    wd_series = pd.Series(wd_q).dropna()
    nb = _match_curated(notable, b, fp, to_5514, wd_series)
    lb = _match_curated(labels, b, fp, to_5514, wd_series)
    e["notable"] = [i in nb for i in range(n)]
    e["notable_id"] = [nb[i]["id"] if i in nb else None for i in range(n)]
    e["ov_era"] = [
        ((nb[i].get("override") or {}).get("era") or nb[i].get("era")) if i in nb else None for i in range(n)
    ]
    e["ov_typology"] = [nb[i].get("typology") if i in nb else None for i in range(n)]
    e["cur_id"] = [lb[i]["id"] if i in lb else None for i in range(n)]
    e["cur_kind"] = [lb[i].get("label") if i in lb else None for i in range(n)]
    e["cur_era"] = [lb[i].get("code") if i in lb else None for i in range(n)]
    built = [_built(lb[i].get("built")) if i in lb else (np.nan, np.nan) for i in range(n)]
    e["cur_lo"] = [x[0] for x in built]
    e["cur_hi"] = [x[1] for x in built]
    e["construction"] = ev.construction_class(b)
    e["residential"] = b["residential"].fillna(False).astype(bool).to_numpy()
    # not in the IPR 3D model (2020) or flagged new by IPR Podlažnosti: built in the last years
    ipr_new = pd.to_numeric(b["new_building_ipr"], errors="coerce") == 1
    new = (b["source"] == "ruian").to_numpy() | ipr_new.to_numpy()
    e["new_lo"] = np.where(new, NEW_SINCE[0], np.nan)
    e["new_hi"] = np.where(new, NEW_SINCE[1], np.nan)
    return e


def terms(
    e: pd.DataFrame, f: pd.DataFrame, t: S.EraTable, period_noise=S.PERIOD_NOISE, leak_before=S.LEAK_BEFORE
) -> tuple[dict, dict]:
    """(facade terms, structure terms). Structure terms use strict dates and no style evidence."""

    def dl(lo, hi, strict=False):
        a, b = e[lo].to_numpy(dtype=float), e[hi].to_numpy(dtype=float)
        return S.date_like(a, b, t, 0.01, 0.01) if strict else S.date_like(a, b, t, leak_before)

    def rebuilt(lo, hi, strict=False):
        # an exact RÚIAN year may be the approval of a reconstruction (share measured per run)
        a, b = e[lo].to_numpy(dtype=float), e[hi].to_numpy(dtype=float)
        share = e["rx_rebuilt"].to_numpy(dtype=float) if "rx_rebuilt" in e else np.zeros(len(a))
        kw = {"leak_before": 0.01, "leak_after": 0.01} if strict else {"leak_before": leak_before}
        return S.rebuilt_like(a, b, t, share, **kw)

    def noisy(like, noise, periods):
        # with probability `noise` the period is unrelated to the date (RÚIAN: a placeholder year);
        # rows without evidence stay neutral, since every era gets the same factor
        return (1 - noise) * like + noise / periods

    morph = {
        "storey": S.range_like(f["storey_h"].to_numpy(dtype=float), t.storey, 0.35, 0.03),
        "floors": S.range_like(f["floors"].to_numpy(dtype=float), t.floors, 1.5, 0.05),
        "roof": S.roof_like(f["roof_shape"].to_numpy(), t),
        "party": S.party_like(f["party_share"].to_numpy(), f["footprint_m2"].to_numpy(), t),
        "construction": S.construction_like(e["construction"].to_numpy()),
        "definition": S.definition_like(
            e["residential"].to_numpy(dtype=bool),
            f["footprint_m2"].to_numpy(),
            f["floors"].to_numpy(dtype=float),
        ),
    }
    cur_fac = e["cur_era"].where(e["cur_kind"] == "facade").to_numpy()
    fac = {
        "override": S.onehot_like(e["ov_era"].to_numpy(), 0.98),
        "curated": S.onehot_like(cur_fac, 0.95),
        "wd_style": S.onehot_like(e["wd_era"].to_numpy(), 0.9),
        "wd_date": dl("wd_lo", "wd_hi"),
        "osm_date": dl("osm_lo", "osm_hi"),
        "ruian_exact": rebuilt("rx_lo", "rx_hi"),
        "ruian_period": noisy(dl("rp_lo", "rp_hi"), period_noise, len(CENSUS_PERIOD_ENDS)),
        "model_new": dl("new_lo", "new_hi"),
        "ipr_age": noisy(dl("ia_lo", "ia_hi"), S.IPR_AGE_NOISE, len(STATES)),
        **morph,
    }
    struct = {
        "wd_date": dl("wd_lo0", "wd_hi0", strict=True),
        "osm_date": dl("osm_lo", "osm_hi", strict=True),
        "ruian_exact": rebuilt("rx_lo", "rx_hi", strict=True),
        "ruian_period": noisy(dl("rp_lo", "rp_hi", strict=True), period_noise, len(CENSUS_PERIOD_ENDS)),
        "curated": dl("cur_lo", "cur_hi", strict=True),
        "model_new": dl("new_lo", "new_hi", strict=True),
        "ipr_age": noisy(dl("ia_lo", "ia_hi", strict=True), S.IPR_AGE_NOISE, len(STATES)),
        **morph,
    }
    return fac, struct


def classify(
    ku: np.ndarray,
    feat: pd.DataFrame,
    e: pd.DataFrame,
    table: S.EraTable,
    priors: dict,
    hide: dict | None = None,
    weights: dict | None = None,
    context: np.ndarray | None = None,
    **term_kw,
):
    """(facade era index, confidence, evidence codes, structure era index, facade posterior) per row of `e`.

    `context` is the neighbourhood likelihood (era/context.py) for the same rows, or None."""
    prior = S.prior_matrix(ku, priors)
    fac, struct = terms(e, feat, table, **term_kw)
    if context is not None:
        fac["context"] = context
        struct["context"] = context
    s = S.score(prior, fac, hide, weights)
    era, conf, why = S.decide(s, fac, prior, weights)
    post = np.exp(s - s.max(axis=1, keepdims=True))
    post /= post.sum(axis=1, keepdims=True)
    return era, conf, why, S.score(prior, struct, hide, weights).argmax(axis=1), post


def with_context(ku, feat, e, table, priors, nb, weights=None, **term_kw):
    """Two passes: own evidence only, then again with the neighbours' first-pass eras as context."""
    from .context import context_like

    *_, post = classify(ku, feat, e, table, priors, None, weights, None, **term_kw)
    ctx = context_like(nb, post)
    return classify(ku, feat, e, table, priors, None, weights, ctx, **term_kw), ctx, post


def evaluate(
    lab: pd.DataFrame,
    ku: np.ndarray,
    feat: pd.DataFrame,
    e: pd.DataFrame,
    table: S.EraTable,
    priors: dict,
    weights: dict | None = None,
    nb: pd.DataFrame | None = None,
    post: np.ndarray | None = None,
    keys: dict | None = None,
    **term_kw,
) -> pd.DataFrame:
    """Score every label with its own evidence family hidden; adds pred_era, pred_structure, correct.

    With `nb` and `post` (first-pass posteriors), the context term is rebuilt per label without the
    neighbours that share the label's source record (see context.held_out_context)."""
    from . import labels as L
    from .context import held_out_context

    rows = lab["row"].to_numpy()
    hide = {fam: (lab["family"] == fam).to_numpy() for fam in lab["family"].unique()}
    # curated labels were researched from Wikidata items: hide the Wikidata evidence with them
    cur = (lab["family"] == "curated").to_numpy()
    for fam in ("wd_style", "wd_date"):
        hide[fam] = hide.get(fam, np.zeros(len(lab), dtype=bool)) | cur
    sub_e = e.iloc[rows].reset_index(drop=True)
    sub_f = feat.iloc[rows].reset_index(drop=True)
    ctx = held_out_context(lab, nb, post, keys or {}) if nb is not None else None
    era, _, _, st, post = classify(ku[rows], sub_f, sub_e, table, priors, hide, weights, ctx, **term_kw)
    drawn = S.ambiguous_draw(post, lab["building_id"].to_numpy())
    lab = lab.copy()
    lab["pred_era"] = np.array(S.CODES)[era]
    lab["pred_drawn"] = np.array(S.CODES)[drawn]
    lab["pred_structure"] = np.array(S.CODES)[st]
    lab["correct"] = L.correct(lab, era, st, table.years)
    lab["correct_drawn"] = L.correct(lab, drawn, st, table.years)
    return lab


CALIBRATION_ALPHA = 0.5  # damping: each pass moves the prior half-way (in log space) toward the target
CALIBRATION_PASSES = 3


def calibrated(
    ku,
    feat,
    e,
    table,
    priors,
    nb,
    weights=None,
    alpha=CALIBRATION_ALPHA,
    passes=CALIBRATION_PASSES,
    **term_kw,
):
    """with_context() after a damped prior-shift correction per KÚ.

    The tuned scorer over-assigns eras that look alike to it (e.g. interwar in the historic core).
    Each pass multiplies a KÚ's prior by (target share / classified share) ** alpha, where the target
    is the researched district share; direct evidence (dates, styles) still decides its buildings,
    the prior only tips the undecided ones. Returns (with_context result, calibrated priors)."""
    cur = {k: dict(v) for k, v in priors.items()}
    res = with_context(ku, feat, e, table, cur, nb, weights, **term_kw)
    for _ in range(passes):
        post = res[0][4]
        for k, target in priors.items():
            m = ku == k
            if not m.any():
                continue
            share = post[m].mean(axis=0)
            new = {}
            for i, code in enumerate(S.CODES):
                t = target.get(code, 0.0) + 0.003
                new[code] = cur[k].get(code, 0.0) * ((t / (share[i] + 0.003)) ** alpha) + 1e-6
            tot = sum(new.values())
            cur[k] = {c: v / tot for c, v in new.items()}
        res = with_context(ku, feat, e, table, cur, nb, weights, **term_kw)
    return res, cur
